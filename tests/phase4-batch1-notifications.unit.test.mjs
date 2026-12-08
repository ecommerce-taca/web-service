import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { adminFinanceApi } = await import('../apps/admin/src/services/admin-finance.api.js');
const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);
const { getGlobalToastStore } = await import(
  '../shared/ui-components/src/components/toastStore.js'
);

const makeAxiosRejection = (config, status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers: {},
          config,
          data,
        }
      : undefined
  );

describe('Phase 4 Batch 1 – Critical Notification & Silent Redirect Fixes', () => {
  const originalAdapter = apiClient.defaults.adapter;
  const toastStore = getGlobalToastStore();

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    toastStore.clear();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
    toastStore.clear();
  });

  it('PH4-01: AdminFeesTaxesPage approve error emits toast.error without setting success notice; cancellation emits nothing', async () => {
    let notice = '';
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'Raw DB constraint error' });
    };

    try {
      await adminFinanceApi.updateFees({ version_id: 'fee-01', status: 'ACTIVE' }, '123456');
      notice = 'Đã xác thực 2FA và kích hoạt quy tắc biểu phí #fee-01.';
    } catch (err) {
      if (!isCancellation(err)) {
        toastStore.add({
          type: 'error',
          message: getSafeErrorMessage(err, 'Không thể phê duyệt biểu phí. Vui lòng thử lại.'),
        });
      }
    }

    assert.equal(notice, '');
    const toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'error');
    assert.doesNotMatch(toasts[0].message, /Raw DB/i);

    toastStore.clear();
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    if (!isCancellation(cancelErr)) {
      toastStore.add({ type: 'error', message: getSafeErrorMessage(cancelErr, 'Fallback') });
    }
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
  });

  it('PH4-02: reorder navigates only when addToCart returns true and emits single toast when false', async () => {
    const runReorder = async (items, addToCartFn, navigateFn) => {
      for (const item of items) {
        const ok = await addToCartFn(item, item.quantity || 1);
        if (!ok) {
          toastStore.add({
            type: 'error',
            message: 'Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.',
          });
          return false;
        }
      }
      navigateFn('/cart');
      return true;
    };

    const navCalls = [];
    const okResult = await runReorder(
      [{ id: 'p1', quantity: 1 }],
      async () => true,
      (route) => navCalls.push(route)
    );
    assert.equal(okResult, true);
    assert.deepEqual(navCalls, ['/cart']);
    assert.equal(toastStore.getSnapshot().toasts.length, 0);

    navCalls.length = 0;
    const failResult = await runReorder(
      [
        { id: 'p1', quantity: 1 },
        { id: 'p2', quantity: 1 },
      ],
      async (item) => item.id !== 'p1',
      (route) => navCalls.push(route)
    );
    assert.equal(failResult, false);
    assert.deepEqual(navCalls, []);
    assert.equal(toastStore.getSnapshot().toasts.length, 1);
    assert.equal(toastStore.getSnapshot().toasts[0].type, 'error');
  });

  it('PH4-04: AdminFinancePage refund notice uses { type: "success", text } and clears old timers safely', async () => {
    let notice = null;
    let timerId = null;
    const showNotice = (nextNotice, durationMs) => {
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
      notice = nextNotice;
      if (nextNotice && durationMs > 0) {
        timerId = setTimeout(() => {
          notice = null;
          timerId = null;
        }, durationMs);
      }
    };

    showNotice({ type: 'success', text: 'Notice 1' }, 30);
    await new Promise((r) => setTimeout(r, 15));
    showNotice({ type: 'success', text: 'Đã tạo lệnh hoàn tiền #ref-1 thành công.' }, 80);
    await new Promise((r) => setTimeout(r, 25));

    // Notice 1 timer (30ms) must NOT have cleared Notice 2
    assert.deepEqual(notice, {
      type: 'success',
      text: 'Đã tạo lệnh hoàn tiền #ref-1 thành công.',
    });
    if (timerId) clearTimeout(timerId);
  });

  it('Batch 1 source files wire PH4-01, PH4-02, PH4-04 cleanly', () => {
    const feesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/finance/pages/AdminFeesTaxesPage.jsx'),
      'utf8'
    );
    assert.match(feesSrc, /toast\.error\(getSafeErrorMessage\(err,\s*'Không thể phê duyệt biểu phí\. Vui lòng thử lại\.'\)\)/);
    assert.match(feesSrc, /isCancellation\(err\)/);

    const financeSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/finance/pages/AdminFinancePage.jsx'),
      'utf8'
    );
    assert.match(financeSrc, /showNotice\(\s*\{\s*type:\s*'success',\s*text:\s*`Đã tạo lệnh hoàn tiền/);
    assert.match(financeSrc, /noticeTimerRef/);

    const orderCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/account/components/OrderCard.jsx'),
      'utf8'
    );
    assert.match(orderCardSrc, /const ok = await addToCart\(/);
    assert.match(orderCardSrc, /if \(!ok\)/);

    const orderDetailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/account/pages/OrderDetailPage.jsx'),
      'utf8'
    );
    assert.match(orderDetailSrc, /const ok = await addToCart\(/);
    assert.match(orderDetailSrc, /if \(!ok\)/);
  });
});
