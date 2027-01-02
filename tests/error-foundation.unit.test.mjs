import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios, { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { normalizeError, getSafeErrorMessage, ERROR_CATEGORIES } = await import('../shared/utils/error-normalizer.js');
const { BUSINESS_ERROR_REGISTRY, lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { default: apiClient } = await import('../shared/utils/api-client.js');
const { getGlobalToastStore } = await import('../shared/ui-components/src/components/toastStore.js');

const makeAxiosError = ({
  message = 'Request failed with status code 500',
  code = undefined,
  status = 500,
  data = undefined,
  headers = {},
  config = { url: '/orders', headers: {} },
  request = {},
  hasResponse = true,
} = {}) => {
  const response = hasResponse
    ? {
        status,
        statusText: String(status),
        headers,
        config,
        data,
      }
    : undefined;

  return new AxiosError(message, code, config, request, response);
};

describe('Business Error Registry', () => {
  it('resolves verified codes and supports context-specific messages', () => {
    const orderErr = lookupBusinessError('ORDER_STOCK_UNAVAILABLE');
    assert.ok(orderErr);
    assert.equal(orderErr.code, 'ORDER_STOCK_UNAVAILABLE');
    assert.match(orderErr.message, /tồn kho/i);

    const signupErr = lookupBusinessError('AUTH_INVALID_INPUT', { context: 'signup' });
    const defaultErr = lookupBusinessError('AUTH_INVALID_INPUT');
    assert.notEqual(signupErr.message, defaultErr.message);
    assert.match(signupErr.message, /đăng ký/i);

    assert.equal(lookupBusinessError('NON_EXISTENT_FAKE_CODE_123'), null);
    assert.ok(Object.isFrozen(BUSINESS_ERROR_REGISTRY));
  });

  it('validates schema integrity across all BUSINESS_ERROR_REGISTRY entries', () => {
    const validCategories = new Set(Object.values(ERROR_CATEGORIES));
    const entries = Object.entries(BUSINESS_ERROR_REGISTRY);
    assert.ok(entries.length > 0, 'Registry must not be empty');
    assert.ok(Object.isFrozen(BUSINESS_ERROR_REGISTRY), 'Registry must be frozen');

    for (const [code, entry] of entries) {
      assert.ok(entry && typeof entry === 'object', `Invalid entry object for ${code}`);
      assert.ok(Object.isFrozen(entry), `Entry for ${code} must be frozen`);
      assert.ok(
        typeof entry.message === 'string' && entry.message.trim().length > 0,
        `Empty or invalid message for ${code}`
      );
      assert.ok(
        validCategories.has(entry.category),
        `Invalid category "${entry.category}" for ${code}`
      );
      assert.equal(
        typeof entry.retryable,
        'boolean',
        `retryable must be boolean for ${code}`
      );
    }

    // JS object literals silently overwrite duplicate keys at runtime; check source keys too
    const registryPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../shared/utils/error-registry.js'
    );
    const source = fs.readFileSync(registryPath, 'utf8');
    const declaredKeys = [...source.matchAll(/^\s{2}([A-Z0-9_]+)\s*:/gm)].map((m) => m[1]);
    const seen = new Set();
    const duplicates = [];
    for (const key of declaredKeys) {
      if (seen.has(key)) duplicates.push(key);
      seen.add(key);
    }
    assert.deepEqual(duplicates, [], `Duplicate error codes in error-registry.js: ${duplicates.join(', ')}`);
    assert.equal(declaredKeys.length, entries.length, 'Declared key count must match runtime registry size');

    assert.equal(BUSINESS_ERROR_REGISTRY.CHECKOUT_GROUP_NOT_FOUND.category, ERROR_CATEGORIES.BUSINESS);
    assert.equal(BUSINESS_ERROR_REGISTRY.CHECKOUT_GROUP_NOT_FOUND.retryable, false);
    assert.equal(BUSINESS_ERROR_REGISTRY.SHIPMENT_CARRIER_TIMEOUT.category, ERROR_CATEGORIES.TIMEOUT);
    assert.equal(BUSINESS_ERROR_REGISTRY.SHIPMENT_CARRIER_TIMEOUT.retryable, true);
  });
});

describe('Error Normalizer', () => {
  it('normalizes known business error code from Axios response envelope', () => {
    const err = makeAxiosError({
      status: 400,
      message: 'Request failed with status code 400',
      data: {
        error: {
          code: 'PAYMENT_EXPIRED',
          message: 'Raw backend English message: payment_session_123 expired in DB',
          trace_id: 'trace-pay-001',
        },
      },
    });

    const normalized = normalizeError(err);
    assert.equal(normalized.category, ERROR_CATEGORIES.BUSINESS);
    assert.equal(normalized.status, 400);
    assert.equal(normalized.code, 'PAYMENT_EXPIRED');
    assert.equal(normalized.userMessage, BUSINESS_ERROR_REGISTRY.PAYMENT_EXPIRED.message);
    assert.equal(normalized.traceId, 'trace-pay-001');
    assert.equal(normalized.technicalMessage, 'Raw backend English message: payment_session_123 expired in DB');
    assert.equal(normalized.retryable, false);
    assert.equal(normalized.requiresAuth, false);
    assert.equal(normalized.requiresMfa, false);
    assert.equal(normalized.raw, err);
  });

  it('uses safe Vietnamese fallback for unknown business error code and ignores untrusted backend message', () => {
    const err = makeAxiosError({
      status: 422,
      message: 'AxiosError: Request failed with status code 422',
      data: {
        error: {
          code: 'SOME_UNVERIFIED_NEW_CODE',
          message: 'SELECT * FROM users WHERE id = 1; NullPointerException at OrderService.java:42',
          trace_id: 'trace-unk-002',
        },
      },
    });

    const normalized = normalizeError(err);
    assert.equal(normalized.category, ERROR_CATEGORIES.VALIDATION);
    assert.equal(normalized.code, 'SOME_UNVERIFIED_NEW_CODE');
    assert.doesNotMatch(normalized.userMessage, /SELECT|NullPointerException|OrderService|AxiosError/i);
    assert.ok(normalized.userMessage.length > 0);
    assert.equal(
      normalized.technicalMessage,
      'SELECT * FROM users WHERE id = 1; NullPointerException at OrderService.java:42'
    );
  });

  it('preserves field-level validation errors and sanitizes technical leaks inside details', () => {
    const err = makeAxiosError({
      status: 400,
      data: {
        error: {
          code: 'GATEWAY_INVALID_REQUEST',
          message: 'Validation failed',
          details: [
            { field: 'quantity', message: 'Số lượng phải lớn hơn 0.' },
            { field: 'sku_id', issue: 'INVALID_UUID', message: 'JDBC SQLSTATE 22P02 invalid input syntax' },
          ],
          trace_id: 'trace-val-003',
        },
      },
    });

    const normalized = normalizeError(err);
    assert.equal(normalized.category, ERROR_CATEGORIES.VALIDATION);
    assert.equal(normalized.fieldErrors.quantity, 'Số lượng phải lớn hơn 0.');
    assert.equal(normalized.fieldErrors.sku_id, 'Giá trị không hợp lệ.');
    assert.doesNotMatch(normalized.fieldErrors.sku_id, /SQLSTATE|JDBC/i);
  });

  it('classifies 401 and 403 properly', () => {
    const err401 = makeAxiosError({ status: 401, data: { error: { code: 'GATEWAY_AUTH_REQUIRED' } } });
    const norm401 = normalizeError(err401);
    assert.equal(norm401.category, ERROR_CATEGORIES.AUTHENTICATION);
    assert.equal(norm401.requiresAuth, true);
    assert.equal(norm401.retryable, false);

    const err403 = makeAxiosError({ status: 403, data: { error: { message: 'Forbidden at http://localhost:8085/internal' } } });
    const norm403 = normalizeError(err403);
    assert.equal(norm403.category, ERROR_CATEGORIES.PERMISSION);
    assert.equal(norm403.requiresAuth, false);
    assert.doesNotMatch(norm403.userMessage, /localhost:8085/i);
  });

  it('classifies 409 conflict, 429 rate_limit, and 5xx server errors', () => {
    const norm409 = normalizeError(makeAxiosError({ status: 409, data: {} }));
    assert.equal(norm409.category, ERROR_CATEGORIES.CONFLICT);

    const norm429 = normalizeError(makeAxiosError({ status: 429, data: { error: { code: 'GATEWAY_RATE_LIMITED' } } }));
    assert.equal(norm429.category, ERROR_CATEGORIES.RATE_LIMIT);
    assert.equal(norm429.retryable, true);

    const norm503 = normalizeError(makeAxiosError({ status: 503, data: { message: 'Service Unavailable' } }));
    assert.equal(norm503.category, ERROR_CATEGORIES.SERVER);
    assert.equal(norm503.retryable, true);
  });

  it('classifies network error, timeout, and cancellation', () => {
    const netErr = makeAxiosError({
      message: 'Network Error',
      code: 'ERR_NETWORK',
      hasResponse: false,
    });
    const normNet = normalizeError(netErr);
    assert.equal(normNet.category, ERROR_CATEGORIES.NETWORK);
    assert.equal(normNet.status, null);
    assert.equal(normNet.retryable, true);

    const timeoutErr = makeAxiosError({
      message: 'timeout of 10000ms exceeded',
      code: 'ECONNABORTED',
      hasResponse: false,
    });
    const normTimeout = normalizeError(timeoutErr);
    assert.equal(normTimeout.category, ERROR_CATEGORIES.TIMEOUT);
    assert.equal(normTimeout.retryable, true);

    const cancelErr = new axios.CanceledError('Operation canceled by user');
    const normCancel = normalizeError(cancelErr);
    assert.equal(normCancel.category, ERROR_CATEGORIES.CANCELLATION);
    assert.equal(normCancel.userMessage, '');
    assert.equal(normCancel.retryable, false);
  });

  it('handles malformed, null, or primitive errors without leaking raw technical messages', () => {
    const normNull = normalizeError(null);
    assert.equal(normNull.category, ERROR_CATEGORIES.UNKNOWN);
    assert.ok(normNull.userMessage.length > 0);

    const normRaw = normalizeError(new Error('TypeError: Cannot read properties of undefined at http://10.0.0.5:3000/api/v1/orders'));
    assert.equal(normRaw.category, ERROR_CATEGORIES.UNKNOWN);
    assert.doesNotMatch(normRaw.userMessage, /TypeError|10\.0\.0\.5|undefined/i);
    assert.match(normRaw.technicalMessage, /10\.0\.0\.5/);
  });
});

describe('API Client Error Integration', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    getGlobalToastStore().clear();
    globalThis.localStorage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    getGlobalToastStore().clear();
  });

  it('attaches normalizedError while preserving AxiosError instance and properties, without showing Toast or swallowing errors', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosError({
        status: 400,
        code: 'ERR_BAD_REQUEST',
        message: 'Request failed with status code 400',
        config,
        data: {
          error: {
            code: 'ORDER_STOCK_UNAVAILABLE',
            message: 'Insufficient stock',
            trace_id: 'trace-api-101',
          },
        },
      });
    };

    let caught = null;
    try {
      await apiClient.post('/orders', { items: [] });
    } catch (err) {
      caught = err;
    }

    assert.ok(caught, 'API Client must reject and not swallow the error');
    assert.equal(caught instanceof AxiosError, true);
    assert.equal(caught.isAxiosError, true);
    assert.equal(caught.response?.status, 400);
    assert.equal(caught.config?.url, '/orders');
    assert.equal(caught.code, 'ERR_BAD_REQUEST');
    assert.ok(caught.normalizedError);
    assert.equal(caught.normalizedError.code, 'ORDER_STOCK_UNAVAILABLE');
    assert.equal(caught.normalizedError.traceId, 'trace-api-101');
    assert.equal(caught.normalizedError.userMessage, BUSINESS_ERROR_REGISTRY.ORDER_STOCK_UNAVAILABLE.message);
    assert.equal(getGlobalToastStore().getSnapshot().toasts.length, 0);
  });

  it('preserves single-flight 401 refresh token flow and retries queued requests', async () => {
    storage.setItem('taca_access_token', 'expired-token');
    storage.setItem('taca_refresh_token', 'live-refresh-token-1');

    let protectedCalls = 0;
    let refreshCalls = 0;
    const originalPost = axios.post;
    axios.post = async (url, body) => {
      assert.match(url, /\/auth\/refresh$/);
      assert.equal(body?.refresh_token, 'live-refresh-token-1');
      refreshCalls += 1;
      return {
        data: {
          data: {
            tokens: {
              access_token: 'fresh-access-token-1',
              refresh_token: 'fresh-refresh-token-1',
            },
          },
        },
      };
    };

    try {
      apiClient.defaults.adapter = async (config) => {
        const authHeader =
          typeof config.headers?.get === 'function'
            ? config.headers.get('Authorization')
            : config.headers?.Authorization;

        if (authHeader === 'Bearer expired-token') {
          throw makeAxiosError({
            status: 401,
            config,
            data: { error: { code: 'GATEWAY_TOKEN_EXPIRED', message: 'Expired' } },
          });
        }

        protectedCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { ok: true, url: config.url } },
        };
      };

      const [res1, res2] = await Promise.all([
        apiClient.get('/seller/orders'),
        apiClient.get('/seller/wallet/balance'),
      ]);

      assert.equal(refreshCalls, 1);
      assert.equal(protectedCalls, 2);
      assert.equal(res1.data.ok, true);
      assert.equal(res2.data.ok, true);
      assert.equal(storage.getItem('taca_access_token'), 'fresh-access-token-1');
    } finally {
      axios.post = originalPost;
    }
  });

  it('attaches normalizedError when 401 has no refresh token and does not swallow error', async () => {
    storage.setItem('taca_access_token', 'expired-token');
    let logoutFired = false;
    const prevDispatch = globalThis.dispatchEvent;
    globalThis.dispatchEvent = (evt) => {
      if (evt?.type === 'auth:logout') logoutFired = true;
      return true;
    };

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosError({
        status: 401,
        config,
        data: { error: { code: 'GATEWAY_AUTH_REQUIRED' } },
      });
    };

    let caught = null;
    try {
      await apiClient.get('/orders');
    } catch (err) {
      caught = err;
    } finally {
      globalThis.dispatchEvent = prevDispatch;
    }

    assert.ok(caught);
    assert.equal(logoutFired, true);
    assert.equal(caught.normalizedError?.category, ERROR_CATEGORIES.AUTHENTICATION);
    assert.equal(caught.normalizedError?.requiresAuth, true);
  });
});

describe('Batch 5D — Seller Wallet BE error codes', () => {
  it('maps SELLER_WALLET_RECOVERY_REQUIRED (409, conflict, non-retryable) across response envelopes', () => {
    const entry = lookupBusinessError('SELLER_WALLET_RECOVERY_REQUIRED');
    assert.ok(entry);
    assert.equal(entry.category, ERROR_CATEGORIES.CONFLICT);
    assert.equal(entry.retryable, false);
    assert.doesNotMatch(entry.message, /thử lại/i);

    for (const data of [
      { error: { code: 'SELLER_WALLET_RECOVERY_REQUIRED', message: 'Seller wallet requires financial reconciliation' } },
      { code: 'SELLER_WALLET_RECOVERY_REQUIRED', message: 'Seller wallet requires financial reconciliation' },
    ]) {
      const err = makeAxiosError({ status: 409, config: { url: '/seller/wallet' }, data });
      const normalized = normalizeError(err);
      assert.equal(normalized.status, 409);
      assert.equal(normalized.code, 'SELLER_WALLET_RECOVERY_REQUIRED');
      assert.equal(normalized.category, ERROR_CATEGORIES.CONFLICT);
      assert.equal(normalized.retryable, false);
      assert.equal(getSafeErrorMessage(err, 'Fallback'), entry.message);
    }
  });

  it('maps SHOP_ELIGIBILITY_UNAVAILABLE (503, server, retryable) across response envelopes', () => {
    const entry = lookupBusinessError('SHOP_ELIGIBILITY_UNAVAILABLE');
    assert.ok(entry);
    assert.equal(entry.category, ERROR_CATEGORIES.SERVER);
    assert.equal(entry.retryable, true);
    assert.match(entry.message, /xác minh điều kiện/i);
    assert.match(entry.message, /thử lại sau/i);

    for (const data of [
      { error: { code: 'SHOP_ELIGIBILITY_UNAVAILABLE', message: 'Unable to verify shop eligibility' } },
      { code: 'SHOP_ELIGIBILITY_UNAVAILABLE', message: 'Unable to verify shop eligibility' },
    ]) {
      const err = makeAxiosError({ status: 503, config: { url: '/seller/wallet' }, data });
      const normalized = normalizeError(err);
      assert.equal(normalized.status, 503);
      assert.equal(normalized.code, 'SHOP_ELIGIBILITY_UNAVAILABLE');
      assert.equal(normalized.category, ERROR_CATEGORIES.SERVER);
      assert.equal(normalized.retryable, true);
      assert.equal(getSafeErrorMessage(err, 'Fallback'), entry.message);
    }
  });

  it('keeps WALLET_NOT_FOUND separate and leaves unknown codes on fallback message', async () => {
    const { isWalletNotInitializedError } = await import(
      '../apps/seller/src/features/finance/utils/sellerFinanceState.js'
    );

    const notFoundEntry = lookupBusinessError('WALLET_NOT_FOUND');
    assert.ok(notFoundEntry);
    assert.equal(notFoundEntry.category, ERROR_CATEGORIES.BUSINESS);
    assert.equal(notFoundEntry.retryable, false);
    assert.notEqual(
      notFoundEntry.message,
      lookupBusinessError('SELLER_WALLET_RECOVERY_REQUIRED').message
    );
    assert.notEqual(
      notFoundEntry.message,
      lookupBusinessError('SHOP_ELIGIBILITY_UNAVAILABLE').message
    );

    const recoveryErr = makeAxiosError({
      status: 409,
      data: { error: { code: 'SELLER_WALLET_RECOVERY_REQUIRED' } },
    });
    const eligibilityErr = makeAxiosError({
      status: 503,
      data: { error: { code: 'SHOP_ELIGIBILITY_UNAVAILABLE' } },
    });
    const walletNotFoundErr = makeAxiosError({
      status: 404,
      data: { error: { code: 'WALLET_NOT_FOUND' } },
    });
    const unknownErr = makeAxiosError({
      status: 409,
      data: { error: { code: 'UNKNOWN_WALLET_CODE_XYZ', message: 'SQLSTATE 42000 leak' } },
    });

    assert.equal(isWalletNotInitializedError(walletNotFoundErr), true);
    assert.equal(isWalletNotInitializedError(recoveryErr), false);
    assert.equal(isWalletNotInitializedError(eligibilityErr), false);
    assert.equal(getSafeErrorMessage(unknownErr, 'Thông báo mặc định'), 'Thông báo mặc định');
  });
});
