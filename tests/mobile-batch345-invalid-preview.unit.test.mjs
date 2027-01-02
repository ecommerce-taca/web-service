import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const {
  formatCheckoutWarning,
  isBlockingCheckoutWarning,
  mapMobilePreviewWarningsByItemId,
  resolveMobileCheckoutPreviewState,
} = await import('../mobile/src/features/orders/services/order-mapper.js');

const readRepoFile = (relPath) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Batch 3.4.5 — Mobile Checkout Invalid Preview Fix', () => {
  const voucherEval = {
    subtotal: 250000,
    shippingFee: 35000,
    shopDiscount: 0,
    platformDiscount: 0,
    freeshipDiscount: 0,
    voucherDiscount: 0,
    totalSavings: 0,
    grandTotal: 285000,
  };

  it('API mapping & UI source guards: order.api.js preserves blocked === true and checkout.jsx uses Chưa xác định + item badges', () => {
    const orderApiSrc = readRepoFile('mobile/src/features/orders/services/order.api.js');
    assert.match(orderApiSrc, /blocked:\s*data\.blocked\s*===\s*true/);
    assert.match(orderApiSrc, /quoteToken:/);
    assert.match(orderApiSrc, /expiresAt:/);
    assert.match(orderApiSrc, /warnings:/);

    const hookSrc = readRepoFile('mobile/src/features/orders/hooks/useMobileCheckout.js');
    assert.match(hookSrc, /resolveMobileCheckoutPreviewState\(/);
    assert.match(hookSrc, /mapMobilePreviewWarningsByItemId\(/);
    assert.match(hookSrc, /preview\.blocked\s*===\s*true/);

    const checkoutSrc = readRepoFile('mobile/app/checkout.jsx');
    assert.match(checkoutSrc, /!preview\.blocked/);
    assert.match(checkoutSrc, /itemWarningsById/);
    assert.match(checkoutSrc, /'Chưa xác định'/);
    assert.doesNotMatch(checkoutSrc, /'Chưa tạm tính'/);
  });

  it('Case A: blocked=true, shops=[], no quoteToken invalidates preview and avoids fake 0 shipping/total', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: {
        blocked: true,
        shops: [],
        subtotal: 0,
        shippingFee: 0,
        netShippingFee: 0,
        grandTotal: 0,
        quoteToken: null,
        warnings: [{ code: 'ITEM_UNAVAILABLE', item_id: 'i1' }],
      },
      mockMode: false,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, false);
    assert.equal(state.hasValidQuote, false);
    assert.equal(state.isBlocked, true);
    assert.equal(state.hasBlockingPreviewWarnings, true);
    assert.equal(state.displayTotals.subtotal, 250000);
    assert.equal(state.displayTotals.shippingFee, null);
    assert.equal(state.displayTotals.netShippingFee, null);
    assert.equal(state.displayTotals.grandTotal, null);
  });

  it('Case B: SHOP_WAREHOUSE_MISSING is a blocking warning with distinct Vietnamese message', () => {
    const warning = { code: 'SHOP_WAREHOUSE_MISSING', shop_id: 'shop-1', item_id: 'i1' };
    assert.equal(isBlockingCheckoutWarning(warning), true);
    assert.match(formatCheckoutWarning(warning), /kho lấy hàng/);

    const map = mapMobilePreviewWarningsByItemId([
      warning,
      { code: 'PARCEL_DATA_MISSING' }, // no item_id -> must NOT attach
      { code: 'ITEM_UNAVAILABLE', item_id: 'bad id!' }, // invalid token -> must NOT attach
    ]);
    assert.equal(map.size, 1);
    assert.equal(map.get('i1')[0].code, 'SHOP_WAREHOUSE_MISSING');
    assert.equal(map.get('i1')[0].label, 'Chưa cấu hình kho lấy hàng');
  });

  it('Case C: blocked=true even when one shop exists remains invalid', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: {
        blocked: true,
        shops: [{ shop_id: 's1', shipping_fee: 20000, grand_total: 270000 }],
        subtotal: 250000,
        shippingFee: 20000,
        netShippingFee: 20000,
        grandTotal: 270000,
        quoteToken: 'qt-stale',
        warnings: [],
      },
      mockMode: false,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, false);
    assert.equal(state.hasValidQuote, false);
    assert.equal(state.displayTotals.grandTotal, null);
  });

  it('Case D: valid preview with blocked=false, quoteToken, shippingFee=0 preserves legitimate free shipping', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: {
        blocked: false,
        shops: [{ shop_id: 's1', shipping_fee: 0, grand_total: 250000 }],
        subtotal: 250000,
        shippingFee: 0,
        netShippingFee: 0,
        grandTotal: 250000,
        quoteToken: 'qt-free',
        warnings: [],
      },
      mockMode: false,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, true);
    assert.equal(state.hasValidQuote, true);
    assert.equal(state.displayTotals.shippingFee, 0);
    assert.equal(state.displayTotals.grandTotal, 250000);
  });

  it('Case E: valid preview with shippingFee > 0 keeps server totals', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: {
        blocked: false,
        shops: [{ shop_id: 's1', shipping_fee: 30000, grand_total: 280000 }],
        subtotal: 250000,
        shippingFee: 30000,
        netShippingFee: 30000,
        grandTotal: 280000,
        quoteToken: 'qt-paid',
        warnings: [],
      },
      mockMode: false,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, true);
    assert.equal(state.hasValidQuote, true);
    assert.equal(state.displayTotals.shippingFee, 30000);
    assert.equal(state.displayTotals.grandTotal, 280000);
  });

  it('Case F: expired quote invalidates preview and nulls computed totals', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: {
        blocked: false,
        quoteToken: 'qt-exp',
        subtotal: 250000,
        shippingFee: 0,
        netShippingFee: 0,
        grandTotal: 250000,
        warnings: [],
      },
      isQuoteExpired: true,
      mockMode: false,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, false);
    assert.equal(state.hasValidQuote, false);
    assert.equal(state.displayTotals.shippingFee, null);
    assert.equal(state.displayTotals.grandTotal, null);
  });

  it('Case G: preview network/503 error never exposes fake 0 shipping/total', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: null,
      isPreviewError: true,
      mockMode: false,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, false);
    assert.equal(state.hasValidQuote, false);
    assert.equal(state.displayTotals.subtotal, 250000);
    assert.equal(state.displayTotals.shippingFee, null);
    assert.equal(state.displayTotals.grandTotal, null);
  });

  it('Case H: mock mode keeps valid preview without quoteToken', () => {
    const state = resolveMobileCheckoutPreviewState({
      preview: {
        subtotal: 250000,
        shippingFee: 35000,
        grandTotal: 285000,
        warnings: [],
      },
      mockMode: true,
      voucherEval,
    });
    assert.equal(state.hasValidPreview, true);
    assert.equal(state.hasValidQuote, true);
    assert.equal(state.displayTotals.shippingFee, 35000);
    assert.equal(state.displayTotals.grandTotal, 285000);
  });
});
