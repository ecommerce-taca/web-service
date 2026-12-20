import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AxiosError } from 'axios';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const buyerRequire = createRequire(new URL('../apps/buyer/package.json', import.meta.url));
const esbuild = buyerRequire('esbuild');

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
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (err?.code === 'ERR_MODULE_NOT_FOUND' && !specifier.startsWith('.') && !specifier.startsWith('/')) {
        try {
          const resolved = buyerRequire.resolve(specifier);
          return nextResolve(pathToFileURL(resolved).href, context);
        } catch {
          throw err;
        }
      }
      throw err;
    }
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

const { MemoryRouter } = await import('react-router-dom');
const { default: apiClient, isMockMode } = await import('../shared/utils/api-client.js');
const { getSafeErrorMessage } = await import('../shared/utils/error-normalizer.js');
const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { AuthContext } = await import('../apps/buyer/src/features/auth/contexts/AuthContext.js');
const { CartContext } = await import('../apps/buyer/src/features/cart/contexts/CartContext.js');
const { saveStoredLocalCart } = await import('../apps/buyer/src/features/cart/services/cart.api.js');
const {
  DEFAULT_CHECKOUT_WARNING_MESSAGE,
  formatCheckoutWarning,
  formatCheckoutWarnings,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutWarning.js');
const {
  createCheckoutSessionController,
  executeCheckoutPreview,
  executeCheckoutSubmit,
  normalizePreviewSummary,
  resolveCartLineItemId,
  resolveCheckoutBreakdown,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutSubmission.js');
const { createCheckoutAttemptTracker } = await import(
  '../apps/buyer/src/features/checkout/utils/checkoutIdempotency.js'
);
const { orderApi } = await import(
  '../apps/buyer/src/features/account/services/order.api.js'
);
const { default: CheckoutPage } = await import(
  '../apps/buyer/src/features/checkout/pages/CheckoutPage.jsx'
);
const { ToastProvider } = await import('../shared/ui-components/src/index.js');

const makeAxiosResponse = (config, status, data) => ({
  status,
  statusText: String(status),
  headers: {},
  config,
  data,
});

const makeAxiosRejection = (config, status, data) => {
  const res = makeAxiosResponse(config, status, data);
  return new AxiosError(`Request failed with status code ${status}`, undefined, config, {}, res);
};

describe('Batch 2B-1 — Checkout Preview, Shipping Fee & Warnings', () => {
  let originalAdapter;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter;
    storage.clear();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('1. Missing cart_id or address_id in live mode skips POST /checkout/preview and clears stale state', async () => {
    let apiCalls = 0;
    apiClient.defaults.adapter = async (config) => {
      apiCalls += 1;
      return makeAxiosResponse(config, 200, { data: { summary: { grand_total: 100000 } } });
    };

    let previewSummary = { grand_total: 999000 };
    let previewWarnings = ['Cảnh báo cũ'];
    let previewError = 'Lỗi cũ';
    let previewLoading = true;

    const missingAddrRes = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 100000, quantity: 1 }],
      addressId: null,
      voucherIds: [],
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(apiCalls, 0);
    assert.equal(missingAddrRes.skipped, true);
    assert.equal(missingAddrRes.reason, 'missing_address_id');
    assert.equal(previewSummary, null);
    assert.deepEqual(previewWarnings, []);
    assert.equal(previewError, '');
    assert.equal(previewLoading, false);

    storage.removeItem('taca_cart_id');
    previewSummary = { grand_total: 555000 };
    const missingCartRes = await executeCheckoutPreview({
      orderApi,
      cartId: null,
      items: [{ item_id: 'item-1', price: 100000, quantity: 1 }],
      addressId: 'addr-1',
      voucherIds: [],
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(apiCalls, 0);
    assert.equal(missingCartRes.skipped, true);
    assert.equal(missingCartRes.reason, 'missing_cart_id');
    assert.equal(previewSummary, null);
    assert.equal(previewLoading, false);
  });

  it('2. Preview success uses server subtotal, shipping_fee, discount, tax, and grand_total without client overrides', async () => {
    apiClient.defaults.adapter = async (config) => {
      assert.equal(config.url, '/checkout/preview');
      return makeAxiosResponse(config, 200, {
        data: {
          summary: {
            subtotal: 6000000,
            shipping_fee: 45000,
            discount: 150000,
            tax: 545455,
            grand_total: 5895000,
            currency: 'VND',
          },
          warnings: [],
          expires_at: '2026-12-14T15:00:00Z',
        },
      });
    };

    let previewSummary = null;
    let previewLoading = false;
    let previewError = '';
    const loadingStates = [];

    const res = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 6000000, quantity: 1 }],
      addressId: 'addr-1',
      voucherIds: ['vch-1'],
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewLoading: (v) => {
        previewLoading = v;
        loadingStates.push(v);
      },
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(res.ok, true);
    assert.equal(previewLoading, false);
    assert.deepEqual(loadingStates, [true, false]);
    assert.equal(previewError, '');

    const breakdown = resolveCheckoutBreakdown({
      items: [{ item_id: 'item-1', price: 5900000, quantity: 1 }], // khác subtotal client để kiểm chứng dùng số server
      previewSummary,
      previewLoading,
      previewError,
    });

    assert.equal(breakdown.hasValidPreview, true);
    assert.equal(breakdown.source, 'preview');
    assert.equal(breakdown.subtotal, 6000000);
    assert.equal(breakdown.shippingFee, 45000);
    assert.equal(breakdown.discount, 150000);
    assert.equal(breakdown.tax, 545455);
    assert.equal(breakdown.grandTotal, 5895000);
  });

  it('3. Preserves exact 0 values for shipping_fee, discount, tax, and grand_total', () => {
    const normalized = normalizePreviewSummary({
      summary: {
        subtotal: 0,
        shipping_fee: 0,
        discount: 0,
        tax: 0,
        grand_total: 0,
      },
    });
    assert.ok(normalized);
    assert.equal(normalized.subtotal, 0);
    assert.equal(normalized.shipping_fee, 0);
    assert.equal(normalized.discount, 0);
    assert.equal(normalized.tax, 0);
    assert.equal(normalized.grand_total, 0);

    const breakdown = resolveCheckoutBreakdown({
      items: [{ item_id: 'item-1', price: 250000, quantity: 1 }],
      previewSummary: normalized,
      previewLoading: false,
      previewError: '',
    });

    assert.equal(breakdown.hasValidPreview, true);
    assert.equal(breakdown.shippingFee, 0);
    assert.equal(breakdown.discount, 0);
    assert.equal(breakdown.tax, 0);
    assert.equal(breakdown.grandTotal, 0);
  });

  it('4. Handles null/missing optional fields and rejects invalid preview payloads safely', async () => {
    // A. Optional fields null/missing while grand_total valid -> keeps grand_total and null breakdown fields
    const partial = normalizePreviewSummary({
      summary: {
        subtotal: 300000,
        shipping_fee: null,
        discount: undefined,
        grand_total: 300000,
      },
    });
    assert.equal(partial.grand_total, 300000);
    assert.equal(partial.shipping_fee, null);
    assert.equal(partial.discount, null);
    assert.equal(partial.tax, null);

    const partialBreakdown = resolveCheckoutBreakdown({
      items: [{ item_id: 'item-1', price: 300000, quantity: 1 }],
      previewSummary: partial,
    });
    assert.equal(partialBreakdown.hasValidPreview, true);
    assert.equal(partialBreakdown.shippingFee, null);
    assert.equal(partialBreakdown.discount, null);
    assert.equal(partialBreakdown.grandTotal, 300000);

    // B. Invalid payloads (missing grand_total / NaN / negative / primitive / array)
    assert.equal(normalizePreviewSummary(null), null);
    assert.equal(normalizePreviewSummary([]), null);
    assert.equal(normalizePreviewSummary('invalid'), null);
    assert.equal(normalizePreviewSummary({ summary: { subtotal: 100000, grand_total: null } }), null);
    assert.equal(normalizePreviewSummary({ summary: { grand_total: 'NaN' } }), null);
    assert.equal(normalizePreviewSummary({ summary: { grand_total: -1000 } }), null);

    // C. Invalid server response in executeCheckoutPreview clears summary and sets safe previewError
    apiClient.defaults.adapter = async (config) =>
      makeAxiosResponse(config, 200, { data: { summary: { subtotal: 100000, grand_total: null } } });

    let previewSummary = { grand_total: 100000 };
    let previewError = '';
    const invalidRes = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 100000, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.invalid, true);
    assert.equal(previewSummary, null);
    assert.ok(previewError.length > 0);
  });

  it('5. Preview error clears previous stale previewSummary and exposes safe retryable message', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 503, {
        error: {
          code: 'CHECKOUT_DEPENDENCY_UNAVAILABLE',
          message: 'Shipment service JDBC connection refused at 10.0.0.12',
        },
      });
    };

    let previewSummary = { grand_total: 777000, shipping_fee: 15000 };
    let previewWarnings = ['Cảnh báo cũ'];
    let previewError = '';
    let previewLoading = false;

    const res = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 762000, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(res.ok, false);
    assert.equal(previewSummary, null);
    assert.deepEqual(previewWarnings, []);
    assert.equal(previewLoading, false);
    assert.equal(previewError, lookupBusinessError('CHECKOUT_DEPENDENCY_UNAVAILABLE').message);
    assert.doesNotMatch(previewError, /JDBC|10\.0\.0\.12/i);

    const breakdown = resolveCheckoutBreakdown({
      items: [{ item_id: 'item-1', price: 762000, quantity: 1 }],
      previewSummary,
      previewLoading,
      previewError,
    });
    assert.equal(breakdown.hasValidPreview, false);
    assert.equal(breakdown.source, 'error');
    assert.equal(breakdown.shippingFee, null);
    assert.equal(breakdown.grandTotal, null);
  });

  it('6. Out-of-order stale preview request (both success and error) cannot overwrite newer preview result', async () => {
    let resolveOldEntered;
    let resolveSlowOld;
    const oldEntered = new Promise((r) => { resolveOldEntered = r; });
    const slowOldGate = new Promise((r) => { resolveSlowOld = r; });
    let callCount = 0;

    apiClient.defaults.adapter = async (config) => {
      callCount += 1;
      const body = JSON.parse(config.data);
      if (body.address_id === 'addr-old') {
        resolveOldEntered();
        await slowOldGate;
        return makeAxiosResponse(config, 200, {
          data: {
            summary: { subtotal: 500000, shipping_fee: 15000, discount: 0, grand_total: 515000 },
            warnings: [{ code: 'STOCK_LOW', item_id: 'item-1', available_qty: 1 }],
          },
        });
      }
      return makeAxiosResponse(config, 200, {
        data: {
          summary: { subtotal: 500000, shipping_fee: 40000, discount: 50000, grand_total: 490000 },
          warnings: [],
        },
      });
    };

    const controller = createCheckoutSessionController();
    controller.syncSession('user-1');

    let previewSummary = null;
    let previewWarnings = [];
    let previewLoading = false;
    let previewError = '';

    const oldReq = controller.beginPreviewRequest();
    const pOld = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-old',
      signal: oldReq.signal,
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
      isSessionActive: oldReq.isValid,
    });
    await oldEntered;

    // Request mới bắt đầu trước khi request cũ hoàn tất (abort request cũ)
    const newReq = controller.beginPreviewRequest();
    const resNew = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-new',
      signal: newReq.signal,
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
      isSessionActive: newReq.isValid,
    });

    assert.equal(resNew.ok, true);
    assert.equal(previewSummary.grand_total, 490000);
    assert.equal(previewSummary.shipping_fee, 40000);
    assert.equal(previewLoading, false);

    // Request cũ hoàn tất muộn -> bị cancel, không đè state mới
    resolveSlowOld();
    const resOld = await pOld;
    assert.equal(callCount, 2);
    assert.equal(resOld.canceled, true);
    assert.equal(previewSummary.grand_total, 490000);
    assert.equal(previewSummary.shipping_fee, 40000);
    assert.deepEqual(previewWarnings, []);
    assert.equal(previewError, '');

    // Trường hợp request cũ trả về lỗi sau khi request mới đã thành công -> cũng không xóa summary mới hay set previewError
    let resolveErrOldEntered;
    let rejectErrOld;
    const errOldEntered = new Promise((r) => { resolveErrOldEntered = r; });
    const errOldGate = new Promise((_r, rej) => { rejectErrOld = rej; });
    apiClient.defaults.adapter = async (config) => {
      const body = JSON.parse(config.data);
      if (body.address_id === 'addr-old-err') {
        resolveErrOldEntered();
        await errOldGate;
      }
      return makeAxiosResponse(config, 200, {
        data: {
          summary: { subtotal: 500000, shipping_fee: 40000, discount: 50000, grand_total: 490000 },
          warnings: [],
        },
      });
    };

    const errReq = controller.beginPreviewRequest();
    const pErrOld = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-old-err',
      signal: errReq.signal,
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
      isSessionActive: errReq.isValid,
    });
    await errOldEntered;

    const okNewReq = controller.beginPreviewRequest();
    await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-new-2',
      signal: okNewReq.signal,
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
      isSessionActive: okNewReq.isValid,
    });
    rejectErrOld(new Error('late network drop'));
    const resErrOld = await pErrOld;
    assert.equal(resErrOld.canceled, true);
    assert.equal(previewSummary.grand_total, 490000);
    assert.equal(previewError, '');
    assert.equal(previewLoading, false);
  });

  it('7. Failed preview does not clear existing submit checkoutError and resets previewLoading', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, {
        error: { code: 'CHECKOUT_INTERNAL_ERROR', message: 'NullPointerException' },
      });
    };

    let checkoutError = 'Mã voucher áp dụng không hợp lệ hoặc đã hết hạn sử dụng.';
    let previewSummary = { grand_total: 200000 };
    let previewError = '';
    let previewLoading = false;

    const res = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 200000, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(res.ok, false);
    assert.equal(previewSummary, null);
    assert.equal(previewLoading, false);
    assert.ok(previewError.length > 0);
    assert.equal(checkoutError, 'Mã voucher áp dụng không hợp lệ hoặc đã hết hạn sử dụng.');
  });

  it('8. Formats preview warning codes with and without metadata safely without technical leaks', () => {
    const itemsById = {
      'item-1': { item_id: 'item-1', name: 'Sạc Anker 65W' },
    };

    const priceWithMeta = formatCheckoutWarning(
      {
        code: 'PRICE_CHANGED',
        item_id: 'item-1',
        old_price: 620000,
        new_price: 590000,
        message: 'SQLSTATE raw error http://10.0.0.1/internal',
      },
      { itemsById }
    );
    assert.match(priceWithMeta, /Sạc Anker 65W/);
    assert.match(priceWithMeta, /620\.000/);
    assert.match(priceWithMeta, /590\.000/);
    assert.doesNotMatch(priceWithMeta, /SQLSTATE|10\.0\.0\.1/i);

    const priceWithoutMeta = formatCheckoutWarning('PRICE_CHANGED');
    assert.match(priceWithoutMeta, /Đơn giá sản phẩm/i);

    const stockLowWithMeta = formatCheckoutWarning({
      code: 'STOCK_LOW',
      item_id: 'item-2',
      available_qty: 3,
    });
    assert.match(stockLowWithMeta, /3 sản phẩm/);
    assert.match(stockLowWithMeta, /item-2/);

    const stockLowNoMeta = formatCheckoutWarning('STOCK_LOW');
    assert.match(stockLowNoMeta, /còn ít hàng/i);

    const itemUnavailWithMeta = formatCheckoutWarning(
      { code: 'ITEM_UNAVAILABLE', item_id: 'item-1' },
      { itemsById }
    );
    assert.match(itemUnavailWithMeta, /Sạc Anker 65W/);
    assert.match(itemUnavailWithMeta, /loại khỏi đơn/i);

    const voucherWithCode = formatCheckoutWarning({
      code: 'VOUCHER_NOT_APPLICABLE',
      voucher_code: 'TACA200K',
    });
    assert.match(voucherWithCode, /TACA200K/);

    const voucherWithAltShape = formatCheckoutWarning({
      type: 'VOUCHER_NOT_APPLICABLE',
      code: 'SAVE10',
    });
    assert.match(voucherWithAltShape, /SAVE10/);

    // Bảo vệ trước raw leak trong item_id hoặc mã lạ
    const unsafeMeta = formatCheckoutWarning({
      code: 'ITEM_UNAVAILABLE',
      item_id: 'http://10.0.0.5/drop_table',
    });
    assert.doesNotMatch(unsafeMeta, /10\.0\.0\.5|drop_table/i);
    assert.equal(formatCheckoutWarning('UNKNOWN_PREVIEW_WARN'), DEFAULT_CHECKOUT_WARNING_MESSAGE);

    const deduped = formatCheckoutWarnings([
      { code: 'PRICE_CHANGED', item_id: 'item-1', old_price: 620000, new_price: 590000 },
      { code: 'PRICE_CHANGED', item_id: 'item-1', old_price: 620000, new_price: 590000 },
      { code: 'VOUCHER_NOT_APPLICABLE', voucher_code: 'SAVE10' },
    ], { itemsById });
    assert.equal(deduped.length, 2);
  });

  it('9. Error registry maps CHECKOUT_* codes without raw leaks and preserves getSafeErrorMessage priority', async () => {
    const requiredCodes = [
      'CHECKOUT_VOUCHER_SLOT_CONFLICT',
      'CHECKOUT_VOUCHER_INVALID',
      'CHECKOUT_VOUCHER_LIMIT_REACHED',
      'CHECKOUT_PRICE_CHANGED',
      'CHECKOUT_PRODUCT_UNAVAILABLE',
      'CHECKOUT_ADDRESS_INVALID',
    ];

    for (const code of requiredCodes) {
      const entry = lookupBusinessError(code);
      assert.ok(entry, `Missing registry entry for ${code}`);
      assert.ok(entry.message.length > 0);

      const err = makeAxiosRejection({ url: '/checkout', headers: {} }, 400, {
        error: {
          code,
          message: `Raw exception at CheckoutService.java:99 for ${code}`,
        },
      });
      const safeMsg = getSafeErrorMessage(err, 'Caller fallback');
      assert.equal(safeMsg, entry.message);
      assert.doesNotMatch(safeMsg, /CheckoutService|Raw exception/i);
    }

    // Kiểm tra ưu tiên: verified business > caller fallback > category fallback
    const unknown409 = makeAxiosRejection({ url: '/checkout', headers: {} }, 409, {
      error: { code: 'UNKNOWN_CONFLICT_XYZ', message: 'SQLSTATE 23505' },
    });
    assert.equal(getSafeErrorMessage(unknown409, 'Caller fallback message'), 'Caller fallback message');
    assert.doesNotMatch(getSafeErrorMessage(unknown409, ''), /SQLSTATE|23505/i);

    // executeCheckoutSubmit hiển thị đúng message của CHECKOUT_VOUCHER_LIMIT_REACHED (HTTP 409) thay vì generic 409
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 409, {
        error: {
          code: 'CHECKOUT_VOUCHER_LIMIT_REACHED',
          message: 'Voucher redemptions exhausted in DB row 42',
        },
      });
    };

    let checkoutError = '';
    const res = await executeCheckoutSubmit({
      submittingRef: { current: false },
      items: [{ id: 'item-1', price: 100000, quantity: 1 }],
      canFetchAccountData: true,
      sessionId: 'user-1',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-1',
      paymentMethod: 'COD',
      total: 100000,
      effectiveShippingFee: 0,
      orderNote: '',
      quoteToken: 'qt-test-limit',
      idempotencyTracker: createCheckoutAttemptTracker(),
      orderApi,
      setCheckoutError: (v) => { checkoutError = v; },
      setIsSubmitting: () => {},
      setPendingPayment: () => {},
      setPendingPaymentNotice: () => {},
      setIsVnpayModalOpen: () => {},
    });

    assert.equal(res.status, 'error');
    assert.equal(checkoutError, lookupBusinessError('CHECKOUT_VOUCHER_LIMIT_REACHED').message);
    assert.doesNotMatch(checkoutError, /DB row 42/i);
  });

  it('10. Shipping quote cannot override server preview shipping_fee and Checkout SSR never shows hardcoded 30.000 d', async () => {
    const requestedUrls = [];
    apiClient.defaults.adapter = async (config) => {
      requestedUrls.push(config.url);
      return makeAxiosResponse(config, 200, {
        data: {
          summary: {
            subtotal: 400000,
            shipping_fee: 0,
            discount: 0,
            grand_total: 400000,
          },
          warnings: [],
        },
      });
    };

    let previewSummary = null;
    await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 400000, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
    });

    assert.deepEqual(requestedUrls, ['/checkout/preview']);

    const breakdownWithQuote = resolveCheckoutBreakdown({
      items: [{ item_id: 'item-1', price: 400000, quantity: 1 }],
      previewSummary,
      shippingQuote: { shipping_fee: 32000 },
    });
    assert.equal(breakdownWithQuote.shippingFee, 0);
    assert.equal(breakdownWithQuote.shippingFromServer, true);
    assert.equal(breakdownWithQuote.grandTotal, 400000);

    // Kiểm tra SSR CheckoutPage không còn literal hardcode 30.000 ₫ khi chưa có preview
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/checkout'] },
        React.createElement(
          ToastProvider,
          null,
          React.createElement(
            AuthContext.Provider,
            { value: { user: { id: 'u-1', email: 'u1@example.com' }, isAuthenticated: true, openAuthModal: () => {} } },
            React.createElement(
              CartContext.Provider,
              {
                value: {
                  cartId: 'cart-1',
                  selectedItems: [{ id: 'item-1', name: 'Sản phẩm A', price: 250000, quantity: 1 }],
                  refreshCart: async () => {},
                  cartSyncError: null,
                  retryCartSync: async () => {},
                },
              },
              React.createElement(CheckoutPage)
            )
          )
        )
      )
    );
    assert.doesNotMatch(html, /Phí vận chuyển tiêu chuẩn: 30\.000/);
    assert.match(html, /Chưa tạm tính|Chưa xác định/);
  });

  it('11. Preview fail -> retry -> success clears previewError, updates previewSummary, and resets previewLoading', async () => {
    let attempt = 0;
    let resolveSecond;
    const secondGate = new Promise((r) => { resolveSecond = r; });

    apiClient.defaults.adapter = async (config) => {
      attempt += 1;
      if (attempt === 1) {
        throw makeAxiosRejection(config, 503, {
          error: { code: 'CHECKOUT_DEPENDENCY_UNAVAILABLE' },
        });
      }
      await secondGate;
      return makeAxiosResponse(config, 200, {
        data: {
          summary: {
            subtotal: 500000,
            shipping_fee: 30000,
            discount: 50000,
            tax: 0,
            grand_total: 480000,
          },
          warnings: [],
        },
      });
    };

    let previewSummary = { grand_total: 999000 };
    let previewError = '';
    let previewLoading = false;
    const loadingHistory = [];

    const args = {
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewLoading: (v) => {
        previewLoading = v;
        loadingHistory.push(v);
      },
      setPreviewError: (v) => { previewError = v; },
    };

    const failRes = await executeCheckoutPreview(args);
    assert.equal(failRes.ok, false);
    assert.equal(previewSummary, null);
    assert.equal(previewError, lookupBusinessError('CHECKOUT_DEPENDENCY_UNAVAILABLE').message);
    assert.equal(previewLoading, false);

    const retryPromise = executeCheckoutPreview(args);
    assert.equal(previewLoading, true);
    assert.equal(previewError, '');

    resolveSecond();
    const retryRes = await retryPromise;
    assert.equal(retryRes.ok, true);
    assert.equal(previewError, '');
    assert.equal(previewSummary.grand_total, 480000);
    assert.equal(previewLoading, false);
    assert.deepEqual(loadingHistory, [true, false, true, false]);
  });

  it('12. Session A -> B blocks late deferred error from Session A without overwriting B previewError, previewLoading, or summary', async () => {
    let resolveAEntered;
    let rejectAFail;
    const aEntered = new Promise((r) => { resolveAEntered = r; });
    const aFailGate = new Promise((_r, rej) => { rejectAFail = rej; });

    apiClient.defaults.adapter = async (config) => {
      const body = JSON.parse(config.data);
      if (body.address_id === 'addr-A') {
        resolveAEntered();
        await aFailGate;
      }
      return makeAxiosResponse(config, 200, {
        data: {
          summary: {
            subtotal: 250000,
            shipping_fee: 0,
            discount: 0,
            grand_total: 250000,
          },
          warnings: [],
        },
      });
    };

    const controller = createCheckoutSessionController();
    let previewSummary = null;
    let previewWarnings = [];
    let previewLoading = false;
    let previewError = '';

    const callbacks = {
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
      setPreviewError: (v) => { previewError = v; },
    };

    controller.syncSession('user-A', callbacks);
    const reqA = controller.beginPreviewRequest();
    const pA = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-A',
      items: [{ item_id: 'item-A', price: 100000, quantity: 1 }],
      addressId: 'addr-A',
      signal: reqA.signal,
      formatCheckoutWarnings,
      ...callbacks,
      isSessionActive: reqA.isValid,
    });
    await aEntered;

    // Chuyển sang session B -> reset sạch, rồi B load thành công
    controller.syncSession('user-B', callbacks);
    const reqB = controller.beginPreviewRequest();
    const resB = await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-B',
      items: [{ item_id: 'item-B', price: 250000, quantity: 1 }],
      addressId: 'addr-B',
      signal: reqB.signal,
      formatCheckoutWarnings,
      ...callbacks,
      isSessionActive: reqB.isValid,
    });

    assert.equal(resB.ok, true);
    assert.equal(previewSummary.grand_total, 250000);
    assert.equal(previewError, '');
    assert.equal(previewLoading, false);

    // Session A trả lỗi HTTP 500 muộn -> tuyệt đối không ghi đè state của B
    rejectAFail(
      makeAxiosRejection({ url: '/checkout/preview', headers: {} }, 500, {
        error: { code: 'CHECKOUT_INTERNAL_ERROR' },
      })
    );
    const resA = await pA;
    assert.equal(resA.canceled, true);
    assert.equal(previewSummary.grand_total, 250000);
    assert.equal(previewError, '');
    assert.equal(previewLoading, false);
    assert.deepEqual(previewWarnings, []);
  });

  it('13. Strictly rejects wrong-type numeric inputs ([], whitespace, boolean, NaN, Infinity, negative) while preserving valid 0', () => {
    // Summary sai kiểu cho grand_total
    for (const badTotal of [[], [100], '   ', '', false, true, {}, NaN, Infinity, -Infinity, -1, '-500']) {
      assert.equal(normalizePreviewSummary({ summary: { grand_total: badTotal } }), null);
    }

    // Field phụ sai kiểu trong summary hợp lệ -> trả null (tuyệt đối không biến thành 0)
    const cleanWithBadOptionals = normalizePreviewSummary({
      summary: {
        subtotal: [],
        shipping_fee: '   ',
        discount: false,
        tax: -10,
        grand_total: 150000,
      },
    });
    assert.ok(cleanWithBadOptionals);
    assert.equal(cleanWithBadOptionals.subtotal, null);
    assert.equal(cleanWithBadOptionals.shipping_fee, null);
    assert.equal(cleanWithBadOptionals.discount, null);
    assert.equal(cleanWithBadOptionals.tax, null);
    assert.equal(cleanWithBadOptionals.grand_total, 150000);

    // Giá trị 0 hợp lệ vẫn được giữ
    const zeroValid = normalizePreviewSummary({
      summary: {
        subtotal: 0,
        shipping_fee: '0',
        discount: 0,
        tax: 0,
        grand_total: 0,
      },
    });
    assert.deepEqual(
      {
        subtotal: zeroValid.subtotal,
        shipping_fee: zeroValid.shipping_fee,
        discount: zeroValid.discount,
        tax: zeroValid.tax,
        grand_total: zeroValid.grand_total,
      },
      { subtotal: 0, shipping_fee: 0, discount: 0, tax: 0, grand_total: 0 }
    );

    // Warning metadata sai kiểu -> không hiển thị "0 ₫" hay "0 sản phẩm"
    const badPriceWarn = formatCheckoutWarning({
      code: 'PRICE_CHANGED',
      old_price: '   ',
      new_price: [],
    });
    assert.doesNotMatch(badPriceWarn, /0\s*₫/);
    assert.equal(badPriceWarn, lookupBusinessError('PRICE_CHANGED').message);

    for (const badQty of [false, [], '   ', -5, Infinity, NaN, {}]) {
      const badStockWarn = formatCheckoutWarning({
        code: 'STOCK_LOW',
        available_qty: badQty,
      });
      assert.doesNotMatch(badStockWarn, /0 sản phẩm|-5 sản phẩm/);
      assert.equal(badStockWarn, lookupBusinessError('STOCK_LOW').message);
    }

    // available_qty = 0 hợp lệ vẫn hiển thị đúng
    const zeroStockWarn = formatCheckoutWarning({
      code: 'STOCK_LOW',
      item_id: 'item-1',
      available_qty: 0,
    });
    assert.match(zeroStockWarn, /0 sản phẩm/);
  });

  it('14. Mock preview uses real stored mock cart items and never falls back to fake 0 d', async () => {
    storage.setItem('taca_mock_mode', 'true');
    assert.equal(isMockMode(), true);

    saveStoredLocalCart([
      {
        id: '2-SONY-XM5-BLK',
        itemId: '2-SONY-XM5-BLK',
        price: 7490000,
        quantity: 1,
      },
    ]);

    let previewSummary = null;
    let previewError = '';
    const res = await executeCheckoutPreview({
      orderApi,
      cartId: null,
      items: [{ id: '2-SONY-XM5-BLK', itemId: '2-SONY-XM5-BLK', price: 7490000, quantity: 1 }],
      addressId: null,
      voucherIds: ['TACA_DISCOUNT_TACA200K', 'TACA_FREESHIP_1'],
      formatCheckoutWarnings,
      isMockModeFn: isMockMode,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewError: (v) => { previewError = v; },
    });

    assert.equal(res.ok, true);
    assert.equal(previewError, '');
    assert.ok(previewSummary);
    assert.equal(previewSummary.subtotal, 7490000);
    assert.equal(previewSummary.shipping_fee, 30000);
    assert.equal(previewSummary.discount, 230000);
    assert.equal(previewSummary.grand_total, 7290000);

    // Khi mock cart rỗng / không khớp với item được chọn -> không bịa 0 ₫, trả lỗi an toàn
    saveStoredLocalCart([]);
    const missingMockRes = await executeCheckoutPreview({
      orderApi,
      cartId: null,
      items: [{ id: 'missing-mock-item', price: 500000, quantity: 1 }],
      addressId: null,
      voucherIds: [],
      formatCheckoutWarnings,
      isMockModeFn: isMockMode,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewError: (v) => { previewError = v; },
    });
    assert.equal(missingMockRes.ok, false);
    assert.equal(previewSummary, null);
    assert.ok(previewError.length > 0);
    assert.doesNotMatch(previewError, /MOCK_CART_ITEMS_UNAVAILABLE/);
  });

  it('15. LOW-02: Preview and Submit extract consistent selected_item_ids prioritizing item_id over id', async () => {
    const item = {
      id: 'prod-1',
      sku_id: 'sku-1',
      item_id: 'cart-item-uuid-99',
      name: 'Sản phẩm chuẩn contract',
      price: 150000,
      quantity: 2,
    };
    assert.equal(resolveCartLineItemId(item), 'cart-item-uuid-99');

    const sentPayloads = [];
    apiClient.defaults.adapter = async (config) => {
      const parsed = JSON.parse(config.data);
      sentPayloads.push({ url: config.url, body: parsed });
      if (config.url === '/checkout/preview') {
        return makeAxiosResponse(config, 200, {
          data: {
            summary: { subtotal: 300000, shipping_fee: 0, discount: 0, grand_total: 300000 },
            warnings: [],
          },
        });
      }
      return makeAxiosResponse(config, 201, {
        data: {
          orders: [{ order_id: 'ord-99', order_number: 'TC-99', status: 'CONFIRMED' }],
          payment_next_action: { type: 'NONE' },
        },
      });
    };

    await executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [item],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: () => {},
      setPreviewWarnings: () => {},
    });

    await executeCheckoutSubmit({
      submittingRef: { current: false },
      items: [item],
      canFetchAccountData: true,
      sessionId: 'user-1',
      selectedAddress: { id: 'addr-1' },
      isMockModeFn: () => false,
      cartId: 'cart-1',
      paymentMethod: 'COD',
      total: 300000,
      effectiveShippingFee: 0,
      orderNote: '',
      quoteToken: 'qt-test-preview-submit',
      idempotencyTracker: createCheckoutAttemptTracker(),
      orderApi,
      setCheckoutError: () => {},
      setIsSubmitting: () => {},
      setPendingPayment: () => {},
      setPendingPaymentNotice: () => {},
      setIsVnpayModalOpen: () => {},
    });

    assert.equal(sentPayloads.length, 2);
    assert.deepEqual(sentPayloads[0], {
      url: '/checkout/preview',
      body: {
        cart_id: 'cart-1',
        selected_item_ids: ['cart-item-uuid-99'],
        address_id: 'addr-1',
        voucher_ids: [],
      },
    });
    assert.deepEqual(sentPayloads[1].body.selected_item_ids, ['cart-item-uuid-99']);
  });

  it('16. REV2-B2B1-01: Mock preview enforces 1-1 selected item matching (rejects partial match & duplicate cart IDs, deduplicates selected IDs)', async () => {
    storage.setItem('taca_mock_mode', 'true');
    const makePreviewArgs = (items) => {
      const state = { summary: { grand_total: 123 }, warnings: ['old'], error: '', loading: false };
      return {
        state,
        args: {
          orderApi,
          cartId: null,
          items,
          addressId: null,
          voucherIds: [],
          formatCheckoutWarnings,
          isMockModeFn: isMockMode,
          setPreviewSummary: (v) => { state.summary = v; },
          setPreviewWarnings: (v) => { state.warnings = v; },
          setPreviewError: (v) => { state.error = v; },
          setPreviewLoading: (v) => { state.loading = v; },
        },
      };
    };

    // 1) 3 selected IDs, cart chỉ có 2 item -> phải fail
    saveStoredLocalCart([
      { id: 'item-1', price: 100000, quantity: 1 },
      { id: 'item-2', price: 200000, quantity: 1 },
    ]);
    const partialCall = makePreviewArgs([
      { id: 'item-1', price: 100000, quantity: 1 },
      { id: 'item-2', price: 200000, quantity: 1 },
      { id: 'item-3', price: 300000, quantity: 1 },
    ]);
    const partialRes = await executeCheckoutPreview(partialCall.args);
    assert.equal(partialRes.ok, false);
    assert.equal(partialCall.state.summary, null);
    assert.ok(partialCall.state.error.length > 0);
    assert.doesNotMatch(partialCall.state.error, /MOCK_CART_ITEMS_UNAVAILABLE/);

    // 2) 3 selected IDs, đủ 3 item -> thành công
    saveStoredLocalCart([
      { id: 'item-1', price: 100000, quantity: 1 },
      { id: 'item-2', price: 200000, quantity: 2 },
      { id: 'item-3', price: 300000, quantity: 1 },
    ]);
    const fullCall = makePreviewArgs([
      { id: 'item-1', price: 100000, quantity: 1 },
      { id: 'item-2', price: 200000, quantity: 2 },
      { id: 'item-3', price: 300000, quantity: 1 },
    ]);
    const fullRes = await executeCheckoutPreview(fullCall.args);
    assert.equal(fullRes.ok, true);
    assert.equal(fullCall.state.error, '');
    assert.equal(fullCall.state.summary.subtotal, 800000);
    assert.equal(fullCall.state.summary.shipping_fee, 30000);
    assert.equal(fullCall.state.summary.grand_total, 830000);

    // 3) Selected IDs có duplicate -> không cộng trùng
    saveStoredLocalCart([{ id: 'item-1', price: 150000, quantity: 1 }]);
    const dupSelectedCall = makePreviewArgs([
      { id: 'item-1', price: 150000, quantity: 1 },
      { id: 'item-1', price: 150000, quantity: 1 },
    ]);
    const dupSelectedRes = await executeCheckoutPreview(dupSelectedCall.args);
    assert.equal(dupSelectedRes.ok, true);
    assert.equal(dupSelectedCall.state.summary.subtotal, 150000);
    assert.equal(dupSelectedCall.state.summary.grand_total, 180000);

    // 4) Cart có hai item cùng ID với dữ liệu khác nhau -> fail closed
    saveStoredLocalCart([
      { id: 'dup-1', price: 100000, quantity: 1 },
      { id: 'dup-1', price: 250000, quantity: 2 },
    ]);
    const dupCartCall = makePreviewArgs([{ id: 'dup-1', price: 100000, quantity: 1 }]);
    const dupCartRes = await executeCheckoutPreview(dupCartCall.args);
    assert.equal(dupCartRes.ok, false);
    assert.equal(dupCartCall.state.summary, null);
    assert.ok(dupCartCall.state.error.length > 0);

    // 5) Cart rỗng -> fail an toàn
    saveStoredLocalCart([]);
    const emptyCartCall = makePreviewArgs([{ id: 'item-1', price: 100000, quantity: 1 }]);
    const emptyCartRes = await executeCheckoutPreview(emptyCartCall.args);
    assert.equal(emptyCartRes.ok, false);
    assert.equal(emptyCartCall.state.summary, null);
    assert.ok(emptyCartCall.state.error.length > 0);
  });

  it('17. REV2-B2B1-02: Mock preview strictly validates item price and quantity without skipping or coercing invalid entries to 0', async () => {
    storage.setItem('taca_mock_mode', 'true');

    const runWithStoredCart = async (storedItems) => {
      saveStoredLocalCart(storedItems);
      let summary = { grand_total: 999 };
      let error = '';
      const res = await executeCheckoutPreview({
        orderApi,
        cartId: null,
        items: [{ id: 'item-test', price: 100000, quantity: 1 }],
        addressId: null,
        voucherIds: [],
        formatCheckoutWarnings,
        isMockModeFn: isMockMode,
        setPreviewSummary: (v) => { summary = v; },
        setPreviewWarnings: () => {},
        setPreviewError: (v) => { error = v; },
      });
      return { res, summary, error };
    };

    // Các trường hợp price không hợp lệ (kể cả price: null khi có unit_price_snapshot -> không fallback âm thầm)
    const invalidPriceCarts = [
      [{ id: 'item-test', quantity: 1 }],
      [{ id: 'item-test', price: null, quantity: 1 }],
      [{ id: 'item-test', price: null, unit_price_snapshot: 100000, quantity: 1 }],
      [{ id: 'item-test', price: '   ', quantity: 1 }],
      [{ id: 'item-test', price: [], quantity: 1 }],
      [{ id: 'item-test', price: false, quantity: 1 }],
      [{ id: 'item-test', price: NaN, quantity: 1 }],
      [{ id: 'item-test', price: Infinity, quantity: 1 }],
      [{ id: 'item-test', price: -1000, quantity: 1 }],
    ];

    for (const badCart of invalidPriceCarts) {
      const { res, summary, error } = await runWithStoredCart(badCart);
      assert.equal(res.ok, false);
      assert.equal(summary, null);
      assert.ok(error.length > 0);
    }

    // price: 0 và "0" hợp lệ
    for (const validZeroPrice of [0, '0']) {
      const { res, summary, error } = await runWithStoredCart([
        { id: 'item-test', price: validZeroPrice, quantity: 1 },
      ]);
      assert.equal(res.ok, true);
      assert.equal(error, '');
      assert.equal(summary.subtotal, 0);
      assert.equal(summary.grand_total, 0);
    }

    // Các trường hợp quantity không hợp lệ
    const invalidQtyCarts = [
      [{ id: 'item-test', price: 100000 }],
      [{ id: 'item-test', price: 100000, quantity: 0 }],
      [{ id: 'item-test', price: 100000, quantity: -1 }],
      [{ id: 'item-test', price: 100000, quantity: false }],
      [{ id: 'item-test', price: 100000, quantity: [] }],
      [{ id: 'item-test', price: 100000, quantity: '   ' }],
      [{ id: 'item-test', price: 100000, quantity: NaN }],
      [{ id: 'item-test', price: 100000, quantity: Infinity }],
    ];

    for (const badCart of invalidQtyCarts) {
      const { res, summary, error } = await runWithStoredCart(badCart);
      assert.equal(res.ok, false);
      assert.equal(summary, null);
      assert.ok(error.length > 0);
    }

    // quantity: 1 và "2" hợp lệ
    const q1 = await runWithStoredCart([{ id: 'item-test', price: 100000, quantity: 1 }]);
    assert.equal(q1.res.ok, true);
    assert.equal(q1.summary.subtotal, 100000);
    assert.equal(q1.summary.grand_total, 130000);

    const q2 = await runWithStoredCart([{ id: 'item-test', price: 100000, quantity: '2' }]);
    assert.equal(q2.res.ok, true);
    assert.equal(q2.summary.subtotal, 200000);
    assert.equal(q2.summary.grand_total, 230000);
  });

  it('18. REV2-B2B1-03: Unmount while executeCheckoutPreview is pending (without abort signal) ignores late 200 and 500 responses', async () => {
    let resolveEntered1;
    let resolveGate1;
    const entered1 = new Promise((r) => { resolveEntered1 = r; });
    const gate1 = new Promise((r) => { resolveGate1 = r; });

    apiClient.defaults.adapter = async (config) => {
      resolveEntered1();
      await gate1;
      return makeAxiosResponse(config, 200, {
        data: { summary: { subtotal: 300000, shipping_fee: 0, discount: 0, grand_total: 300000 } },
      });
    };

    let mounted = true;
    let previewSummary = null;
    let previewWarnings = ['giữ nguyên'];
    let previewError = 'error-before';
    let previewLoading = false;

    const pSuccessAfterUnmount = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 300000, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      isMounted: () => mounted,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewError: (v) => { previewError = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
    });

    await entered1;
    // Khi đang request, previewLoading đã chuyển true, rồi component unmount (không kích hoạt AbortController)
    assert.equal(previewLoading, true);
    mounted = false;
    previewSummary = { grand_total: 888 };
    previewWarnings = ['snapshot-post-unmount'];
    previewError = '';

    resolveGate1();
    const res1 = await pSuccessAfterUnmount;
    assert.equal(res1.canceled, true);
    assert.deepEqual(previewSummary, { grand_total: 888 });
    assert.deepEqual(previewWarnings, ['snapshot-post-unmount']);
    assert.equal(previewError, '');
    assert.equal(previewLoading, true);

    // Trường hợp late error 500 trả về sau unmount (vẫn không dùng abort signal)
    let resolveEntered2;
    let rejectGate2;
    const entered2 = new Promise((r) => { resolveEntered2 = r; });
    const gate2 = new Promise((_r, rej) => { rejectGate2 = rej; });

    apiClient.defaults.adapter = async () => {
      resolveEntered2();
      await gate2;
    };

    mounted = true;
    previewLoading = false;
    previewSummary = { grand_total: 555 };
    previewError = '';

    const pErrorAfterUnmount = executeCheckoutPreview({
      orderApi,
      cartId: 'cart-1',
      items: [{ item_id: 'item-1', price: 555, quantity: 1 }],
      addressId: 'addr-1',
      formatCheckoutWarnings,
      isMounted: () => mounted,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: (v) => { previewWarnings = v; },
      setPreviewError: (v) => { previewError = v; },
      setPreviewLoading: (v) => { previewLoading = v; },
    });

    await entered2;
    mounted = false;
    previewSummary = { grand_total: 777 };

    rejectGate2(
      makeAxiosRejection({ url: '/checkout/preview', headers: {} }, 500, {
        error: { code: 'CHECKOUT_INTERNAL_ERROR' },
      })
    );
    const res2 = await pErrorAfterUnmount;
    assert.equal(res2.canceled, true);
    assert.deepEqual(previewSummary, { grand_total: 777 });
    assert.equal(previewError, '');
    assert.equal(previewLoading, true);
  });

  it('19. PRE-COMMIT-01: Mock preview rejects non-empty selected_item_ids even if payload includes subtotal when mock cart is empty or uninitialized', async () => {
    storage.setItem('taca_mock_mode', 'true');

    // A) localStorage['taca_cart_items'] = [] + payload có subtotal: 500000 -> phải reject với MOCK_CART_ITEMS_UNAVAILABLE
    saveStoredLocalCart([]);
    await assert.rejects(
      () =>
        orderApi.previewCheckout({
          cart_id: 'mock-cart',
          selected_item_ids: ['item-1'],
          address_id: 'addr-1',
          voucher_ids: [],
          subtotal: 500000,
          total: 500000,
        }),
      (err) => err instanceof Error && err.message === 'MOCK_CART_ITEMS_UNAVAILABLE'
    );

    let previewSummary = { grand_total: 500000 };
    let previewError = '';
    const emptyCartExec = await executeCheckoutPreview({
      orderApi,
      cartId: 'mock-cart',
      items: [{ id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-1',
      voucherIds: [],
      formatCheckoutWarnings,
      isMockModeFn: isMockMode,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewError: (v) => { previewError = v; },
    });
    assert.equal(emptyCartExec.ok, false);
    assert.equal(previewSummary, null);
    assert.ok(previewError.length > 0);
    assert.doesNotMatch(previewError, /MOCK_CART_ITEMS_UNAVAILABLE|500000/);

    // B) localStorage['taca_cart_items'] chưa khởi tạo (removed / null) + subtotal: 500000 -> phải reject fail closed
    storage.removeItem('taca_cart_items');
    await assert.rejects(
      () =>
        orderApi.previewCheckout({
          cart_id: 'mock-cart',
          selected_item_ids: ['item-1'],
          address_id: 'addr-1',
          voucher_ids: [],
          subtotal: 500000,
          total: 500000,
        }),
      (err) => err instanceof Error && err.message === 'MOCK_CART_ITEMS_UNAVAILABLE'
    );

    previewSummary = { grand_total: 500000 };
    previewError = '';
    const uninitExec = await executeCheckoutPreview({
      orderApi,
      cartId: 'mock-cart',
      items: [{ id: 'item-1', price: 500000, quantity: 1 }],
      addressId: 'addr-1',
      voucherIds: [],
      formatCheckoutWarnings,
      isMockModeFn: isMockMode,
      setPreviewSummary: (v) => { previewSummary = v; },
      setPreviewWarnings: () => {},
      setPreviewError: (v) => { previewError = v; },
    });
    assert.equal(uninitExec.ok, false);
    assert.equal(previewSummary, null);
    assert.ok(previewError.length > 0);
    assert.doesNotMatch(previewError, /MOCK_CART_ITEMS_UNAVAILABLE|500000/);
  });
});
