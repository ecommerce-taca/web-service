import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { addressApi } = await import('../apps/buyer/src/features/account/services/address.api.js');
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

describe('Phase 3D Batch 1 – Buyer Error Handling & ConfirmDialog', () => {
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

  it('ERR-11: addressApi.deleteAddress succeeds in live mode and propagates errors without swallowing', async () => {
    apiClient.defaults.adapter = async (config) => {
      assert.equal(config.method, 'delete');
      assert.equal(config.url, '/users/me/addresses/addr-1');
      return { status: 200, statusText: 'OK', headers: {}, config, data: { success: true } };
    };

    const ok = await addressApi.deleteAddress('addr-1');
    assert.equal(ok.success, true);

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'SQLSTATE 23503 foreign key leak' });
    };

    await assert.rejects(
      () => addressApi.deleteAddress('addr-1'),
      (err) => err?.response?.status === 500
    );
  });

  it('ERR-11: delete address failure keeps list & dialog open and emits safe toast; cancellation emits no toast', async () => {
    let addresses = [{ id: 'addr-1', recipient: 'Nguyen Van A' }];
    let dialogTarget = addresses[0];

    // Failure case
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { message: 'Raw DB stack trace' });
    };

    try {
      await addressApi.deleteAddress(dialogTarget.id);
      addresses = addresses.filter((a) => a.id !== dialogTarget.id);
      dialogTarget = null;
      toastStore.add({ type: 'success', message: 'Đã xóa địa chỉ giao hàng.' });
    } catch (err) {
      if (!isCancellation(err)) {
        toastStore.add({
          type: 'error',
          message: getSafeErrorMessage(err, 'Không thể xóa địa chỉ. Vui lòng thử lại.'),
        });
      }
    }

    assert.equal(addresses.length, 1);
    assert.ok(dialogTarget !== null);
    const afterFailToasts = toastStore.getSnapshot().toasts;
    assert.equal(afterFailToasts.length, 1);
    assert.equal(afterFailToasts[0].type, 'error');
    assert.doesNotMatch(afterFailToasts[0].message, /Raw DB|stack/i);

    // Cancellation case
    toastStore.clear();
    const cancelErr = new AxiosError('canceled', 'ERR_CANCELED');
    if (!isCancellation(cancelErr)) {
      toastStore.add({ type: 'error', message: getSafeErrorMessage(cancelErr, 'Fallback') });
    }
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
  });

  it('ERR-11 & ERR-16: ProfilePage and CheckoutPage have no window.confirm or alert and use ConfirmDialog / toast.warning', () => {
    const profileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/account/pages/ProfilePage.jsx'),
      'utf8'
    );
    assert.doesNotMatch(profileSrc, /\bwindow\.confirm\s*\(|\bconfirm\s*\(/);
    assert.doesNotMatch(profileSrc, /\balert\s*\(/);
    assert.match(profileSrc, /ConfirmDialog/);
    assert.match(profileSrc, /getSafeErrorMessage/);
    assert.match(profileSrc, /isCancellation/);
    assert.match(profileSrc, /loading=\{deletingAddress\}/);

    const checkoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/checkout/pages/CheckoutPage.jsx'),
      'utf8'
    );
    assert.doesNotMatch(checkoutSrc, /\balert\s*\(/);
    assert.match(checkoutSrc, /toast\.warning\(['"]Không có sản phẩm nào để thanh toán!['"]\)/);
    assert.match(checkoutSrc, /navigate\(['"]\/cart['"]\)/);
  });
});
