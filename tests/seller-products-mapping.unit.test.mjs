import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateInventoryByProduct,
  evaluateSellerProductUnpublishEligibility,
  partitionBulkUnpublishSelection,
  resolveSellerProductMediaUrl,
  resolveSellerProductPrice,
  resolveSellerProductSoldCount,
  resolveSellerProductStatus,
  resolveSellerProductStock,
} from '../apps/seller/src/features/products/utils/seller-product-mapper.js';

const SAMPLE_8_PRODUCTS = [
  {
    product_id: '01912f31-0001-7000-8000-000000000001',
    title: 'iPhone 10',
    slug: 'iphone-10',
    status: 'ACTIVE',
    primary_category_id: 'cat-1',
    price_summary: { base_price: 29490000, sale_price: 29490000, currency: 'VND' },
    sku_count: 3,
    cover_media: null,
    updated_at: '2026-12-01T10:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000002',
    title: 'Samsung Galaxy 14',
    slug: 'samsung-galaxy-14',
    status: 'ACTIVE',
    primary_category_id: 'cat-1',
    price_summary: { base_price: 2490000, sale_price: 2490000, currency: 'VND' },
    sku_count: 2,
    cover_media: { media_id: 'm-2', url: 'https://cdn.example.com/galaxy-14.webp' },
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000003',
    title: 'Samsung Z Flip 10',
    slug: 'samsung-z-flip-10',
    status: 'ACTIVE',
    primary_category_id: 'cat-1',
    price_summary: { base_price: 19990000, sale_price: 15990000, currency: 'VND' },
    sku_count: 4,
    cover_media: null,
    updated_at: '2026-12-01T08:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000004',
    title: 'iPhone 6',
    slug: 'iphone-6',
    status: 'DRAFT',
    primary_category_id: null,
    price_summary: { base_price: 29490000, sale_price: 29490000, currency: 'VND' },
    sku_count: 1,
    cover_media: null,
    updated_at: '2026-12-01T07:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000005',
    title: 'Xiaomi Pad 7',
    slug: 'xiaomi-pad-7',
    status: 'ACTIVE',
    primary_category_id: 'cat-2',
    price_summary: { base_price: 8990000, sale_price: null, currency: 'VND' },
    sku_count: 2,
    cover_media: null,
    updated_at: '2026-12-01T06:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000006',
    title: 'Sản phẩm nháp chưa có giá',
    slug: 'san-pham-nhap-chua-co-gia',
    status: 'DRAFT',
    primary_category_id: null,
    price_summary: null,
    sku_count: 0,
    cover_media: null,
    updated_at: '2026-12-01T05:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000007',
    title: 'Tai nghe tạm ẩn',
    slug: 'tai-nghe-tam-an',
    status: 'INACTIVE',
    primary_category_id: 'cat-3',
    price_summary: { base_price: 1200000, sale_price: 990000, currency: 'VND' },
    sku_count: 1,
    cover_media: null,
    updated_at: '2026-12-01T04:00:00Z',
  },
  {
    product_id: '01912f31-0001-7000-8000-000000000008',
    title: 'Loa lưu trữ',
    slug: 'loa-luu-tru',
    status: 'ARCHIVED',
    primary_category_id: 'cat-3',
    price_summary: { base_price: 3500000, sale_price: 3500000, currency: 'VND' },
    sku_count: 2,
    cover_media: null,
    updated_at: '2026-12-01T03:00:00Z',
  },
];

test('maps price_summary sale_price and base_price fallback accurately for 8 products', () => {
  assert.equal(resolveSellerProductPrice(SAMPLE_8_PRODUCTS[0]).display, '29.490.000 ₫');
  assert.equal(resolveSellerProductPrice(SAMPLE_8_PRODUCTS[1]).display, '2.490.000 ₫');

  const zFlip = resolveSellerProductPrice(SAMPLE_8_PRODUCTS[2]);
  assert.equal(zFlip.display, '15.990.000 ₫');
  assert.equal(zFlip.hasDiscount, true);
  assert.equal(zFlip.basePrice, 19990000);

  assert.equal(resolveSellerProductPrice(SAMPLE_8_PRODUCTS[3]).display, '29.490.000 ₫');
  // Fallback to base_price when sale_price is null
  assert.equal(resolveSellerProductPrice(SAMPLE_8_PRODUCTS[4]).display, '8.990.000 ₫');
  // Never displays 0 ₫ when price_summary is null
  assert.equal(resolveSellerProductPrice(SAMPLE_8_PRODUCTS[5]).display, '—');
});

test('maps all Backend ProductStatus values accurately without defaulting to ACTIVE', () => {
  assert.deepEqual(resolveSellerProductStatus('ACTIVE', false), {
    label: 'Đang bán',
    type: 'active',
    normalized: 'ACTIVE',
  });
  assert.deepEqual(resolveSellerProductStatus('DRAFT', false), {
    label: 'Bản nháp',
    type: 'pending',
    normalized: 'DRAFT',
  });
  assert.deepEqual(resolveSellerProductStatus('INACTIVE', false), {
    label: 'Tạm ẩn',
    type: 'hidden',
    normalized: 'INACTIVE',
  });
  assert.deepEqual(resolveSellerProductStatus('INACTIVE', true), {
    label: 'Hết hàng',
    type: 'out_of_stock',
    normalized: 'INACTIVE',
  });
  assert.deepEqual(resolveSellerProductStatus('BLOCKED', false), {
    label: 'Bị khóa',
    type: 'danger',
    normalized: 'BLOCKED',
  });
  assert.deepEqual(resolveSellerProductStatus('ARCHIVED', false), {
    label: 'Đã lưu trữ',
    type: 'archived',
    normalized: 'ARCHIVED',
  });
});

test('resolves stock from Inventory Service by product_id and returns null when unavailable', () => {
  const inventoryMap = aggregateInventoryByProduct([
    { sku_id: 's1', product_id: SAMPLE_8_PRODUCTS[0].product_id, available_qty: 12 },
    { sku_id: 's2', product_id: SAMPLE_8_PRODUCTS[0].product_id, available_qty: 8 },
    { sku_id: 's3', product_id: SAMPLE_8_PRODUCTS[6].product_id, available_qty: 0 },
  ]);

  assert.equal(resolveSellerProductStock(SAMPLE_8_PRODUCTS[0], inventoryMap), 20);
  assert.equal(resolveSellerProductStock(SAMPLE_8_PRODUCTS[6], inventoryMap), 0);
  // Missing inventory record must return null, NOT 0
  assert.equal(resolveSellerProductStock(SAMPLE_8_PRODUCTS[1], inventoryMap), null);
});

test('returns null for missing sold_count and resolves cover_media URL or null', () => {
  assert.equal(resolveSellerProductSoldCount(SAMPLE_8_PRODUCTS[0]), null);
  assert.equal(resolveSellerProductSoldCount({ sold_count: 0 }), 0);

  assert.equal(resolveSellerProductMediaUrl(SAMPLE_8_PRODUCTS[0]), null);
  assert.equal(
    resolveSellerProductMediaUrl(SAMPLE_8_PRODUCTS[1]),
    'https://cdn.example.com/galaxy-14.webp'
  );
});

test('evaluateSellerProductUnpublishEligibility only allows ACTIVE products', () => {
  assert.deepEqual(evaluateSellerProductUnpublishEligibility({ status: 'ACTIVE' }), {
    eligible: true,
    code: null,
    reason: null,
  });
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'INACTIVE' }).eligible, false);
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'INACTIVE' }).code, 'ALREADY_INACTIVE');
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'DRAFT' }).eligible, false);
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'DRAFT' }).code, 'PRODUCT_DRAFT');
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'BLOCKED' }).eligible, false);
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'BLOCKED' }).code, 'PRODUCT_BLOCKED');
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'ARCHIVED' }).eligible, false);
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'ARCHIVED' }).code, 'PRODUCT_ARCHIVED');
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'UNKNOWN' }).eligible, false);
  assert.equal(evaluateSellerProductUnpublishEligibility({ status: 'UNKNOWN' }).code, 'PRODUCT_STATE_INVALID');
});

test('partitionBulkUnpublishSelection separates ACTIVE items, skips ineligible, and deduplicates by product_id', () => {
  const selection = [...SAMPLE_8_PRODUCTS, SAMPLE_8_PRODUCTS[0], SAMPLE_8_PRODUCTS[6]];
  const { eligibleItems, ineligibleItems } = partitionBulkUnpublishSelection(selection);

  // SAMPLE_8_PRODUCTS has 4 ACTIVE products (indices 0, 1, 2, 4) and 4 ineligible (3, 5, 6, 7)
  assert.equal(eligibleItems.length, 4);
  assert.equal(ineligibleItems.length, 4);
  assert.deepEqual(
    eligibleItems.map((p) => p.product_id),
    [
      SAMPLE_8_PRODUCTS[0].product_id,
      SAMPLE_8_PRODUCTS[1].product_id,
      SAMPLE_8_PRODUCTS[2].product_id,
      SAMPLE_8_PRODUCTS[4].product_id,
    ]
  );
  assert.deepEqual(
    ineligibleItems.map((item) => item.code),
    ['PRODUCT_DRAFT', 'PRODUCT_DRAFT', 'ALREADY_INACTIVE', 'PRODUCT_ARCHIVED']
  );

  // When all selected items are ineligible, eligibleItems is empty
  const noneEligible = partitionBulkUnpublishSelection([
    SAMPLE_8_PRODUCTS[3],
    SAMPLE_8_PRODUCTS[6],
    SAMPLE_8_PRODUCTS[7],
  ]);
  assert.equal(noneEligible.eligibleItems.length, 0);
  assert.equal(noneEligible.ineligibleItems.length, 3);
});
