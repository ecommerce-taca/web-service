import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { BUSINESS_ERROR_REGISTRY, lookupBusinessError } = await import('../shared/utils/error-registry.js');
const {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  normalizeError,
} = await import('../shared/utils/error-normalizer.js');
const { getAuthErrorMessage } = await import('../apps/buyer/src/features/auth/utils/authError.js');
const { sellerProductApi } = await import(
  '../apps/seller/src/features/products/services/seller-product.api.js'
);
const { uploadKycDocumentFile } = await import('../apps/seller/src/services/seller-shop.api.js');

describe('Batch 4 — Internal Validation Errors & Auth Wording', () => {
  const originalAdapter = apiClient.defaults.adapter;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    globalThis.fetch = originalFetch;
    storage.clear();
  });

  it('1. uploadProductMedia empty file throws PRODUCT_MEDIA_INVALID and normalizes as validation', async () => {
    let caught = null;
    try {
      await sellerProductApi.uploadProductMedia('prod-1', { size: 0, type: 'image/jpeg' });
    } catch (err) {
      caught = err;
    }

    assert.ok(caught);
    assert.equal(caught.code, 'PRODUCT_MEDIA_INVALID');
    const norm = normalizeError(caught);
    assert.equal(norm.code, 'PRODUCT_MEDIA_INVALID');
    assert.equal(norm.category, ERROR_CATEGORIES.VALIDATION);
    assert.equal(norm.retryable, false);
    assert.equal(
      getSafeErrorMessage(caught, 'Fallback'),
      BUSINESS_ERROR_REGISTRY.PRODUCT_MEDIA_INVALID.message
    );
  });

  it('2. uploadKycDocumentFile empty file throws KYC_DOCUMENT_SIZE_INVALID and storage failure throws KYC_STORAGE_UNAVAILABLE', async () => {
    let emptyErr = null;
    try {
      await uploadKycDocumentFile({ size: 0, name: 'doc.pdf', type: 'application/pdf' }, 'BUSINESS_REGISTRATION');
    } catch (err) {
      emptyErr = err;
    }

    assert.ok(emptyErr);
    assert.equal(emptyErr.code, 'KYC_DOCUMENT_SIZE_INVALID');
    const emptyNorm = normalizeError(emptyErr);
    assert.equal(emptyNorm.category, ERROR_CATEGORIES.VALIDATION);
    assert.equal(emptyNorm.retryable, false);
    assert.equal(
      getSafeErrorMessage(emptyErr, 'Fallback'),
      BUSINESS_ERROR_REGISTRY.KYC_DOCUMENT_SIZE_INVALID.message
    );

    // Live storage presign missing upload_url
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'seller-jwt');
    apiClient.defaults.adapter = async (config) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        data: {
          document_id: 'doc-123',
          object_key: 'kyc/doc-123.pdf',
          upload_url: '',
        },
      },
    });

    const sampleFile = new File(['hello-pdf'], 'doc.pdf', { type: 'application/pdf' });
    let storageErr = null;
    try {
      await uploadKycDocumentFile(sampleFile, 'BUSINESS_REGISTRATION');
    } catch (err) {
      storageErr = err;
    }

    assert.ok(storageErr);
    assert.equal(storageErr.code, 'KYC_STORAGE_UNAVAILABLE');
    const storageNorm = normalizeError(storageErr);
    assert.equal(storageNorm.category, ERROR_CATEGORIES.SERVER);
    assert.equal(storageNorm.retryable, true);
    assert.equal(
      getSafeErrorMessage(storageErr, 'Fallback'),
      BUSINESS_ERROR_REGISTRY.KYC_STORAGE_UNAVAILABLE.message
    );
  });

  it('3. distinguishes authentication (401) wording from authorization (403) wording', () => {
    const authUnauth = lookupBusinessError('AUTH_UNAUTHORIZED');
    assert.equal(authUnauth.category, ERROR_CATEGORIES.AUTHENTICATION);
    assert.equal(authUnauth.requiresAuth, true);
    assert.equal(authUnauth.retryable, false);
    assert.equal(authUnauth.message, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
    assert.doesNotMatch(authUnauth.message, /không có quyền/i);

    const err401Default = getAuthErrorMessage(
      new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', {}, {}, {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config: {},
        data: {},
      }),
      'profile'
    );
    assert.doesNotMatch(err401Default, /không có quyền/i);
    assert.match(err401Default, /đăng nhập/i);

    const err403 = getAuthErrorMessage(
      new AxiosError('Forbidden', 'ERR_BAD_REQUEST', {}, {}, {
        status: 403,
        statusText: 'Forbidden',
        headers: {},
        config: {},
        data: { error: { code: 'RBAC_PERMISSION_DENIED', message: 'Forbidden' } },
      }),
      'profile'
    );
    assert.match(err403, /không có đủ quyền/i);
    assert.doesNotMatch(err403, /đăng nhập lại/i);
  });

  it('4. keeps network error distinct from invalid refresh token and preserves fieldErrors + trace_id', () => {
    const netErr = new AxiosError('Network Error', 'ERR_NETWORK');
    const netNorm = normalizeError(netErr);
    assert.equal(netNorm.category, ERROR_CATEGORIES.NETWORK);
    assert.equal(netNorm.retryable, true);
    assert.doesNotMatch(netNorm.userMessage, /hết hạn|đăng nhập lại/i);

    const valErr = new AxiosError('Bad Request', 'ERR_BAD_REQUEST', {}, {}, {
      status: 400,
      statusText: 'Bad Request',
      headers: {},
      config: {},
      data: {
        error: {
          code: 'AUTH_INVALID_INPUT',
          message: 'Raw validation error',
          details: [{ field: 'email', message: 'Email không đúng định dạng.' }],
          trace_id: 'tr-b4-val-01',
        },
      },
    });
    const valNorm = normalizeError(valErr);
    assert.equal(valNorm.category, ERROR_CATEGORIES.VALIDATION);
    assert.equal(valNorm.traceId, 'tr-b4-val-01');
    assert.equal(valNorm.fieldErrors.email, 'Email không đúng định dạng.');

    const unknownErr = new AxiosError('Server Error', 'ERR_BAD_RESPONSE', {}, {}, {
      status: 500,
      statusText: 'Internal Server Error',
      headers: {},
      config: {},
      data: { error: { code: 'SOME_UNKNOWN_CODE', message: 'SQLSTATE[42P01]' } },
    });
    assert.equal(getSafeErrorMessage(unknownErr, 'Fallback an toàn'), 'Fallback an toàn');
  });
});
