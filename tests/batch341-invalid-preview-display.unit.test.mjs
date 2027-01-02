import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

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

const {
  normalizePreviewSummary,
  resolveCheckoutBreakdown,
  executeCheckoutPreview,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutSubmission.js');

const {
  formatCheckoutWarning,
  formatCheckoutWarnings,
  hasBlockingPreviewWarnings,
  mapPreviewWarningsByItemId,
} = await import('../apps/buyer/src/features/checkout/utils/checkoutWarning.js');

const { default: CheckoutSummarySidebar } = await import(
  '../apps/buyer/src/features/checkout/components/CheckoutSummarySidebar.jsx'
);

const { default: CheckoutItemsSection } = await import(
  '../apps/buyer/src/features/checkout/components/CheckoutItemsSection.jsx'
);

const formatCurrency = (value) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
    Number.isFinite(Number(value)) ? Number(value) : 0
  );

describe('Batch 3.4.1 — Checkout Invalid Preview Display Regression', () => {
  const sampleItems = [
    {
      id: 'item-1',
      item_id: 'item-1',
      shop_id: 'shop-1',
      shopName: 'Shop A',
      name: 'Sản phẩm A',
      variant: 'Màu Đen',
      price: 250000,
      quantity: 1,
    },
  ];

  it('Case A: all items unavailable (shops: [], zero summary, quote_token: null) never shows free shipping or 0 grand total', () => {
    const rawPreview = {
      shops: [],
      summary: {
        subtotal: 0,
        shipping_fee: 0,
        gross_shipping_fee: 0,
        net_shipping_fee: 0,
        total_shipping_fee: 0,
        discount: 0,
        tax: 0,
        grand_total: 0,
        currency: 'VND',
      },
      warnings: [{ code: 'ITEM_UNAVAILABLE', item_id: 'item-1' }],
    };

    const normalized = normalizePreviewSummary(rawPreview);
    assert.equal(normalized.quote_token, null);
    assert.deepEqual(normalized.shops, []);

    const breakdown = resolveCheckoutBreakdown({
      items: sampleItems,
      previewSummary: normalized,
      mockMode: false,
    });
    assert.equal(breakdown.hasValidPreview, false);
    assert.equal(breakdown.hasValidShippingQuote, false);
    assert.equal(breakdown.isBlocked, true);
    assert.equal(breakdown.shippingFee, null);
    assert.equal(breakdown.netShippingFee, null);
    assert.equal(breakdown.grandTotal, null);
    assert.equal(breakdown.subtotalFromServer, false);
    assert.equal(breakdown.subtotal, 250000);

    const sidebarHtml = renderToStaticMarkup(
      createElement(CheckoutSummarySidebar, {
        items: sampleItems,
        breakdown,
        previewLoading: false,
        previewError: '',
        canFetchAccountData: true,
        selectedAddressId: 'addr-1',
        selectedShopVouchers: [],
        selectedTacaVoucher: null,
        selectedFreeshipVoucher: null,
        isSubmitting: false,
        pendingPaymentNotice: null,
        pendingPayment: null,
        quoteExpired: false,
        missingQuoteToken: true,
        onOpenVoucherModal: () => {},
        onPlaceOrder: () => {},
        formatCurrency,
      })
    );

    assert.doesNotMatch(sidebarHtml, /Miễn phí/);
    assert.match(sidebarHtml, /Chưa xác định/);
    assert.match(sidebarHtml, /disabled=""/);
    assert.equal(hasBlockingPreviewWarnings(rawPreview.warnings), true);
  });

  it('Case B: valid quote with legitimate shipping_fee = 0 still shows free shipping and enables order button', () => {
    const rawPreview = {
      quote_token: 'qt-valid-free-ship',
      expires_at: '2099-01-01T00:00:00Z',
      shops: [
        {
          shop_id: 'shop-1',
          shop_name: 'Shop A',
          cod_enabled: true,
          subtotal: 250000,
          shipping_fee: 0,
          gross_shipping_fee: 0,
          net_shipping_fee: 0,
          freeship_discount: 0,
          shop_total: 250000,
        },
      ],
      summary: {
        subtotal: 250000,
        shipping_fee: 0,
        gross_shipping_fee: 0,
        net_shipping_fee: 0,
        discount: 0,
        tax: 0,
        grand_total: 250000,
        currency: 'VND',
      },
      warnings: [],
    };

    const normalized = normalizePreviewSummary(rawPreview);
    const breakdown = resolveCheckoutBreakdown({
      items: sampleItems,
      previewSummary: normalized,
      mockMode: false,
      quoteExpired: false,
    });

    assert.equal(breakdown.hasValidPreview, true);
    assert.equal(breakdown.hasValidShippingQuote, true);
    assert.equal(breakdown.shippingFee, 0);
    assert.equal(breakdown.netShippingFee, 0);
    assert.equal(breakdown.grandTotal, 250000);

    const sidebarHtml = renderToStaticMarkup(
      createElement(CheckoutSummarySidebar, {
        items: sampleItems,
        breakdown,
        previewLoading: false,
        previewError: '',
        canFetchAccountData: true,
        selectedAddressId: 'addr-1',
        selectedShopVouchers: [],
        selectedTacaVoucher: null,
        selectedFreeshipVoucher: null,
        isSubmitting: false,
        pendingPaymentNotice: null,
        pendingPayment: null,
        quoteExpired: false,
        missingQuoteToken: false,
        onOpenVoucherModal: () => {},
        onPlaceOrder: () => {},
        formatCurrency,
      })
    );

    assert.match(sidebarHtml, /Miễn phí/);
    assert.doesNotMatch(sidebarHtml, /disabled=""/);
  });

  it('Case C: mixed valid + unavailable item maps warning ONLY to exact item_id and never attaches unidentifiable warnings', () => {
    const items = [
      ...sampleItems,
      {
        id: 'item-2',
        item_id: 'item-2',
        shop_id: 'shop-1',
        shopName: 'Shop A',
        name: 'Sản phẩm B',
        variant: 'Màu Trắng',
        price: 120000,
        quantity: 2,
      },
    ];
    const warnings = [
      { code: 'ITEM_UNAVAILABLE', item_id: 'item-2' },
      { code: 'STOCK_LOW', item_id: 'item-1', available_qty: 0 },
      { code: 'PARCEL_DATA_MISSING' }, // no item_id -> must NOT attach to item-1 or item-2
      { code: 'ITEM_UNAVAILABLE', item_id: 'bad id with spaces' }, // invalid token
    ];

    const warningMap = mapPreviewWarningsByItemId(warnings);
    assert.equal(warningMap.size, 2);
    assert.equal(warningMap.get('item-2')[0].code, 'ITEM_UNAVAILABLE');
    assert.equal(warningMap.get('item-2')[0].label, 'Sản phẩm không khả dụng');
    assert.equal(warningMap.get('item-1')[0].code, 'STOCK_LOW');
    assert.equal(warningMap.get('item-1')[0].label, 'Không đủ tồn kho (còn 0)');

    const breakdown = resolveCheckoutBreakdown({
      items,
      previewSummary: {
        quote_token: null,
        shops: [{ shop_id: 'shop-1', subtotal: 250000, shipping_fee: 20000, grand_total: 270000 }],
        summary: { subtotal: 250000, shipping_fee: 20000, grand_total: 270000 },
        warnings,
      },
      mockMode: false,
    });
    assert.equal(breakdown.hasValidPreview, false);
    assert.equal(breakdown.isBlocked, true);

    const itemsHtml = renderToStaticMarkup(
      createElement(CheckoutItemsSection, {
        items,
        previewLoading: false,
        previewError: '',
        breakdown,
        itemWarningsById: warningMap,
        formatCurrency,
      })
    );
    assert.match(itemsHtml, /Sản phẩm không khả dụng/);
    assert.match(itemsHtml, /Không đủ tồn kho \(còn 0\)/);
    assert.doesNotMatch(itemsHtml, /Thiếu thông tin vận chuyển/);
    assert.doesNotMatch(itemsHtml, /Miễn phí vận chuyển tiêu chuẩn/);
  });

  it('Case D: missing parcel data never shows free shipping and distinguishes SHOP_WAREHOUSE_MISSING', () => {
    const warnings = [
      { code: 'PARCEL_DATA_MISSING', item_id: 'item-1', missing_fields: ['WEIGHT', 'DIMENSIONS'] },
    ];
    const breakdown = resolveCheckoutBreakdown({
      items: sampleItems,
      previewSummary: {
        shops: [],
        summary: { subtotal: 0, shipping_fee: 0, grand_total: 0 },
        warnings,
      },
      mockMode: false,
    });
    assert.equal(breakdown.hasValidPreview, false);
    assert.equal(breakdown.hasValidShippingQuote, false);
    assert.equal(breakdown.grandTotal, null);

    const warningMap = mapPreviewWarningsByItemId(warnings);
    assert.equal(warningMap.get('item-1')[0].label, 'Thiếu thông tin vận chuyển');
    assert.match(
      formatCheckoutWarning({ code: 'SHOP_WAREHOUSE_MISSING' }),
      /cấu hình kho lấy hàng/
    );
  });

  it('Case E: preview request network/HTTP error clears summary and raw warnings', async () => {
    let summaryState = { grand_total: 100000, quote_token: 'old' };
    let rawWarningsState = [{ code: 'ITEM_UNAVAILABLE', item_id: 'item-1' }];
    let errorState = '';

    const res = await executeCheckoutPreview({
      orderApi: {
        previewCheckout: async () => {
          throw new Error('Network error');
        },
      },
      cartId: 'cart-1',
      items: sampleItems,
      addressId: 'addr-1',
      formatCheckoutWarnings,
      setPreviewSummary: (v) => { summaryState = v; },
      setPreviewWarnings: () => {},
      setPreviewRawWarnings: (v) => { rawWarningsState = v; },
      setPreviewLoading: () => {},
      setPreviewError: (v) => { errorState = v; },
      isMockModeFn: () => false,
    });

    assert.equal(res.ok, false);
    assert.equal(summaryState, null);
    assert.deepEqual(rawWarningsState, []);
    assert.ok(errorState.length > 0);
  });

  it('Case F: mock mode still resolves valid breakdown without quote_token or shops[]', () => {
    const mockSummary = normalizePreviewSummary({
      subtotal: 250000,
      shipping_fee: 0,
      discount: 0,
      tax: 0,
      grand_total: 250000,
      currency: 'VND',
    });
    const breakdown = resolveCheckoutBreakdown({
      items: sampleItems,
      previewSummary: mockSummary,
      mockMode: true,
    });
    assert.equal(breakdown.hasValidPreview, true);
    assert.equal(breakdown.hasValidShippingQuote, true);
    assert.equal(breakdown.shippingFee, 0);
    assert.equal(breakdown.grandTotal, 250000);
  });
});
