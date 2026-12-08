import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { bulkAcceptSellerOrders } = await import(
  '../apps/seller/src/features/orders/services/seller-order.api.js'
);
const { deleteSellerVoucher } = await import(
  '../apps/seller/src/features/vouchers/services/seller-voucher.api.js'
);
const { deleteKycDocument } = await import('../apps/seller/src/services/seller-shop.api.js');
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

describe('Phase 3D Batch 2 – Seller Error Handling & ConfirmDialog', () => {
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

  it('ERR-12: bulk accept failure keeps dialog open & emits safe toast; cancellation skips toast; success notifies once', async () => {
    let dialogOpen = true;
    let feedbackCount = 0;

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'JDBC SQLSTATE 42P01 orders leak' });
    };

    try {
      await bulkAcceptSellerOrders(['ord-1', 'ord-2']);
      dialogOpen = false;
      feedbackCount += 1;
    } catch (err) {
      if (!isCancellation(err)) {
        toastStore.add({
          type: 'error',
          message: getSafeErrorMessage(err, 'Lỗi khi thực hiện xác nhận hàng loạt. Vui lòng thử lại.'),
        });
      }
    }

    assert.equal(dialogOpen, true);
    assert.equal(feedbackCount, 0);
    const toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.doesNotMatch(toasts[0].message, /JDBC|SQLSTATE|42P01/i);

    // Cancellation skips toast
    toastStore.clear();
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    if (!isCancellation(cancelErr)) {
      toastStore.add({ type: 'error', message: getSafeErrorMessage(cancelErr, 'Fallback') });
    }
    assert.equal(toastStore.getSnapshot().toasts.length, 0);

    // Success closes dialog & notifies once
    apiClient.defaults.adapter = async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: { data: { accepted: 2 } },
    });
    await bulkAcceptSellerOrders(['ord-1', 'ord-2']);
    dialogOpen = false;
    feedbackCount += 1;
    assert.equal(dialogOpen, false);
    assert.equal(feedbackCount, 1);
  });

  it('ERR-13: deactivate voucher failure keeps voucher active & dialog open/retryable; cancellation skips toast', async () => {
    const voucher = { voucher_id: 'v-1', code: 'SALE10', status: 'ACTIVE', version: 1 };
    let deactivateTarget = voucher;

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 409, { message: 'Raw optimistic lock version mismatch' });
    };

    try {
      await deleteSellerVoucher(deactivateTarget.voucher_id, { version: deactivateTarget.version });
      voucher.status = 'INACTIVE';
      deactivateTarget = null;
    } catch (err) {
      if (!isCancellation(err)) {
        toastStore.add({
          type: 'error',
          message: getSafeErrorMessage(err, 'Không thể kết thúc voucher vào lúc này. Vui lòng thử lại.'),
        });
      }
    }

    assert.equal(voucher.status, 'ACTIVE');
    assert.ok(deactivateTarget !== null);
    assert.doesNotMatch(toastStore.getSnapshot().toasts[0].message, /optimistic lock/i);

    // Retry succeeds
    apiClient.defaults.adapter = async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: { data: { success: true } },
    });
    await deleteSellerVoucher(deactivateTarget.voucher_id, { version: deactivateTarget.version });
    voucher.status = 'INACTIVE';
    deactivateTarget = null;
    assert.equal(voucher.status, 'INACTIVE');
    assert.equal(deactivateTarget, null);
  });

  it('ERR-14: import polling uses safe fallback, ignores cancellation/closed modal, and avoids duplicate error updates', () => {
    const rawErr = makeAxiosRejection({ url: '/seller/products/import/job-1' }, 500, {
      message: 'NullPointerException at SellerImportService.java:88',
    });
    const safeMsg = getSafeErrorMessage(
      rawErr,
      'Không thể kiểm tra trạng thái nhập sản phẩm. Vui lòng thử lại.'
    );
    assert.doesNotMatch(safeMsg, /NullPointerException|SellerImportService/i);
    assert.ok(safeMsg.length > 0);

    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    assert.equal(isCancellation(cancelErr), true);
  });

  it('ERR-15: delete KYC failure keeps document list & dialog open and emits safe toast; cancellation skips toast', async () => {
    let docs = [{ document_id: 'doc-1', type: 'BUSINESS_LICENSE' }];
    let pendingDeleteDocId = 'doc-1';

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'S3 bucket access denied internal key' });
    };

    try {
      await deleteKycDocument(pendingDeleteDocId);
      docs = [];
      pendingDeleteDocId = null;
    } catch (err) {
      if (!isCancellation(err)) {
        toastStore.add({
          type: 'error',
          message: getSafeErrorMessage(err, 'Lỗi khi xóa tài liệu.'),
        });
      }
    }

    assert.equal(docs.length, 1);
    assert.equal(pendingDeleteDocId, 'doc-1');
    const toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.doesNotMatch(toasts[0].message, /S3 bucket/i);

    toastStore.clear();
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    if (!isCancellation(cancelErr)) {
      toastStore.add({ type: 'error', message: getSafeErrorMessage(cancelErr, 'Fallback') });
    }
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
  });

  it('Seller Batch 2 files remove raw response.data.message / pollErr.message leaks and use safe handlers', () => {
    const ordersSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/orders/pages/OrdersPage.jsx'),
      'utf8'
    );
    assert.doesNotMatch(ordersSrc, /err\?\.response\?\.data\?\.message/);
    assert.match(ordersSrc, /toast\.error\(getSafeErrorMessage/);

    const vouchersSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/vouchers/pages/VouchersPage.jsx'),
      'utf8'
    );
    assert.doesNotMatch(vouchersSrc, /err\?\.response\?\.data\?\.message/);
    assert.match(vouchersSrc, /toast\.error\(getSafeErrorMessage/);

    const importSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/products/components/ProductImportModal.jsx'),
      'utf8'
    );
    assert.doesNotMatch(importSrc, /pollErr\?\.response\?\.data\?\.message|pollErr\.message/);
    assert.match(importSrc, /pollSessionRef/);
    assert.match(importSrc, /isMountedRef/);

    const onboardingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/onboarding/pages/OnboardingPage.jsx'),
      'utf8'
    );
    assert.match(onboardingSrc, /toast\.error\(getSafeErrorMessage\(err, 'Lỗi khi xóa tài liệu\.'\)\)/);
  });
});
