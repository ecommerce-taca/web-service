import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks, createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import axios, { AxiosError } from 'axios';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const esbuild = require('../apps/buyer/node_modules/esbuild');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL &&
      !context.parentURL.includes('node_modules') &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(js|jsx|mjs|json|cjs)$/.test(specifier)
    ) {
      const jsCandidate = new URL(`${specifier}.js`, context.parentURL);
      if (fs.existsSync(fileURLToPath(jsCandidate))) {
        return nextResolve(`${specifier}.js`, context);
      }
      const jsxCandidate = new URL(`${specifier}.jsx`, context.parentURL);
      if (fs.existsSync(fileURLToPath(jsxCandidate))) {
        return nextResolve(`${specifier}.jsx`, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8');
      const transformed = esbuild.transformSync(source, {
        loader: 'jsx',
        jsx: 'automatic',
        format: 'esm',
      });
      return { format: 'module', shortCircuit: true, source: transformed.code };
    }
    return nextLoad(url, context);
  },
});

const { default: RemoteErrorBoundary } = await import(
  '../apps/shell/src/components/common/RemoteErrorBoundary.jsx'
);
const { default: OnboardingAlerts } = await import(
  '../apps/seller/src/features/onboarding/components/OnboardingAlerts.jsx'
);
const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);
const {
  DEFAULT_CHECKOUT_WARNING_MESSAGE,
  formatCheckoutWarning,
  formatCheckoutWarnings,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutWarning.js');

describe('Phase 2 – Critical User-Facing Error Leakage', () => {
  it('ERR-01: RemoteErrorBoundary never renders raw technical error.message or stack trace', () => {
    const boundary = new RemoteErrorBoundary({
      appName: 'Kênh Người Bán',
      children: React.createElement('div'),
    });
    boundary.state = {
      hasError: true,
      error: new Error('Failed to fetch dynamically imported module: http://10.0.0.8:5175/assets/remoteEntry.js'),
    };

    const html = renderToStaticMarkup(boundary.render());
    assert.match(html, /Không thể kết nối tới Kênh Người Bán/);
    assert.match(html, /Tải lại phân hệ/);
    assert.doesNotMatch(html, /10\.0\.0\.8|remoteEntry\.js|dynamically imported/i);
  });

  it('ERR-02: getSafeErrorMessage prioritizes business mapping > caller fallbackMessage > category fallback, and suppresses cancellation', () => {
    // 1. Trusted business error mapping wins over caller fallbackMessage
    const knownErr = new AxiosError(
      'Request failed with status code 409',
      'ERR_BAD_REQUEST',
      { url: '/inventory' },
      {},
      {
        status: 409,
        statusText: '409',
        headers: {},
        config: { url: '/inventory' },
        data: {
          error: {
            code: 'INVENTORY_CONCURRENCY_CONFLICT',
            message: 'Version mismatch in DB',
          },
        },
      }
    );
    const knownMsg = getSafeErrorMessage(knownErr, 'Fallback ngữ cảnh');
    assert.match(knownMsg, /Tồn kho SKU vừa thay đổi/i);

    // 2. Caller fallbackMessage is used when there is no trusted business code mapping
    const rawAxiosErr = new AxiosError(
      'Request failed with status code 500',
      'ERR_BAD_RESPONSE',
      { url: '/orders' },
      {},
      {
        status: 500,
        statusText: '500',
        headers: {},
        config: { url: '/orders' },
        data: {
          message: 'JDBC SQLSTATE 42P01 relation "orders" does not exist',
        },
      }
    );
    const callerFallbackMsg = getSafeErrorMessage(rawAxiosErr, 'Không thể tải danh sách đơn hàng.');
    assert.equal(callerFallbackMsg, 'Không thể tải danh sách đơn hàng.');
    assert.doesNotMatch(callerFallbackMsg, /JDBC|SQLSTATE|relation|Request failed/i);

    // 3. Category fallback from normalizer is used when neither business mapping nor caller fallback is provided
    const categoryFallbackMsg = getSafeErrorMessage(rawAxiosErr);
    assert.match(categoryFallbackMsg, /Hệ thống đang gặp sự cố tạm thời/i);
    assert.doesNotMatch(categoryFallbackMsg, /JDBC|SQLSTATE|relation/i);

    // 4. Cancellation returns empty string even if fallbackMessage is passed
    const cancelErr = new axios.CanceledError('aborted');
    assert.equal(isCancellation(cancelErr), true);
    assert.equal(getSafeErrorMessage(cancelErr, 'Fallback'), '');
  });

  it('ERR-03: OnboardingAlerts maps known blocker codes and never renders raw unknown blocker codes', () => {
    const html = renderToStaticMarkup(
      React.createElement(OnboardingAlerts, {
        kycStatus: 'DRAFT',
        rejectReason: '',
        blockers: ['SHOP_NOT_REGISTERED', 'KYC_DOCUMENT_REQUIRED', 'UNKNOWN_INTERNAL_BLOCKER_XYZ'],
      })
    );

    assert.match(html, /Gian hàng chưa được đăng ký/);
    assert.match(html, /giấy tờ định danh KYC/);
    assert.match(html, /Vui lòng kiểm tra và hoàn tất các thông tin còn thiếu/);
    assert.doesNotMatch(html, /SHOP_NOT_REGISTERED|KYC_DOCUMENT_REQUIRED|UNKNOWN_INTERNAL_BLOCKER_XYZ/);
  });

  it('ERR-04: formatCheckoutWarning and formatCheckoutWarnings handle known, unknown, raw-leak, invalid, and duplicate warnings safely', () => {
    // 1. Known string code
    const knownString = formatCheckoutWarning('ORDER_PRICE_CHANGED');
    assert.match(knownString, /Đơn giá sản phẩm đã thay đổi/i);

    // 2. Object { code, message } with raw technical details in message
    const knownObj = formatCheckoutWarning({
      code: 'ORDER_STOCK_UNAVAILABLE',
      message: 'JDBC SQLSTATE 23505 at OrderService.java:88 http://10.0.0.5:8082',
    });
    assert.match(knownObj, /không đủ số lượng tồn kho/i);
    assert.doesNotMatch(knownObj, /JDBC|SQLSTATE|OrderService|10\.0\.0\.5/i);

    // 3. Object with only message (no code) -> safe fallback, never raw message
    const msgOnly = formatCheckoutWarning({ message: 'Raw backend warning text' });
    assert.equal(msgOnly, DEFAULT_CHECKOUT_WARNING_MESSAGE);
    assert.doesNotMatch(msgOnly, /Raw backend/i);

    // 4. Unknown code -> safe fallback, never raw code
    assert.equal(formatCheckoutWarning('INTERNAL_WARNING_CODE_999'), DEFAULT_CHECKOUT_WARNING_MESSAGE);
    assert.equal(
      formatCheckoutWarning({ code: 'UNKNOWN_WARN_XYZ', message: 'internal detail' }),
      DEFAULT_CHECKOUT_WARNING_MESSAGE
    );

    // 5. null, undefined, and invalid inputs
    assert.equal(formatCheckoutWarning(null), DEFAULT_CHECKOUT_WARNING_MESSAGE);
    assert.equal(formatCheckoutWarning(undefined), DEFAULT_CHECKOUT_WARNING_MESSAGE);
    assert.equal(formatCheckoutWarning(12345), DEFAULT_CHECKOUT_WARNING_MESSAGE);
    assert.equal(formatCheckoutWarning({}), DEFAULT_CHECKOUT_WARNING_MESSAGE);

    // 6. Two different unknown warnings sharing the same fallback -> deduplicated to 1
    const sameFallbackDedup = formatCheckoutWarnings([
      { code: 'UNKNOWN_A' },
      { code: 'UNKNOWN_B', message: 'something' },
    ]);
    assert.deepEqual(sameFallbackDedup, [DEFAULT_CHECKOUT_WARNING_MESSAGE]);

    // 7. Duplicate known warnings -> deduplicated to 1, while distinct known warnings are preserved
    const mixedWarnings = formatCheckoutWarnings([
      'ORDER_PRICE_CHANGED',
      { code: 'ORDER_PRICE_CHANGED', message: 'raw' },
      'ORDER_VOUCHER_EXPIRED',
    ]);
    assert.equal(mixedWarnings.length, 2);
    assert.match(mixedWarnings[0], /Đơn giá sản phẩm đã thay đổi/i);
    assert.match(mixedWarnings[1], /Mã giảm giá đã hết hạn/i);
  });
});
