import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);
const { cartApi, normalizeCartError } = await import(
  '../apps/buyer/src/features/cart/services/cart.api.js'
);
const {
  getSellerInventory,
  adjustSellerInventory,
  normalizeInventoryError,
} = await import('../apps/seller/src/features/inventory/services/seller-inventory.api.js');
const {
  getInventoryReconciliation,
  normalizeAdminInventoryError,
} = await import('../apps/admin/src/services/admin-inventory.api.js');

const makeAxiosRejection = (
  config,
  status,
  data,
  { code = 'ERR_BAD_REQUEST', headers = {}, message } = {}
) =>
  new AxiosError(
    message || `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers,
          config,
          data,
        }
      : undefined
  );

describe('Phase 4 Batch 2 – Internal Error Helper Normalization (PH4-03)', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'test-jwt-token');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('maps known business errors accurately across all three helpers', () => {
    const cartErr = normalizeCartError(
      makeAxiosRejection({}, 409, {
        error: {
          code: 'CART_VERSION_CONFLICT',
          message: 'Mongo CAS version mismatch on cart',
          trace_id: 'tr-cart-1',
        },
      })
    );
    assert.equal(cartErr.code, 'CART_VERSION_CONFLICT');
    assert.equal(cartErr.status, 409);
    assert.match(cartErr.message, /Giỏ hàng vừa được cập nhật/);
    assert.match(getSafeErrorMessage(cartErr, 'Fallback'), /Giỏ hàng vừa được cập nhật/);

    const sellerErr = normalizeInventoryError(
      makeAxiosRejection({}, 409, {
        error: {
          code: 'INVENTORY_CONCURRENCY_CONFLICT',
          message: 'Optimistic lock failure',
          trace_id: 'tr-inv-1',
        },
      })
    );
    assert.equal(sellerErr.code, 'INVENTORY_CONCURRENCY_CONFLICT');
    assert.equal(sellerErr.status, 409);
    assert.equal(sellerErr.isConcurrencyConflict, true);
    assert.match(sellerErr.message, /Tồn kho vừa được cập nhật/i);

    const adminErr = normalizeAdminInventoryError(
      makeAxiosRejection({}, 403, {
        error: {
          code: 'INVENTORY_FORBIDDEN',
          message: 'Missing 2FA step-up token',
          trace_id: 'tr-adm-1',
        },
      })
    );
    assert.equal(adminErr.code, 'INVENTORY_FORBIDDEN');
    assert.equal(adminErr.status, 403);
    assert.equal(adminErr.requiresMfa, true);
    assert.match(adminErr.message, /xác thực 2 lớp \(2FA\)/i);
  });

  it('never leaks raw backend or framework messages for unknown codes or plain errors', () => {
    const rawSql = 'SQLSTATE[42P01]: relation "cart_items" does not exist at /api/v1/cart';
    const cartUnknown = normalizeCartError(
      makeAxiosRejection({}, 500, {
        error: { code: 'CART_UNKNOWN_XYZ', message: rawSql, trace_id: 'tr-raw-1' },
      })
    );
    assert.doesNotMatch(cartUnknown.message, /SQLSTATE|cart_items|\/api\/v1\//i);
    assert.equal(cartUnknown.status, 500);
    assert.equal(cartUnknown.code, 'CART_UNKNOWN_XYZ');

    const rawJava = 'NullPointerException at InventoryService.java:88';
    const sellerUnknown = normalizeInventoryError(
      makeAxiosRejection({}, 500, {
        error: { code: 'INV_UNKNOWN_500', message: rawJava },
      })
    );
    assert.doesNotMatch(sellerUnknown.message, /NullPointerException|InventoryService\.java/i);
    assert.equal(sellerUnknown.status, 500);

    const adminPlainErr = normalizeAdminInventoryError(
      new Error('connect ECONNREFUSED 127.0.0.1:5432')
    );
    assert.doesNotMatch(adminPlainErr.message, /ECONNREFUSED|127\.0\.0\.1|5432/i);
  });

  it('preserves response, normalizedError, traceId, cause, stack, and conditional flags without setting undefined', () => {
    const original = makeAxiosRejection(
      { url: '/seller/inventory' },
      409,
      {
        error: {
          code: 'INVENTORY_CONCURRENCY_CONFLICT',
          message: 'Version conflict',
          requires_mfa: true,
        },
      },
      { headers: { 'x-trace-id': 'hdr-trace-999' } }
    );

    const wrappedSeller = normalizeInventoryError(original);
    assert.equal(wrappedSeller.response, original.response);
    assert.ok(wrappedSeller.normalizedError);
    assert.equal(wrappedSeller.normalizedError.code, 'INVENTORY_CONCURRENCY_CONFLICT');
    assert.equal(wrappedSeller.traceId, 'hdr-trace-999');
    assert.equal(wrappedSeller.isConcurrencyConflict, true);
    assert.equal(wrappedSeller.requiresMfa, true);
    assert.equal(wrappedSeller.cause, original);
    assert.equal(typeof wrappedSeller.stack, 'string');

    const cartPlain = normalizeCartError(
      makeAxiosRejection({}, 400, {
        error: { code: 'CART_INVALID_INPUT', trace_id: 'tr-c-400' },
      })
    );
    assert.equal(cartPlain.traceId, 'tr-c-400');
    assert.equal('isConcurrencyConflict' in cartPlain, false);
    assert.equal('requiresMfa' in cartPlain, false);
  });

  it('preserves cancellation for both ERR_CANCELED and AbortError without turning into error message', () => {
    const axiosCancel = new AxiosError('canceled', 'ERR_CANCELED');
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';

    for (const fn of [normalizeCartError, normalizeInventoryError, normalizeAdminInventoryError]) {
      const res1 = fn(axiosCancel);
      assert.equal(isCancellation(res1), true);
      assert.equal(getSafeErrorMessage(res1, 'Fallback error'), '');

      const res2 = fn(abortErr);
      assert.equal(isCancellation(res2), true);
      assert.equal(getSafeErrorMessage(res2, 'Fallback error'), '');
    }
  });

  it('executes live API callers end-to-end and preserves caller error contracts', async () => {
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart') {
        throw makeAxiosRejection(config, 500, {
          error: {
            code: 'CART_STORAGE_UNAVAILABLE',
            message: 'Mongo primary stepped down',
            trace_id: 'tr-live-cart',
          },
        });
      }
      if (config.url?.includes('/adjust')) {
        throw makeAxiosRejection(config, 409, {
          error: {
            code: 'INVENTORY_CONCURRENCY_CONFLICT',
            message: 'Version mismatch raw',
            trace_id: 'tr-live-seller',
          },
        });
      }
      if (config.url === '/admin/inventory/reconciliation') {
        throw makeAxiosRejection(config, 428, {
          error: {
            code: 'MFA_STEP_UP_REQUIRED',
            message: 'Need step-up raw',
            trace_id: 'tr-live-admin',
          },
        });
      }
      throw makeAxiosRejection(config, 500, {
        error: { code: 'UNEXPECTED_BE_CODE', message: 'Raw DB stack' },
      });
    };

    await assert.rejects(
      () => cartApi.getCart(),
      (err) =>
        err.code === 'CART_STORAGE_UNAVAILABLE' &&
        err.status === 500 &&
        err.traceId === 'tr-live-cart' &&
        Boolean(err.response) &&
        Boolean(err.normalizedError)
    );

    await assert.rejects(
      () =>
        adjustSellerInventory('01912f33-0001-7000-8000-000000000101', {
          delta_available: 2,
          reason: 'Restock',
          version: 1,
        }),
      (err) =>
        err.code === 'INVENTORY_CONCURRENCY_CONFLICT' &&
        err.isConcurrencyConflict === true &&
        err.traceId === 'tr-live-seller' &&
        Boolean(err.response)
    );

    await assert.rejects(
      () => getInventoryReconciliation({}, { stepUpToken: 'tok-123' }),
      (err) =>
        err.status === 428 &&
        err.requiresMfa === true &&
        err.traceId === 'tr-live-admin' &&
        !String(err.message).includes('Need step-up raw')
    );

    await assert.rejects(
      () => getSellerInventory({ page: 1, size: 10 }),
      (err) => !String(err.message).includes('Raw DB stack') && err.status === 500
    );
  });
});
