import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  REASON_CODE_LABELS,
  buildRecommendationQueryParams,
  mergeHydratedRecommendations,
  resolveReasonLabel,
  resolveSinglePurchasableSku,
  sanitizeTelemetryEvent,
  createTelemetryDeduper,
} from '../apps/buyer/src/features/recommendations/utils/recommendationHelpers.js';
import {
  trackProductView,
  trackRecommendationImpression,
  trackRecommendationClick,
  resetTelemetryState,
} from '../apps/buyer/src/features/recommendations/utils/telemetryTracker.js';
import { lookupBusinessError } from '../shared/utils/error-registry.js';

const readRepoFile = (relPath) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

test('buildRecommendationQueryParams validates placement, seed_sku, cart_skus, limit and offset', () => {
  assert.equal(buildRecommendationQueryParams({ placement: 'INVALID' }), null);
  assert.equal(buildRecommendationQueryParams({ placement: 'PDP' }), null);

  const pdp = buildRecommendationQueryParams({ placement: 'pdp', seedSku: 'sku-1', limit: 99, offset: 500 });
  assert.deepEqual(pdp, {
    placement: 'PDP',
    seed_sku: 'sku-1',
    limit: 50,
    offset: 200,
  });

  const cart = buildRecommendationQueryParams({
    placement: 'CART',
    cartSkus: ['s1', 's1', 's2', '', '  ', ...Array.from({ length: 25 }, (_, i) => `k${i}`)],
    limit: 0,
  });
  assert.equal(cart.placement, 'CART');
  assert.equal(cart.cart_skus.split(',').length, 20);
  assert.equal(cart.limit, 12);
});

test('mergeHydratedRecommendations keeps authoritative catalog price/stock, dedups product_id, excludes seed/cart, and hides unavailable items', () => {
  const recItems = [
    { product_id: 'p-seed', sku_id: 's-seed', price_vnd: 1000, rating_avg: 5.0, rank: 1, reason_code: 'SIMILAR_RECENT_VIEW' },
    { product_id: 'p-1', sku_id: 's-1a', price_vnd: 999999, rating_avg: 4.9, rank: 2, reason_code: 'FREQUENTLY_BOUGHT_TOGETHER' },
    { product_id: 'p-1', sku_id: 's-1b', price_vnd: 888888, rating_avg: 4.9, rank: 3, reason_code: 'TRENDING_NOW' },
    { product_id: 'p-oos', sku_id: 's-oos', price_vnd: 200000, rating_avg: 4.7, rank: 4, reason_code: 'TRENDING_NOW' },
    { product_id: 'p-blocked', sku_id: 's-blk', price_vnd: 200000, rating_avg: 4.7, rank: 5, reason_code: 'TRENDING_NOW' },
    { product_id: 'p-2', sku_id: 's-2', price_vnd: 123, rating_avg: 4.7, rank: 6, reason_code: 'NEW_DISCOVERY' },
  ];

  const catalogProducts = [
    {
      id: 'p-1',
      product_id: 'p-1',
      title: 'Authoritative Title 1',
      price: 450000,
      originalPrice: 500000,
      rating: 4.2,
      status: 'ACTIVE',
      stock_display: { status: 'IN_STOCK', available_qty_snapshot: 12 },
      shop_id: 'shop-real',
      primary_category_id: 'cat-real',
    },
    {
      id: 'p-oos',
      product_id: 'p-oos',
      title: 'Out of Stock Product',
      price: 100000,
      status: 'ACTIVE',
      stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 },
    },
    {
      id: 'p-blocked',
      product_id: 'p-blocked',
      title: 'Blocked Product',
      price: 100000,
      status: 'BLOCKED',
      stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 },
    },
    {
      id: 'p-2',
      product_id: 'p-2',
      title: 'Authoritative Title 2',
      price: 300000,
      rating: 4.8,
      status: 'ACTIVE',
      stock_display: { status: 'IN_STOCK', available_qty_snapshot: 3 },
    },
  ];

  const result = mergeHydratedRecommendations({
    recItems,
    catalogProducts,
    excludeProductIds: ['p-seed'],
    limit: 10,
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].id, 'p-1');
  assert.equal(result[0].title, 'Authoritative Title 1');
  assert.equal(result[0].price, 450000);
  assert.equal(result[0].rating, 4.2);
  assert.equal(result[0]._recMeta.reasonLabel, REASON_CODE_LABELS.FREQUENTLY_BOUGHT_TOGETHER);
  assert.equal(result[0]._recMeta.rankPosition, 2);
  assert.equal(result[0]._recMeta.shopId, 'shop-real');

  assert.equal(result[1].id, 'p-2');
  assert.equal(result[1].price, 300000);
  assert.equal(result[1]._recMeta.reasonLabel, REASON_CODE_LABELS.NEW_DISCOVERY);
});

test('resolveReasonLabel maps exact BE reason_code literals and avoids empty junk', () => {
  assert.equal(resolveReasonLabel({ reason_code: 'TRENDING_NOW' }), 'Đang thịnh hành');
  assert.equal(resolveReasonLabel({ reason_code: 'BUDGET_MATCH' }), 'Phù hợp ngân sách của bạn');
  assert.equal(resolveReasonLabel({ reason_code: 'UNKNOWN_CODE', reason_label: 'Gợi ý mới' }), 'Gợi ý mới');
  assert.equal(resolveReasonLabel({}), '');
});

test('sanitizeTelemetryEvent enforces exact BE schema and rejects unsupported event types like SEARCH', () => {
  assert.equal(sanitizeTelemetryEvent({ event_type: 'SEARCH', sku_id: 's1' }), null);
  assert.equal(sanitizeTelemetryEvent({ event_type: 'CLICK', sku_id: '' }), null);

  const sanitized = sanitizeTelemetryEvent({
    event_id: 'evt-12345',
    event_type: 'click',
    sku_id: 'sku-99',
    product_id: 'prod-99',
    placement: 'PDP',
    rank_position: 3,
    dwell_time_sec: -5,
    extra_unknown_field: 'should-be-dropped',
  });

  assert.equal(sanitized.event_id, 'evt-12345');
  assert.equal(sanitized.event_type, 'CLICK');
  assert.equal(sanitized.sku_id, 'sku-99');
  assert.equal(sanitized.product_id, 'prod-99');
  assert.equal(sanitized.placement, 'PDP');
  assert.equal(sanitized.rank_position, 3);
  assert.equal('dwell_time_sec' in sanitized, false);
  assert.equal('extra_unknown_field' in sanitized, false);
  assert.ok(sanitized.occurred_at);
});

test('telemetry deduper prevents duplicate impressions and StrictMode double VIEW_PDP', () => {
  resetTelemetryState();
  const deduper = createTelemetryDeduper(2);
  assert.equal(deduper.checkAndMark('a'), true);
  assert.equal(deduper.checkAndMark('a'), false);
  assert.equal(deduper.checkAndMark('b'), true);
  assert.equal(deduper.checkAndMark('c'), true);
  assert.equal(deduper.has('a'), false);

  assert.equal(
    trackRecommendationImpression({ skuId: 's1', productId: 'p1', placement: 'HOME', requestId: 'req-1', rankPosition: 1 }),
    true
  );
  assert.equal(
    trackRecommendationImpression({ skuId: 's1', productId: 'p1', placement: 'HOME', requestId: 'req-1', rankPosition: 1 }),
    false
  );
  assert.equal(
    trackProductView({ skuId: 's1', productId: 'p1' }),
    true
  );
  assert.equal(
    trackProductView({ skuId: 's1', productId: 'p1' }),
    false
  );
  assert.equal(
    trackRecommendationClick({ skuId: 's1', productId: 'p1', placement: 'HOME', requestId: 'req-1', rankPosition: 1 }),
    true
  );
  // Rapid duplicate click within 1s window must be deduplicated
  assert.equal(
    trackRecommendationClick({ skuId: 's1', productId: 'p1', placement: 'HOME', requestId: 'req-1', rankPosition: 1 }),
    false
  );
  resetTelemetryState();
});

test('resolveSinglePurchasableSku only allows unambiguous single active in-stock SKU', () => {
  assert.equal(
    resolveSinglePurchasableSku({
      status: 'ACTIVE',
      skus: [{ sku_id: 'sku-only', status: 'ACTIVE', stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 } }],
    })?.sku_id,
    'sku-only'
  );
  // Multiple active SKUs must force user to choose variant on PDP
  assert.equal(
    resolveSinglePurchasableSku({
      status: 'ACTIVE',
      skus: [
        { sku_id: 'sku-1', status: 'ACTIVE', stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 } },
        { sku_id: 'sku-2', status: 'ACTIVE', stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 } },
      ],
    }),
    null
  );
  // Out-of-stock SKU is rejected
  assert.equal(
    resolveSinglePurchasableSku({
      status: 'ACTIVE',
      skus: [{ sku_id: 'sku-oos', status: 'ACTIVE', stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 } }],
    }),
    null
  );
});

test('Wiring & security guardrails: no forged headers, no stitch endpoint, no fake promote/metrics, no raw API paths in Admin UI', () => {
  const recApiSrc = readRepoFile('apps/buyer/src/features/recommendations/services/recommendation.api.js');
  const recApiCodeOnly = recApiSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(recApiCodeOnly, /X-User-ID/i);
  assert.doesNotMatch(recApiCodeOnly, /X-User-Roles/i);
  assert.doesNotMatch(recApiCodeOnly, /identity\/stitch/);

  const homeSrc = readRepoFile('apps/buyer/src/features/home/components/RecommendedProducts.jsx');
  assert.match(homeSrc, /useRecommendations/);
  assert.match(homeSrc, /shouldLoadCatalogFallback/);

  const pdpSrc = readRepoFile('apps/buyer/src/features/products/pages/ProductDetailPage.jsx');
  assert.match(pdpSrc, /RecommendationSection/);
  assert.match(pdpSrc, /trackProductView/);
  assert.match(pdpSrc, /placement="PDP"/);
  assert.match(pdpSrc, /resolveActiveSku/);

  const recSectionSrc = readRepoFile('apps/buyer/src/features/recommendations/components/RecommendationSection.jsx');
  assert.match(recSectionSrc, /closest\?\.\('button'\)/);

  const cartSrc = readRepoFile('apps/buyer/src/features/cart/pages/CartPage.jsx');
  assert.match(cartSrc, /RecommendationSection/);
  assert.match(cartSrc, /placement="CART"/);
  assert.match(cartSrc, /onQuickAddToCart=\{handleQuickAddRecommended\}/);

  const purchaseSrc = readRepoFile('apps/buyer/src/features/products/components/ProductPurchase.jsx');
  assert.match(purchaseSrc, /trackAddToCart/);

  const adminApiSrc = readRepoFile('apps/admin/src/services/admin-recommendations.api.js');
  const adminApiCodeOnly = adminApiSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(adminApiCodeOnly, /\/promote/);
  assert.doesNotMatch(adminApiCodeOnly, /\/rollback/);

  const adminPageSrc = readRepoFile('apps/admin/src/features/recommendations/pages/AdminRecommendationsPage.jsx');
  assert.doesNotMatch(adminPageSrc, /GET \/api\/v1\/admin\/recommendations/);
  assert.doesNotMatch(adminPageSrc, /POST \/api\/v1\/admin\/recommendations/);
  assert.match(adminPageSrc, /ConfirmDialog/);
  assert.match(adminPageSrc, /isSuperAdmin/);

  // Verify BE recommendation error codes are registered
  assert.ok(lookupBusinessError('RECOMMENDATION_INVALID_PLACEMENT'));
  assert.ok(lookupBusinessError('RECOMMENDATION_EXPERIMENT_CONFLICT'));
});
