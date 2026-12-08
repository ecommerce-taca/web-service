import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { orderApi } = await import('../apps/buyer/src/features/account/services/order.api.js');
const { authApi } = await import('../apps/buyer/src/features/auth/services/auth.api.js');
const { deleteKycDocument, getKycDocuments } = await import(
  '../apps/seller/src/services/seller-shop.api.js'
);

const makeAxiosResponse = (config, status, data) => ({
  status,
  statusText: String(status),
  headers: {},
  config,
  data,
});

const makeAxiosRejection = (config, status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0 ? makeAxiosResponse(config, status, data) : undefined
  );

describe('Phase 3A – Silent Fallback & Error-as-Success Fixes', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  describe('orderApi.cancelOrder', () => {
    it('live mode: succeeds when PATCH /orders/{id}/cancel returns 200', async () => {
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-1', status: 'PENDING' }])
      );

      apiClient.defaults.adapter = async (config) => {
        assert.equal(config.method, 'patch');
        assert.equal(config.url, '/orders/ord-1/cancel');
        assert.ok(config.headers.get('Idempotency-Key') || config.headers['Idempotency-Key']);
        return makeAxiosResponse(config, 200, {
          data: { order_id: 'ord-1', status: 'CANCELLED' },
        });
      };

      const res = await orderApi.cancelOrder('ord-1', 2, 'BUYER_CANCEL');
      assert.equal(res.data.status, 'CANCELLED');
    });

    it('live mode: rejects on 409 ORDER_CANNOT_CANCEL and does NOT mutate localStorage to CANCELLED', async () => {
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-1', status: 'SHIPPING' }])
      );

      apiClient.defaults.adapter = async (config) => {
        throw makeAxiosRejection(config, 409, {
          error: { code: 'ORDER_CANNOT_CANCEL', message: 'Cannot cancel' },
        });
      };

      await assert.rejects(
        () => orderApi.cancelOrder('ord-1', 1, 'BUYER_CANCEL'),
        (err) => err?.normalizedError?.code === 'ORDER_CANNOT_CANCEL'
      );

      const stored = JSON.parse(storage.getItem('taca_user_orders'));
      assert.equal(stored[0].status, 'SHIPPING');
    });

    it('live mode: rejects on network/500 error and does NOT return fake success', async () => {
      apiClient.defaults.adapter = async (config) => {
        throw makeAxiosRejection(config, 0, null, 'ERR_NETWORK');
      };

      await assert.rejects(
        () => orderApi.cancelOrder('ord-2', 1, 'BUYER_CANCEL'),
        (err) => err?.normalizedError?.category === 'network'
      );
    });

    it('mock mode: preserves existing mock cancellation behavior', async () => {
      storage.setItem('taca_mock_mode', 'true');
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-mock-1', status: 'PENDING' }])
      );

      const res = await orderApi.cancelOrder('ord-mock-1', 1, 'BUYER_CANCEL');
      assert.equal(res.data.success, true);
      const stored = JSON.parse(storage.getItem('taca_user_orders'));
      assert.equal(stored[0].status, 'CANCELLED');
    });
  });

  describe('orderApi.markOrderPaid', () => {
    it('live mode: updates local order to CONFIRMED/SUCCESS only when payment status is SUCCESS', async () => {
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-pay-1', status: 'PENDING_PAYMENT', payment_status: 'PENDING' }])
      );

      apiClient.defaults.adapter = async (config) => {
        assert.equal(config.url, '/payments/pay-1/status');
        return makeAxiosResponse(config, 200, {
          data: { payment_id: 'pay-1', status: 'SUCCESS' },
        });
      };

      const res = await orderApi.markOrderPaid('ord-pay-1', 'pay-1');
      assert.equal(res.data.status, 'SUCCESS');
      const stored = JSON.parse(storage.getItem('taca_user_orders'));
      assert.equal(stored[0].status, 'CONFIRMED');
      assert.equal(stored[0].payment_status, 'SUCCESS');
    });

    it('live mode: does NOT mark CONFIRMED or SUCCESS when payment status is PENDING', async () => {
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-pay-2', status: 'PENDING_PAYMENT', payment_status: 'PENDING' }])
      );

      apiClient.defaults.adapter = async (config) =>
        makeAxiosResponse(config, 200, {
          data: { payment_id: 'pay-2', status: 'PENDING' },
        });

      const res = await orderApi.markOrderPaid('ord-pay-2', 'pay-2');
      assert.equal(res.data.status, 'PENDING');
      const stored = JSON.parse(storage.getItem('taca_user_orders'));
      assert.equal(stored[0].status, 'PENDING_PAYMENT');
      assert.equal(stored[0].payment_status, 'PENDING');
    });

    it('live mode: rejects on API failure and does NOT write CONFIRMED/SUCCESS', async () => {
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-pay-3', status: 'PENDING_PAYMENT', payment_status: 'PENDING' }])
      );

      apiClient.defaults.adapter = async (config) => {
        throw makeAxiosRejection(config, 503, { error: { code: 'GATEWAY_UPSTREAM_UNAVAILABLE' } });
      };

      await assert.rejects(
        () => orderApi.markOrderPaid('ord-pay-3', 'pay-3'),
        (err) => err?.response?.status === 503
      );

      const stored = JSON.parse(storage.getItem('taca_user_orders'));
      assert.equal(stored[0].status, 'PENDING_PAYMENT');
      assert.equal(stored[0].payment_status, 'PENDING');
    });

    it('mock mode: preserves existing mock markOrderPaid behavior', async () => {
      storage.setItem('taca_mock_mode', 'true');
      storage.setItem(
        'taca_user_orders',
        JSON.stringify([{ id: 'ord-pay-m', status: 'PENDING_PAYMENT', payment_status: 'PENDING' }])
      );

      const res = await orderApi.markOrderPaid('ord-pay-m', 'pay-m');
      assert.equal(res.data.success, true);
      const stored = JSON.parse(storage.getItem('taca_user_orders'));
      assert.equal(stored[0].status, 'CONFIRMED');
      assert.equal(stored[0].payment_status, 'SUCCESS');
    });
  });

  describe('authApi.changePassword', () => {
    it('live mode: falls back to POST /auth/password/change when PUT /users/me/password returns 404', async () => {
      storage.setItem('taca_user', JSON.stringify({ id: 'u-1', email: 'buyer@taca.vn' }));
      const calls = [];

      apiClient.defaults.adapter = async (config) => {
        calls.push(`${config.method.toUpperCase()} ${config.url}`);
        if (config.url === '/users/me/password') {
          throw makeAxiosRejection(config, 404, { error: { message: 'Not Found' } });
        }
        return makeAxiosResponse(config, 200, { data: { updated: true } });
      };

      const res = await authApi.changePassword({
        currentPassword: 'OldPassword#123',
        newPassword: 'NewPassword#456',
      });

      assert.deepEqual(calls, ['PUT /users/me/password', 'POST /auth/password/change']);
      assert.equal(res.data.updated, true);
      const savedUser = JSON.parse(storage.getItem('taca_user'));
      assert.equal(savedUser.password, undefined);
    });

    it('live mode: rejects when both endpoints return 404 and does NOT write plaintext password to localStorage', async () => {
      storage.setItem('taca_user', JSON.stringify({ id: 'u-1', email: 'buyer@taca.vn' }));

      apiClient.defaults.adapter = async (config) => {
        throw makeAxiosRejection(config, 404, { error: { message: 'Not Found' } });
      };

      await assert.rejects(
        () =>
          authApi.changePassword({
            currentPassword: 'OldPassword#123',
            newPassword: 'PlaintextSecret#999',
          }),
        (err) => err?.response?.status === 404
      );

      const savedUser = JSON.parse(storage.getItem('taca_user'));
      assert.equal(savedUser.password, undefined);
      assert.doesNotMatch(storage.getItem('taca_user'), /PlaintextSecret#999/);
    });

    it('mock mode: validates current password and updates mock storage', async () => {
      storage.setItem('taca_mock_mode', 'true');
      storage.setItem('taca_user', JSON.stringify({ id: 'u-mock', password: 'OldPassword#123' }));

      const res = await authApi.changePassword({
        currentPassword: 'OldPassword#123',
        newPassword: 'NewPassword#456',
      });

      assert.equal(res.data.success, true);
      const savedUser = JSON.parse(storage.getItem('taca_user'));
      assert.equal(savedUser.password, 'NewPassword#456');
    });
  });

  describe('deleteKycDocument', () => {
    it('live mode: removes document from local list only after DELETE API succeeds', async () => {
      storage.setItem('taca_user', JSON.stringify({ id: 'seller-1' }));
      storage.setItem(
        'taca_seller_kyc_documents_seller-1',
        JSON.stringify([
          { id: 'doc-1', document_type: 'BUSINESS_REGISTRATION' },
          { id: 'doc-2', document_type: 'ID_CARD' },
        ])
      );

      apiClient.defaults.adapter = async (config) => {
        assert.equal(config.method, 'delete');
        assert.equal(config.url, '/seller/onboarding/kyc/documents/doc-1');
        return makeAxiosResponse(config, 200, { data: { deleted: true } });
      };

      await deleteKycDocument('doc-1');
      const remaining = JSON.parse(storage.getItem('taca_seller_kyc_documents_seller-1'));
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].id, 'doc-2');
    });

    it('live mode: rejects on DELETE API failure and keeps document intact in localStorage', async () => {
      storage.setItem('taca_user', JSON.stringify({ id: 'seller-1' }));
      storage.setItem(
        'taca_seller_kyc_documents_seller-1',
        JSON.stringify([
          { id: 'doc-1', document_type: 'BUSINESS_REGISTRATION' },
          { id: 'doc-2', document_type: 'ID_CARD' },
        ])
      );

      apiClient.defaults.adapter = async (config) => {
        throw makeAxiosRejection(config, 500, { error: { message: 'Internal Error' } });
      };

      await assert.rejects(
        () => deleteKycDocument('doc-1'),
        (err) => err?.response?.status === 500
      );

      const remaining = JSON.parse(storage.getItem('taca_seller_kyc_documents_seller-1'));
      assert.equal(remaining.length, 2);
      assert.equal(remaining[0].id, 'doc-1');
    });

    it('mock mode: preserves existing mock deleteKycDocument behavior', async () => {
      storage.setItem('taca_mock_mode', 'true');
      storage.setItem('taca_user', JSON.stringify({ id: 'seller-mock' }));
      storage.setItem(
        'taca_seller_kyc_documents_seller-mock',
        JSON.stringify([
          { id: 'doc-m1', document_type: 'BUSINESS_REGISTRATION' },
          { id: 'doc-m2', document_type: 'ID_CARD' },
        ])
      );
      const before = await getKycDocuments();
      assert.equal(before.length, 2);

      const res = await deleteKycDocument('doc-m1');
      assert.equal(res.success, true);
      const after = JSON.parse(storage.getItem('taca_seller_kyc_documents_seller-mock'));
      assert.equal(after.length, 1);
      assert.equal(after[0].id, 'doc-m2');
    });
  });
});
