import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const {
  flattenCategoryMap,
  isDisplayableShopProduct,
  buildShopCategories,
  filterShopProductsByCategory,
} = await import('../apps/buyer/src/features/shops/utils/shopCategories.js');

const {
  MALL_STATUSES,
  MALL_TYPES,
  isVerifiedMallShop,
  normalizeMallShop,
  extractVerifiedMallShops,
} = await import('../apps/buyer/src/features/shops/utils/mallShops.js');

const { shopApi } = await import('../apps/buyer/src/features/shops/services/shop.api.js');

describe('Part 1 — Shop Real Category Filter', () => {
  const sampleTree = {
    data: [
      {
        category_id: 'cat-phone',
        name: 'Điện thoại & Tablet',
        slug: 'dien-thoai',
        children: [
          { category_id: 'cat-iphone', name: 'iPhone', slug: 'iphone', children: [] },
        ],
      },
      { category_id: 'cat-home', name: 'Gia dụng', slug: 'gia-dung', children: [] },
      { category_id: 'cat-acc', name: 'Phụ kiện', slug: 'phu-kien', children: [] },
      { category_id: 'cat-empty', name: 'Danh mục trống', slug: 'trong', children: [] },
    ],
  };

  it('1, 2, 3, 4: builds real categories from shop products, excludes 0-count categories, and filters accurately', () => {
    const categoryMap = flattenCategoryMap(sampleTree);
    const products = [
      { product_id: 'p1', title: 'Ổ cắm Tapo', primary_category_id: 'cat-acc' },
      { product_id: 'p2', title: 'Củ sạc UGREEN', primary_category_id: 'cat-acc' },
      { product_id: 'p3', title: 'Bàn ủi Philips', primary_category_id: 'cat-home' },
      { product_id: 'p4', title: 'iPhone 10', primary_category_id: 'cat-iphone' },
    ];

    const { validProducts, categories } = buildShopCategories(products, categoryMap);
    assert.equal(validProducts.length, 4);
    assert.deepEqual(
      categories.map((c) => ({ id: c.id, name: c.name, count: c.count })),
      [
        { id: 'cat-acc', name: 'Phụ kiện', count: 2 },
        { id: 'cat-home', name: 'Gia dụng', count: 1 },
        { id: 'cat-iphone', name: 'iPhone', count: 1 },
      ]
    );
    // 0-count category ('cat-empty') and 'cat-phone' must NOT appear
    assert.equal(categories.some((c) => c.id === 'cat-empty' || c.id === 'cat-phone'), false);

    // Selecting 'cat-acc' shows only 2 products
    const accOnly = filterShopProductsByCategory(validProducts, 'cat-acc');
    assert.deepEqual(accOnly.map((p) => p.product_id), ['p1', 'p2']);

    // Selecting 'ALL' shows all 4 valid products
    const all = filterShopProductsByCategory(validProducts, 'ALL');
    assert.equal(all.length, 4);
  });

  it('5, 6: handles missing/unmapped category without fake names and excludes hidden/deleted/discontinued products', () => {
    const categoryMap = flattenCategoryMap(sampleTree);
    const products = [
      { product_id: 'p-no-cat', title: 'No Category Product' },
      { product_id: 'p-unknown-cat', title: 'Unknown Category', primary_category_id: 'cat-999' },
      { product_id: 'p-deleted', title: 'Deleted', primary_category_id: 'cat-home', status: 'DELETED' },
      { product_id: 'p-discontinued', title: 'Stopped', primary_category_id: 'cat-home', stock_display: { status: 'DISCONTINUED' } },
      { product_id: 'p-ok', title: 'Valid', primary_category_id: 'cat-home', status: 'ACTIVE' },
    ];

    assert.equal(isDisplayableShopProduct(products[2]), false);
    assert.equal(isDisplayableShopProduct(products[3]), false);
    assert.equal(isDisplayableShopProduct(products[4]), true);

    const { validProducts, categories } = buildShopCategories(products, categoryMap);
    // p-no-cat, p-unknown-cat, p-ok are valid (3 total)
    assert.equal(validProducts.length, 3);
    // Only 'cat-home' has a real known category with valid product count 1
    assert.deepEqual(categories, [{ id: 'cat-home', name: 'Gia dụng', slug: 'gia-dung', count: 1 }]);
  });

  it('ShopProductFilter hides when no valid categories exist (no static fallback)', () => {
    const filterSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/shops/components/ShopProductFilter.jsx'),
      'utf8'
    );
    assert.doesNotMatch(filterSrc, /Apple Watch|Mac|iPad/);
    assert.match(filterSrc, /categories\.length === 0[\s\S]*return null/);
  });
});

describe('Part 2 & 3 — Homepage Real Mall Stores & Future Compatibility', () => {
  it('1, 2, 4, 5: accepts only explicitly approved Mall shops, never infers Mall from name/KYC, and never pads < 6 or fabricates metrics', () => {
    const rawShops = [
      {
        id: '01a1867d-a1a6-7089-bcab-92e2898d0680',
        name: 'Samsung Official Mall', // misleading name, regular KYC shop, NOT Mall
        slug: 'samsung-regular',
        is_verified: true,
        status: 'ACTIVE',
      },
      {
        id: '01a1867d-a1a6-7089-bcab-92e2898d0681',
        name: 'Pending Mall Shop',
        slug: 'pending-mall',
        mall_status: MALL_STATUSES.PENDING_REVIEW,
        mall_type: MALL_TYPES.BRAND_OFFICIAL,
        status: 'ACTIVE',
      },
      {
        id: '01a1867d-a1a6-7089-bcab-92e2898d0682',
        name: 'Suspended Mall Shop',
        slug: 'suspended-mall',
        mall_status: MALL_STATUSES.SUSPENDED,
        mall_type: MALL_TYPES.AUTHORIZED_STORE,
        status: 'ACTIVE',
      },
      {
        id: '01a1867d-a1a6-7089-bcab-92e2898d0683',
        name: 'Real Brand Mall',
        slug: 'real-brand-mall',
        mall_status: MALL_STATUSES.APPROVED,
        mall_type: MALL_TYPES.BRAND_OFFICIAL,
        status: 'ACTIVE',
        description: 'Official flagship',
        logo_url: 'https://cdn.example.com/logo.png',
      },
    ];

    assert.equal(isVerifiedMallShop(rawShops[0]), false);
    assert.equal(isVerifiedMallShop(rawShops[1]), false);
    assert.equal(isVerifiedMallShop(rawShops[2]), false);
    assert.equal(isVerifiedMallShop(rawShops[3]), true);

    // Only 1 real Mall shop -> must return 1 (not padded to 6) and null for missing rating/followers
    const mallList = extractVerifiedMallShops(rawShops, 6);
    assert.equal(mallList.length, 1);
    assert.equal(mallList[0].name, 'Real Brand Mall');
    assert.equal(mallList[0].url, '/shop/real-brand-mall');
    assert.equal(mallList[0].mallTypeLabel, 'Brand Official');
    assert.equal(mallList[0].rating, null);
    assert.equal(mallList[0].followerCount, null);
    assert.equal(normalizeMallShop(null), null);
  });

  it('3, 6: shopApi.getMallShops reports unavailable without fake data, and OfficialShops.jsx has zero static demo shops', async () => {
    const res = await shopApi.getMallShops();
    assert.equal(res.supported, false);
    assert.deepEqual(res.shops, []);

    const officialShopsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/buyer/src/features/home/components/OfficialShops.jsx'),
      'utf8'
    );
    assert.doesNotMatch(officialShopsSrc, /Apple Authorised Reseller|Lock&Lock|Nhã Nam|Coolmate|Samsung Official Mall/);
  });
});
