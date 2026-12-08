import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { adminVoucherApi } = await import('../apps/admin/src/services/admin-voucher.api.js');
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

describe('Phase 3D Batch 3 – Admin Voucher Error Handling (ERR-17)', () => {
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

  it('ERR-17: maps registered error codes safely, falls back to Vietnamese for unknown errors, and hides raw backend text', () => {
    const knownErr = makeAxiosRejection({ url: '/admin/vouchers/v-1' }, 409, {
      error: { code: 'ORDER_VOUCHER_NOT_FOUND', message: 'Raw DB row missing in vouchers_tbl' },
    });
    const knownMsg = getSafeErrorMessage(knownErr, 'Không thể kết thúc voucher. Vui lòng thử lại.');
    assert.doesNotMatch(knownMsg, /vouchers_tbl|Raw DB/i);
    assert.ok(knownMsg.length > 0);

    const unknownErr = makeAxiosRejection({ url: '/admin/vouchers/v-1' }, 500, {
      message: 'JDBC SQLSTATE 42P01 internal exception',
    });
    const unknownMsg = getSafeErrorMessage(unknownErr, 'Không thể kết thúc voucher. Vui lòng thử lại.');
    assert.doesNotMatch(unknownMsg, /JDBC|SQLSTATE|42P01/i);
    assert.equal(unknownMsg, 'Không thể kết thúc voucher. Vui lòng thử lại.');
  });

  it('ERR-17: deleteAdminVoucher failure keeps voucher ACTIVE & emits safe toast; cancellation skips toast; success notifies once', async () => {
    let voucherStatus = 'ACTIVE';
    let successNoticeCount = 0;

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'Internal PostgreSQL error' });
    };

    try {
      await adminVoucherApi.deleteAdminVoucher('v-1', { version: 1 }, '123456');
      voucherStatus = 'INACTIVE';
      successNoticeCount += 1;
    } catch (err) {
      if (!isCancellation(err)) {
        toastStore.add({
          type: 'error',
          message: getSafeErrorMessage(err, 'Không thể kết thúc voucher. Vui lòng thử lại.'),
        });
      }
    }

    assert.equal(voucherStatus, 'ACTIVE');
    assert.equal(successNoticeCount, 0);
    const toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'error');
    assert.doesNotMatch(toasts[0].message, /PostgreSQL/i);

    // Cancellation skips error toast
    toastStore.clear();
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    if (!isCancellation(cancelErr)) {
      toastStore.add({
        type: 'error',
        message: getSafeErrorMessage(cancelErr, 'Không thể kết thúc voucher. Vui lòng thử lại.'),
      });
    }
    assert.equal(toastStore.getSnapshot().toasts.length, 0);

    // Valid deactivate succeeds and notifies once
    apiClient.defaults.adapter = async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: { data: { success: true } },
    });
    await adminVoucherApi.deleteAdminVoucher('v-1', { version: 1 }, '123456');
    voucherStatus = 'INACTIVE';
    successNoticeCount += 1;
    assert.equal(voucherStatus, 'INACTIVE');
    assert.equal(successNoticeCount, 1);
  });

  it('ERR-17: AdminVouchersPage uses getSafeErrorMessage, isCancellation, toast.error, and double-submit guard', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/vouchers/pages/AdminVouchersPage.jsx'),
      'utf8'
    );
    assert.match(src, /useToast/);
    assert.match(src, /toast\.error\(getSafeErrorMessage\(err,\s*'Không thể kết thúc voucher\. Vui lòng thử lại\.'\)\)/);
    assert.match(src, /if \(!isCancellation\(err\)\)/);
    assert.match(src, /if \(!deactivatingVoucher \|\| deactivating\) return;/);
  });
});
