import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios, { AxiosError } from 'axios';

import { BUSINESS_ERROR_REGISTRY, lookupBusinessError } from '../shared/utils/error-registry.js';
import {
  ERROR_CATEGORIES,
  getSafeErrorMessage,
  isCancellation,
  normalizeError,
} from '../shared/utils/error-normalizer.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeAxiosError = ({
  status = 500,
  code = undefined,
  message = 'Request failed with status code 500',
  data = undefined,
  hasResponse = true,
} = {}) =>
  new AxiosError(
    message,
    code,
    { url: '/inventory-forecast/dashboard', headers: {} },
    {},
    hasResponse ? { status, statusText: String(status), headers: {}, config: {}, data } : undefined
  );

const EXPECTED_FORECAST_CODES = [
  {
    code: 'FORECAST_UNAUTHENTICATED',
    status: 401,
    category: ERROR_CATEGORIES.AUTHENTICATION,
    retryable: false,
    requiresAuth: true,
    rawLeak: 'Missing gateway identity',
  },
  {
    code: 'FORECAST_FORBIDDEN',
    status: 403,
    category: ERROR_CATEGORIES.PERMISSION,
    retryable: false,
    rawLeak: 'Shop scope mismatch',
  },
  {
    code: 'FORECAST_INVALID_CONFIG',
    status: 400,
    category: ERROR_CATEGORIES.VALIDATION,
    retryable: false,
    rawLeak: 'Incomplete model pair',
  },
  {
    code: 'FORECAST_INVALID_HORIZON',
    status: 400,
    category: ERROR_CATEGORIES.VALIDATION,
    retryable: false,
    rawLeak: 'Horizon must be 7, 14 or 30',
  },
  {
    code: 'FORECAST_SKU_NOT_FOUND',
    status: 404,
    category: ERROR_CATEGORIES.BUSINESS,
    retryable: false,
    rawLeak: 'SKU not found',
  },
  {
    code: 'FORECAST_ALERT_NOT_FOUND',
    status: 404,
    category: ERROR_CATEGORIES.BUSINESS,
    retryable: false,
    rawLeak: 'Alert not found',
  },
  {
    code: 'FORECAST_MODEL_NOT_FOUND',
    status: 404,
    category: ERROR_CATEGORIES.BUSINESS,
    retryable: false,
    rawLeak: 'Model not found',
  },
  {
    code: 'FORECAST_INTERNAL_ERROR',
    status: 500,
    category: ERROR_CATEGORIES.SERVER,
    retryable: true,
    rawLeak: 'Traceback (most recent call last): KeyError',
  },
];

describe('Batch 1 — Forecast Error Normalization (EH-01..EH-03)', () => {
  it('1 & 2. registers all 8 verified FORECAST_* codes with valid category, retryable, and Vietnamese copy', () => {
    const validCategories = new Set(Object.values(ERROR_CATEGORIES));

    for (const spec of EXPECTED_FORECAST_CODES) {
      const entry = lookupBusinessError(spec.code);
      assert.ok(entry, `Missing registry entry for ${spec.code}`);
      assert.equal(entry.code, spec.code);
      assert.equal(entry.category, spec.category);
      assert.ok(validCategories.has(entry.category), `Invalid category for ${spec.code}: ${entry.category}`);
      assert.equal(entry.retryable, spec.retryable);
      if (spec.requiresAuth) {
        assert.equal(entry.requiresAuth, true);
      }
      assert.ok(typeof entry.message === 'string' && entry.message.trim().length > 0);
      assert.doesNotMatch(entry.message, /Missing gateway|Shop scope|Incomplete model|Traceback|AxiosError/i);

      const err = makeAxiosError({
        status: spec.status,
        data: { error: { code: spec.code, message: spec.rawLeak, details: {}, trace_id: `trace-${spec.code}` } },
      });
      const normalized = normalizeError(err);
      assert.equal(normalized.code, spec.code);
      assert.equal(normalized.userMessage, entry.message);
      assert.equal(normalized.traceId, `trace-${spec.code}`);
      assert.equal(getSafeErrorMessage(err, 'Fallback'), entry.message);
      assert.ok(!getSafeErrorMessage(err, 'Fallback').includes(spec.rawLeak));
    }
  });

  it('3 & 4. AdminForecastPage and ForecastPage remove raw BE/Axios message reads and use getSafeErrorMessage + isCancellation', () => {
    const adminPage = readRepoFile('apps/admin/src/features/forecast/pages/AdminForecastPage.jsx');
    const sellerPage = readRepoFile('apps/seller/src/features/forecast/pages/ForecastPage.jsx');

    for (const [name, source] of [
      ['AdminForecastPage', adminPage],
      ['ForecastPage', sellerPage],
    ]) {
      assert.match(source, /import\s*\{[^}]*getSafeErrorMessage[^}]*\}\s*from\s*'[^']*shared\/utils\/error-normalizer'/, `${name} must import getSafeErrorMessage`);
      assert.match(source, /import\s*\{[^}]*isCancellation[^}]*\}\s*from\s*'[^']*shared\/utils\/error-normalizer'/, `${name} must import isCancellation`);
      assert.doesNotMatch(source, /response\??\.data\??\.error\??\.message/, `${name} must not read raw BE error.message`);
      assert.doesNotMatch(source, /\b(e|err)\??\.message\b/, `${name} must not render raw error.message`);
      assert.doesNotMatch(source, /\berrorText\b/, `${name} must not use raw errorText helper`);
    }

    assert.equal((adminPage.match(/getSafeErrorMessage\(/g) || []).length, 2);
    assert.equal((adminPage.match(/isCancellation\(/g) || []).length, 2);
    assert.equal((sellerPage.match(/getSafeErrorMessage\(/g) || []).length, 4);
    assert.equal((sellerPage.match(/isCancellation\(/g) || []).length, 4);
  });

  it('5. uses safe fallback for unknown forecast error codes and ignores raw BE text', () => {
    const unknownErr = makeAxiosError({
      status: 422,
      data: {
        error: {
          code: 'FORECAST_UNKNOWN_FUTURE_CODE',
          message: 'SQLAlchemy OperationalError at app/storage/projections.py:42',
        },
      },
    });
    const msg = getSafeErrorMessage(unknownErr, 'Không thể tải dữ liệu dự báo tồn kho.');
    assert.equal(msg, 'Không thể tải dữ liệu dự báo tồn kho.');
    assert.doesNotMatch(msg, /SQLAlchemy|OperationalError|projections\.py/i);
  });

  it('6. handles network error without leaking technical message', () => {
    const netErr = makeAxiosError({
      code: 'ERR_NETWORK',
      message: 'Network Error',
      hasResponse: false,
    });
    const normalized = normalizeError(netErr);
    assert.equal(normalized.category, ERROR_CATEGORIES.NETWORK);
    assert.equal(normalized.retryable, true);
    const msg = getSafeErrorMessage(netErr, 'Không thể tải dữ liệu mô hình dự báo.');
    assert.equal(msg, 'Không thể tải dữ liệu mô hình dự báo.');
    assert.doesNotMatch(msg, /Network Error|ERR_NETWORK/i);
  });

  it('7. treats AbortError and Axios CanceledError as cancellations without error message', () => {
    const canceled = new axios.CanceledError('canceled');
    const abortErr = new DOMException('The operation was aborted.', 'AbortError');
    assert.equal(isCancellation(canceled), true);
    assert.equal(isCancellation(abortErr), true);
    assert.equal(getSafeErrorMessage(canceled, 'Fallback'), '');
    assert.equal(getSafeErrorMessage(abortErr, 'Fallback'), '');
  });

  it('8. keeps unrelated registry entries intact and avoids duplicate keys', () => {
    assert.equal(
      lookupBusinessError('PRODUCT_SHOP_SUSPENDED')?.message,
      'Sản phẩm hiện không khả dụng do cửa hàng đang tạm ngưng hoạt động.'
    );
    assert.equal(
      BUSINESS_ERROR_REGISTRY.PAYMENT_EXPIRED.category,
      ERROR_CATEGORIES.BUSINESS
    );
    assert.ok(Object.isFrozen(BUSINESS_ERROR_REGISTRY));
  });
});
