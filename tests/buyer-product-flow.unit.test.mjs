import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { normalizeProduct } = await import('../shared/utils/adapters/product.adapter.js');
const { productApi } = await import('../apps/buyer/src/features/products/services/product.api.js');
const { cartApi } = await import('../apps/buyer/src/features/cart/services/cart.api.js');
const {
  buildDefaultSelectedAttributes,
  getProductStatusState,
  getSkuStatusState,
  isProductStatusUnknown,
  isProductUnavailable,
  isSkuStatusUnknown,
  isSkuUnavailable,
  normalizeSearchProductItem,
  resolveActiveSku,
  resolveProductAttributeDefinitions,
  resolveSkuAvailability,
  resolveSkuPricing,
} = await import('../apps/buyer/src/features/products/utils/productSelection.js');

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

test('1. normalizeProduct preserves missing status as empty string (not DRAFT) and avoids fake sku-0 id', () => {
  const normalized = normalizeProduct({
    product_id: '01912f31-1000-7000-8000-000000000001',
    title: 'Áo thun',
    price_summary: { base_price: 250000, sale_price: 199000, currency: 'VND' },
    primary_category_id: 'cat-1',
    shop_id: 'shop-1',
    skus: [{ seller_sku: 'AT-STD', price_override: 199000, attributes: {} }],
  });

  assert.equal(normalized.status, '');
  assert.equal(isProductUnavailable(normalized), false);
  assert.equal(normalized.skus[0].sku_id, '');
  assert.equal(normalized.skus[0].status, '');
  assert.equal(normalized.primary_category_id, 'cat-1');
  assert.equal(normalized.category_id, 'cat-1');
  assert.equal(normalized.shop_id, 'shop-1');
});

test('2. Search normalization preserves product_id, shop_id, category_id, stock_display, status, originalPrice, discount, soldCount', async () => {
  const originalGet = apiClient.get;
  let capturedParams = null;
  apiClient.get = async (url, config) => {
    if (url === '/products/search') {
      capturedParams = config?.params;
      return {
        data: [
          {
            product_id: '01912f31-1000-7000-8000-000000000099',
            title: 'Tai nghe Sony XM5',
            slug: 'tai-nghe-sony-xm5',
            brand: 'Sony',
            price: { amount: 6990000, base_price: 8990000, currency: 'VND' },
            cover_url: 'https://cdn.example.com/xm5.jpg',
            rating_avg: 4.8,
            rating_count: 120,
            sales_count: 450,
            category_ids: ['cat-audio'],
            shop: { shop_id: 'shop-sony', name: 'Sony Official', is_official: true },
            visibility_status: 'PUBLISHED',
            stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 },
            tags: ['Chính hãng'],
          },
        ],
        meta: { total: 1 },
      };
    }
    throw new Error(`Unexpected url: ${url}`);
  };

  try {
    const res = await productApi.searchProducts({ q: 'sony', sort: 'relevance', page: 1, size: 20 });
    assert.equal(capturedParams.sort, 'relevance');
    const item = res.data.items[0];
    assert.equal(item.id, '01912f31-1000-7000-8000-000000000099');
    assert.equal(item.product_id, '01912f31-1000-7000-8000-000000000099');
    assert.equal(item.shop_id, 'shop-sony');
    assert.equal(item.category_id, 'cat-audio');
    assert.equal(item.primary_category_id, 'cat-audio');
    assert.equal(item.brand, 'Sony');
    assert.equal(item.price, 6990000);
    assert.equal(item.originalPrice, 8990000);
    assert.equal(item.discount, 22);
    assert.equal(item.rating, 4.8);
    assert.equal(item.ratingCount, 120);
    assert.equal(item.soldCount, 450);
    assert.equal(item.isOfficial, true);
    assert.deepEqual(item.stock_display, { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 });
    assert.deepEqual(item.tags, ['Chính hãng']);
  } finally {
    apiClient.get = originalGet;
  }

  // Also check explicit in_stock: false fallback and raw object_key rejection
  const oosItem = normalizeSearchProductItem({
    product_id: 'p-oos',
    title: 'Hết hàng',
    cover_url: 'products/raw/key.jpg',
    in_stock: false,
    price: 100000,
  });
  assert.equal(oosItem.image, '');
  assert.deepEqual(oosItem.stock_display, { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 });
});

test('3. Default PDP variant selection prefers first ACTIVE in-stock SKU instead of INACTIVE/ARCHIVED first SKU', () => {
  const product = {
    id: 'prod-1',
    status: 'ACTIVE',
    attribute_definitions: [
      { key: 'color', label: 'Màu sắc', allowed_values: ['Đen', 'Trắng'] },
      { key: 'size', label: 'Kích thước', allowed_values: ['M', 'L'] },
    ],
    skus: [
      {
        sku_id: 'sku-inactive',
        seller_sku: 'AT-BLK-M',
        attributes: { color: 'Đen', size: 'M' },
        price: 199000,
        status: 'INACTIVE',
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 10 },
      },
      {
        sku_id: 'sku-archived',
        seller_sku: 'AT-BLK-L',
        attributes: { color: 'Đen', size: 'L' },
        price: 209000,
        status: 'ARCHIVED',
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 10 },
      },
      {
        sku_id: 'sku-active-oos',
        seller_sku: 'AT-WHT-M',
        attributes: { color: 'Trắng', size: 'M' },
        price: 219000,
        status: 'ACTIVE',
        stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 },
      },
      {
        sku_id: 'sku-active-ok',
        seller_sku: 'AT-WHT-L',
        attributes: { color: 'Trắng', size: 'L' },
        price: 229000,
        status: 'ACTIVE',
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 7 },
      },
    ],
  };

  const defs = resolveProductAttributeDefinitions(product);
  const selected = buildDefaultSelectedAttributes(product, defs);
  assert.deepEqual(selected, { 'Màu sắc': 'Trắng', 'Kích thước': 'L' });

  const activeSku = resolveActiveSku(product.skus, selected, defs);
  assert.equal(activeSku.sku_id, 'sku-active-ok');
  assert.equal(resolveSkuPricing(product, activeSku).currentPrice, 229000);

  const avail = resolveSkuAvailability(product, activeSku);
  assert.equal(avail.canPurchase, true);
  assert.equal(avail.targetSkuId, 'sku-active-ok');
  assert.equal(avail.maxQuantity, 7);
});

test('4. Selecting INACTIVE, ARCHIVED, OOS, or non-existent SKU combo blocks purchase and never uses fake SPU-DEFAULT', () => {
  const product = {
    id: 'prod-2',
    status: 'ACTIVE',
    price: 500000,
    attribute_definitions: [
      { key: 'color', label: 'Màu sắc', allowed_values: ['Đen', 'Đỏ'] },
      { key: 'size', label: 'Kích thước', allowed_values: ['S', 'M'] },
    ],
    skus: [
      {
        sku_id: 'sku-blk-s',
        seller_sku: 'BLK-S',
        attributes: { color: 'Đen', size: 'S' },
        price: 500000,
        status: 'INACTIVE',
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 },
      },
      {
        sku_id: 'sku-blk-m',
        seller_sku: 'BLK-M',
        attributes: { color: 'Đen', size: 'M' },
        price: 550000,
        status: 'ARCHIVED',
        stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 },
      },
      {
        sku_id: 'sku-red-s',
        seller_sku: 'RED-S',
        attributes: { color: 'Đỏ', size: 'S' },
        price: 600000,
        status: 'ACTIVE',
        stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 },
      },
    ],
  };

  const defs = resolveProductAttributeDefinitions(product);

  // INACTIVE SKU
  const inactiveSku = resolveActiveSku(product.skus, { 'Màu sắc': 'Đen', 'Kích thước': 'S' }, defs);
  assert.equal(isSkuUnavailable(inactiveSku), true);
  assert.equal(resolveSkuAvailability(product, inactiveSku).canPurchase, false);
  assert.equal(resolveSkuAvailability(product, inactiveSku).skuUnavailable, true);

  // ARCHIVED SKU
  const archivedSku = resolveActiveSku(product.skus, { 'Màu sắc': 'Đen', 'Kích thước': 'M' }, defs);
  assert.equal(isSkuUnavailable(archivedSku), true);
  assert.equal(resolveSkuAvailability(product, archivedSku).canPurchase, false);

  // OOS ACTIVE SKU
  const oosSku = resolveActiveSku(product.skus, { 'Màu sắc': 'Đỏ', 'Kích thước': 'S' }, defs);
  assert.equal(resolveSkuAvailability(product, oosSku).canPurchase, false);
  assert.equal(resolveSkuAvailability(product, oosSku).isOutOfStock, true);

  // Missing SKU combo (Đỏ + M does not exist)
  const missingSku = resolveActiveSku(product.skus, { 'Màu sắc': 'Đỏ', 'Kích thước': 'M' }, defs);
  assert.equal(missingSku, null);
  const missingAvail = resolveSkuAvailability(product, missingSku);
  assert.equal(missingAvail.canPurchase, false);
  assert.equal(missingAvail.hasMissingSku, true);
  assert.equal(missingAvail.targetSkuId, '');
  assert.notEqual(missingAvail.targetSkuId, 'SPU-DEFAULT');
  // Missing combo must NOT display product.price as if valid SKU price
  assert.equal(resolveSkuPricing(product, missingSku).currentPrice, 0);
});

test('5. Non-ACTIVE product status (BLOCKED, DRAFT, INACTIVE, ARCHIVED) blocks purchase even with ACTIVE SKU', () => {
  const activeSku = {
    sku_id: 'sku-ok',
    seller_sku: 'OK-1',
    price: 100000,
    status: 'ACTIVE',
    stock_display: { status: 'IN_STOCK', available_qty_snapshot: 10 },
  };
  for (const status of ['BLOCKED', 'DRAFT', 'INACTIVE', 'ARCHIVED', 'HIDDEN', 'DELETED']) {
    const product = { id: 'p-unavail', status, skus: [activeSku] };
    const avail = resolveSkuAvailability(product, activeSku);
    assert.equal(avail.productUnavailable, true);
    assert.equal(avail.canPurchase, false);
  }
});

test('6. Single-SKU product without valid sku_id never fabricates SPU-DEFAULT', () => {
  const product = {
    id: 'prod-no-id',
    status: 'ACTIVE',
    skus: [{ sku_id: '', seller_sku: 'NO-ID', price: 100000, status: 'ACTIVE' }],
  };
  const avail = resolveSkuAvailability(product, product.skus[0]);
  assert.equal(avail.canPurchase, false);
  assert.equal(avail.targetSkuId, '');
  assert.notEqual(avail.targetSkuId, 'SPU-DEFAULT');
});

test('7. getCategories shared in-flight request does not abort other callers when first caller aborts', async () => {
  const originalGet = apiClient.get;
  let resolveFetch;
  let getCalls = 0;
  apiClient.get = async (_url, config) => {
    getCalls += 1;
    // Shared request must NOT be tied to first caller's AbortSignal
    assert.equal(config?.signal, undefined);
    return new Promise((resolve) => {
      resolveFetch = () => resolve({ data: [{ category_id: 'cat-1', name: 'Điện thoại' }] });
    });
  };

  try {
    const ctrl1 = new AbortController();
    const ctrl2 = new AbortController();

    const p1 = productApi.getCategories({ signal: ctrl1.signal });
    const p2 = productApi.getCategories({ signal: ctrl2.signal });

    ctrl1.abort();
    await assert.rejects(() => p1, { name: 'AbortError' });

    resolveFetch();
    const res2 = await p2;
    assert.equal(getCalls, 1);
    assert.equal(res2.data[0].category_id, 'cat-1');
  } finally {
    apiClient.get = originalGet;
  }
});

test('8. Wiring checks: Favorites wired on Home/Shop, ProductCard gets product prop, no SPU-DEFAULT or fake id=1', () => {
  const homeSrc = readRepoFile('apps/buyer/src/features/home/components/RecommendedProducts.jsx');
  const shopSrc = readRepoFile('apps/buyer/src/features/shops/components/ShopProductList.jsx');
  const searchSrc = readRepoFile('apps/buyer/src/features/search/pages/SearchPage.jsx');
  const categorySrc = readRepoFile('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
  const cardSrc = readRepoFile('apps/buyer/src/features/products/components/ProductCard.jsx');
  const purchaseSrc = readRepoFile('apps/buyer/src/features/products/components/ProductPurchase.jsx');
  const favSrc = readRepoFile('apps/buyer/src/features/products/contexts/FavoritesProvider.jsx');

  assert.ok(homeSrc.includes('useFavorites'));
  assert.ok(homeSrc.includes('onToggleFavorite'));
  assert.ok(homeSrc.includes('getProductStatusState'));

  assert.ok(shopSrc.includes('useFavorites'));
  assert.ok(shopSrc.includes('onToggleFavorite'));

  assert.ok(searchSrc.includes('product={product}'));
  assert.ok(categorySrc.includes('product={product}'));
  assert.ok(categorySrc.includes('({totalProducts})'));

  assert.ok(!cardSrc.includes("|| id || 1"));
  assert.ok(cardSrc.includes('getProductStatusState'));
  assert.ok(cardSrc.includes('Chưa xác định'));
  assert.ok(cardSrc.includes('Ngừng bán'));

  assert.ok(!purchaseSrc.includes('SPU-DEFAULT'));
  assert.ok(purchaseSrc.includes('submittingRef'));
  assert.ok(purchaseSrc.includes('cartFeedbackError'));
  assert.ok(purchaseSrc.includes('productStatusUnknown'));
  assert.ok(purchaseSrc.includes('skuStatusUnknown'));

  assert.ok(favSrc.includes('extractProductCoverUrl'));
  assert.ok(!favSrc.includes('rating: 5.0'));
  assert.ok(favSrc.includes('p?.product_id || p?.id'));
});

test('9. resolveSkuPricing never leaks product.discount on missing SKU or non-discounted SKU', () => {
  const product = {
    id: 'prod-disc',
    status: 'ACTIVE',
    price: 29490000,
    originalPrice: 34990000,
    discount: 16,
    skus: [
      {
        sku_id: 'sku-full-price',
        attributes: { color: 'Đen' },
        price: 34990000,
        originalPrice: 34990000,
        status: 'ACTIVE',
      },
    ],
  };

  // Missing SKU combo must NOT leak product.discount
  const missingPricing = resolveSkuPricing(product, null);
  assert.equal(missingPricing.currentPrice, 0);
  assert.equal(missingPricing.currentOriginalPrice, null);
  assert.equal(missingPricing.discountPercent, null);

  // Full-price SKU must NOT leak product.discount
  const fullPricing = resolveSkuPricing(product, product.skus[0]);
  assert.equal(fullPricing.currentPrice, 34990000);
  assert.equal(fullPricing.discountPercent, null);
});

test('10. resolveActiveSku handles partial selection, attribute order independence, null/empty values, and no-attr-def stock preference', () => {
  const defs = [
    { name: 'Màu sắc', key: 'color', values: ['Đen', 'null'] },
    { name: 'Kích thước', key: 'size', values: ['M', 'L'] },
  ];
  const skus = [
    { sku_id: 'sku-null-color', attributes: { size: 'M', color: null }, status: 'ACTIVE' },
    { sku_id: 'sku-blk-m', attributes: { size: 'M', color: 'Đen' }, status: 'ACTIVE' },
    { sku_id: 'sku-blk-l', attributes: { color: 'Đen', size: 'L' }, status: 'ACTIVE' },
  ];

  // Partial selection must NOT match
  assert.equal(resolveActiveSku(skus, { 'Màu sắc': 'Đen' }, defs), null);
  // null attr value must NOT match string 'null'
  assert.equal(resolveActiveSku(skus, { 'Màu sắc': 'null', 'Kích thước': 'M' }, defs), null);
  // Whitespace-only selection must NOT match
  assert.equal(resolveActiveSku(skus, { 'Màu sắc': '   ', 'Kích thước': 'M' }, defs), null);
  // Reversed attribute order matches exact combo
  assert.equal(resolveActiveSku(skus, { 'Kích thước': 'M', 'Màu sắc': 'Đen' }, defs)?.sku_id, 'sku-blk-m');
  assert.equal(resolveActiveSku(skus, { 'Kích thước': 'L', 'Màu sắc': 'Đen' }, defs)?.sku_id, 'sku-blk-l');

  // When attributeDefinitions is empty, prefer ACTIVE in-stock SKU over UNKNOWN or OOS SKU
  const flatSkus = [
    { sku_id: 'sku-unknown', status: 'PENDING_REVIEW', stock_display: { status: 'IN_STOCK', available_qty_snapshot: 10 } },
    { sku_id: 'sku-oos', status: 'ACTIVE', stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 } },
    { sku_id: 'sku-ok', status: 'ACTIVE', stock_display: { status: 'IN_STOCK', available_qty_snapshot: 4 } },
  ];
  assert.equal(resolveActiveSku(flatSkus, {}, [], { status: 'ACTIVE', skus: flatSkus })?.sku_id, 'sku-ok');
});

test('11. Unknown non-empty product/SKU status is blocked and distinguished from discontinued and missing', () => {
  const activeSku = {
    sku_id: 'sku-ok',
    price: 100000,
    status: 'ACTIVE',
    stock_display: { status: 'IN_STOCK', available_qty_snapshot: 5 },
  };

  assert.equal(getProductStatusState({ status: 'ACTIVE' }), 'ACTIVE');
  assert.equal(getProductStatusState({ status: 'PUBLISHED' }), 'ACTIVE');
  assert.equal(getProductStatusState({ status: null }), 'MISSING');
  assert.equal(getProductStatusState({ status: undefined }), 'MISSING');
  assert.equal(getProductStatusState({ status: '   ' }), 'MISSING');
  assert.equal(getProductStatusState({ status: 'PENDING_REVIEW' }), 'UNKNOWN');
  assert.equal(isProductStatusUnknown({ status: 'PENDING_REVIEW' }), true);
  assert.equal(isProductUnavailable({ status: 'PENDING_REVIEW' }), false);

  const unknownProdAvail = resolveSkuAvailability({ id: 'p-unk', status: 'PENDING_REVIEW', skus: [activeSku] }, activeSku);
  assert.equal(unknownProdAvail.canPurchase, false);
  assert.equal(unknownProdAvail.productStatusUnknown, true);
  assert.equal(unknownProdAvail.productUnavailable, false);
  assert.match(unknownProdAvail.unavailableReason, /chưa xác định/i);

  const unknownSku = { ...activeSku, status: 'FROZEN' };
  assert.equal(getSkuStatusState(unknownSku), 'UNKNOWN');
  assert.equal(isSkuStatusUnknown(unknownSku), true);
  assert.equal(isSkuUnavailable(unknownSku), false);

  const unknownSkuAvail = resolveSkuAvailability({ id: 'p-ok', status: 'ACTIVE', skus: [unknownSku] }, unknownSku);
  assert.equal(unknownSkuAvail.canPurchase, false);
  assert.equal(unknownSkuAvail.skuStatusUnknown, true);
  assert.equal(unknownSkuAvail.skuUnavailable, false);
  assert.match(unknownSkuAvail.unavailableReason, /chưa xác định/i);
});

test('12. cartApi.addItem sends strict { product_id, sku_id, quantity } contract and rejects missing ids', async () => {
  await assert.rejects(
    () => cartApi.addItem({ product_id: 'prod-1', sku_id: '', quantity: 1 }),
    (err) => err?.code === 'CART_INVALID_INPUT' && err?.status === 400
  );
  await assert.rejects(
    () => cartApi.addItem({ product_id: '', sku_id: 'sku-1', quantity: 1 }),
    (err) => err?.code === 'CART_INVALID_INPUT' && err?.status === 400
  );

  // Verify live POST strips extra fields (price, shop_id, category_id, etc.)
  const originalPost = apiClient.post;
  const prevToken = localStorage.getItem('taca_access_token');
  let capturedBody = null;
  let capturedHeaders = null;

  localStorage.setItem('taca_access_token', 'test-token');
  apiClient.post = async (url, body, config) => {
    assert.equal(url, '/cart/items');
    capturedBody = body;
    capturedHeaders = config?.headers;
    return { data: { cart_id: 'c-1', item_id: 'i-1', quantity: 2, line_total: 200000 } };
  };

  try {
    await cartApi.addItem(
      {
        product_id: 'prod-uuid-1',
        sku_id: 'sku-uuid-1',
        quantity: 2,
        price: 100000,
        shop_id: 'shop-1',
        category_id: 'cat-1',
      },
      'idem-test-123'
    );
    assert.deepEqual(capturedBody, {
      product_id: 'prod-uuid-1',
      sku_id: 'sku-uuid-1',
      quantity: 2,
    });
    assert.equal(capturedHeaders?.['Idempotency-Key'], 'idem-test-123');
  } finally {
    apiClient.post = originalPost;
    if (prevToken === null) localStorage.removeItem('taca_access_token');
    else localStorage.setItem('taca_access_token', prevToken);
  }
});

test('13. P0 regression: resolveSkuAvailability preserves OUT_OF_STOCK/UNKNOWN/STALE when stockQuantitySnapshot is passed', () => {
  const baseProduct = { id: 'p-stock', status: 'ACTIVE' };

  // OUT_OF_STOCK with available_qty_snapshot = 0 must NEVER become UNKNOWN/purchasable
  const oosSku = {
    sku_id: 'sku-oos-0',
    price: 150000,
    status: 'ACTIVE',
    stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 },
  };
  const oosAvail = resolveSkuAvailability({ ...baseProduct, skus: [oosSku] }, oosSku, 0);
  assert.equal(oosAvail.stockInfo.status, 'OUT_OF_STOCK');
  assert.equal(oosAvail.stockInfo.qty, 0);
  assert.equal(oosAvail.isOutOfStock, true);
  assert.equal(oosAvail.canPurchase, false);

  // UNKNOWN and STALE with qty = 0 remain distinct from OUT_OF_STOCK
  const unknownSku = {
    sku_id: 'sku-unk-0',
    price: 150000,
    status: 'ACTIVE',
    stock_display: { status: 'UNKNOWN', available_qty_snapshot: 0 },
  };
  const unknownAvail = resolveSkuAvailability({ ...baseProduct, skus: [unknownSku] }, unknownSku, 0);
  assert.equal(unknownAvail.stockInfo.status, 'UNKNOWN');
  assert.equal(unknownAvail.isOutOfStock, false);

  const staleSku = {
    sku_id: 'sku-stale-0',
    price: 150000,
    status: 'ACTIVE',
    stock_display: { status: 'STALE', available_qty_snapshot: 0 },
  };
  const staleAvail = resolveSkuAvailability({ ...baseProduct, skus: [staleSku] }, staleSku, 0);
  assert.equal(staleAvail.stockInfo.status, 'STALE');
  assert.equal(staleAvail.isOutOfStock, false);

  // IN_STOCK with positive qty remains purchasable and clamped by maxQuantity
  const inStockSku = {
    sku_id: 'sku-in-4',
    price: 150000,
    status: 'ACTIVE',
    stock_display: { status: 'IN_STOCK', available_qty_snapshot: 4 },
  };
  const inStockAvail = resolveSkuAvailability({ ...baseProduct, skus: [inStockSku] }, inStockSku, 4);
  assert.equal(inStockAvail.stockInfo.status, 'IN_STOCK');
  assert.equal(inStockAvail.isOutOfStock, false);
  assert.equal(inStockAvail.canPurchase, true);
  assert.equal(inStockAvail.maxQuantity, 4);
});

test('14. P1/P2 regression: ProductPurchase uses resolveActiveSku safely, disables qty controls via !canPurchase, and keeps cartFeedbackError guard order', () => {
  const purchaseSrc = readRepoFile('apps/buyer/src/features/products/components/ProductPurchase.jsx');

  // Must not index product.skus[0] directly
  assert.ok(!purchaseSrc.includes('return product.skus[0]'));
  assert.ok(purchaseSrc.includes('resolveActiveSku(product?.skus'));

  // Quantity controls must be disabled by !canPurchase || submitting
  assert.ok(purchaseSrc.includes('disabled={!canPurchase || submitting || effectiveQuantity <= 1}'));
  assert.ok(purchaseSrc.includes('disabled={!canPurchase || submitting}'));
  assert.ok(purchaseSrc.includes('disabled={!canPurchase || submitting || effectiveQuantity >= maxQuantity}'));
  assert.ok(!purchaseSrc.includes('disabled={isOutOfStock || submitting'));

  // Single quantity clamp effect & no early return swallowing cartFeedbackError
  assert.ok(!purchaseSrc.includes('stockQuantityLimit'));
  assert.ok(!purchaseSrc.includes('if (isOutOfStock || submitting) return;'));
  assert.ok(purchaseSrc.includes('addToCart(snapshot.payloadProduct, snapshot.qty, snapshot.options)'));

  // Safe empty/missing skus handling in resolveActiveSku
  assert.equal(resolveActiveSku(undefined, {}, [], { status: 'ACTIVE' }), null);
  assert.equal(resolveActiveSku([], {}, [], { status: 'ACTIVE' }), null);
});
