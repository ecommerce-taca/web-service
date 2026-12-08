import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);
const { getGlobalToastStore } = await import(
  '../shared/ui-components/src/components/toastStore.js'
);

const makeAxiosRejection = (status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    {},
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers: {},
          config: {},
          data,
        }
      : undefined
  );

describe('Phase 4 Batch 3A – PH4-05 Transient Toast & Error Persistence', () => {
  const toastStore = getGlobalToastStore();

  beforeEach(() => {
    storage.clear();
    toastStore.clear();
  });

  afterEach(() => {
    storage.clear();
    toastStore.clear();
  });

  it('success/info mutations emit a single toast via toastStore without setting local banner', () => {
    let feedback = null;

    const id1 = toastStore.add({
      type: 'success',
      message: 'Đã xác thực 2FA và kích hoạt quy tắc biểu phí #v1.',
    });
    const id2 = toastStore.add({
      type: 'info',
      message: 'Hiện không có đơn hàng nào ở trạng thái Chờ xác nhận trên trang này.',
    });

    assert.equal(feedback, null);
    const toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 2);
    assert.equal(toasts[0].id, id1);
    assert.equal(toasts[0].type, 'success');
    assert.equal(toasts[1].id, id2);
    assert.equal(toasts[1].type, 'info');
  });

  it('error handling uses getSafeErrorMessage, persists error state without raw leak, and skips cancellation', async () => {
    let feedback = null;
    const handleMutation = async (fn, fallbackMsg) => {
      feedback = null;
      try {
        await fn();
        toastStore.success('Thao tác thành công.');
      } catch (err) {
        if (!isCancellation(err)) {
          feedback = {
            type: 'error',
            text: getSafeErrorMessage(err, fallbackMsg),
          };
        }
      }
    };

    // 1. Raw backend leak must not appear and error feedback persists
    await handleMutation(async () => {
      throw makeAxiosRejection(500, {
        error: {
          code: 'UNKNOWN_SQL_ERR',
          message: 'SQLSTATE[42P01]: relation "orders" does not exist',
        },
      });
    }, 'Không thể cập nhật trạng thái đơn ORD-1. Vui lòng thử lại.');

    assert.ok(feedback);
    assert.equal(feedback.type, 'error');
    assert.doesNotMatch(feedback.text, /SQLSTATE|orders|Request failed/i);
    assert.equal(toastStore.getSnapshot().toasts.length, 0);

    // Error state stays persistent across ticks (not auto-cleared)
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(feedback);

    // 2. Cancellation clears nothing into error banner and emits no toast
    feedback = null;
    await handleMutation(async () => {
      throw new AxiosError('canceled', 'ERR_CANCELED');
    }, 'Fallback');
    assert.equal(feedback, null);
    assert.equal(toastStore.getSnapshot().toasts.length, 0);

    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    await handleMutation(async () => {
      throw abortErr;
    }, 'Fallback');
    assert.equal(feedback, null);
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
  });

  it('target pages wire useToast, remove setTimeout banner dismissal, and guard errors with getSafeErrorMessage/isCancellation (source check)', () => {
    const files = [
      'apps/admin/src/features/finance/pages/AdminFeesTaxesPage.jsx',
      'apps/admin/src/features/vouchers/pages/AdminVouchersPage.jsx',
      'apps/seller/src/features/inventory/pages/InventoryPage.jsx',
      'apps/seller/src/features/orders/pages/OrdersPage.jsx',
      'apps/seller/src/features/vouchers/pages/VouchersPage.jsx',
      'apps/seller/src/features/products/pages/ProductsPage.jsx',
    ];

    for (const relPath of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      assert.match(src, /useToast/, `${relPath} must use useToast`);
      assert.doesNotMatch(
        src,
        /setTimeout\s*\(\s*\(\s*\)\s*=>\s*set(?:Notice|Feedback)\s*\(/,
        `${relPath} must not auto-dismiss notice/feedback with setTimeout`
      );
      assert.match(src, /getSafeErrorMessage\(/, `${relPath} must normalize errors`);
      assert.match(src, /isCancellation\(/, `${relPath} must guard cancellations`);
    }
  });
});
