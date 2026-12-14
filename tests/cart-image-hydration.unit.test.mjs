import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const {
  cartApi,
  extractProductImageUrl,
  getItemMetaCache,
  saveItemMeta,
  mapCartItemFromApi,
} = await import('../apps/buyer/src/features/cart/services/cart.api.js');

describe('Cart Item Image Normalization & Catalog Hydration after Logout/Login', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('extractProductImageUrl normalizes Product Catalog Service image structures and returns empty string when missing', () => {
    assert.equal(
      extractProductImageUrl({ cover_media: { url: 'https://cdn.example.com/cover.jpg' } }),
      'https://cdn.example.com/cover.jpg'
    );
    assert.equal(
      extractProductImageUrl({ coverImage: 'https://cdn.example.com/cover-img.jpg' }),
      'https://cdn.example.com/cover-img.jpg'
    );
    assert.equal(
      extractProductImageUrl({
        media: [
          { is_cover: false, url: 'https://cdn.example.com/m1.jpg' },
          { is_cover: true, url: 'https://cdn.example.com/m2.jpg' },
        ],
      }),
      'https://cdn.example.com/m2.jpg'
    );
    assert.equal(
      extractProductImageUrl({ image_url: 'https://cdn.example.com/image-url.jpg' }),
      'https://cdn.example.com/image-url.jpg'
    );
    assert.equal(
      extractProductImageUrl({ thumbnail_url: 'https://cdn.example.com/thumb.jpg' }),
      'https://cdn.example.com/thumb.jpg'
    );
    assert.equal(
      extractProductImageUrl({ images: ['https://cdn.example.com/first.jpg'] }),
      'https://cdn.example.com/first.jpg'
    );
    assert.equal(extractProductImageUrl({ title: 'No Image Product' }), '');
    assert.equal(extractProductImageUrl(null), '');
  });

  it('hydrates missing cart item images from GET /products after logout cleared taca_cart_item_meta and re-caches them', async () => {
    storage.setItem('taca_access_token', 'jwt-relogin-user');
    // Pre-logout item meta existed, then clearCart() wiped it on logout
    saveItemMeta('sku-1', { image: 'https://cdn.example.com/old.jpg' });
    await cartApi.clearCart();
    assert.deepEqual(getItemMetaCache(), {});

    const requestedUrls = [];
    apiClient.defaults.adapter = async (config) => {
      requestedUrls.push({ url: config.url, params: config.params });
      if (config.url === '/cart') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              cart_id: 'cart-relogin-1',
              items: [
                {
                  item_id: 'item-1',
                  product_id: 'prod-1',
                  sku_id: 'sku-1',
                  shop_id: 'shop-1',
                  title_snapshot: 'Bàn ủi hơi nước Philips DST5030',
                  sku_label_snapshot: 'Tiêu chuẩn',
                  unit_price_snapshot: 1590000,
                  quantity: 1,
                  line_total: 1590000,
                  available: true,
                  availability_status: 'AVAILABLE',
                },
                {
                  item_id: 'item-2',
                  product_id: 'prod-2',
                  sku_id: 'sku-2',
                  shop_id: 'shop-1',
                  title_snapshot: 'Sản phẩm không có ảnh',
                  sku_label_snapshot: 'Mặc định',
                  unit_price_snapshot: 100000,
                  quantity: 2,
                  line_total: 200000,
                  available: true,
                  availability_status: 'AVAILABLE',
                },
              ],
              updated_at: '2026-12-14T15:30:00Z',
            },
          },
        };
      }
      if (config.url === '/products') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: [
              {
                product_id: 'prod-1',
                title: 'Bàn ủi hơi nước Philips DST5030',
                cover_media: { url: 'https://minio.local/products/philips-dst5030.jpg' },
              },
              {
                product_id: 'prod-2',
                title: 'Sản phẩm không có ảnh',
                cover_media: null,
              },
            ],
          },
        };
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    const res = await cartApi.getCart();
    assert.equal(res.data.items.length, 2);
    assert.equal(res.data.items[0].image, 'https://minio.local/products/philips-dst5030.jpg');
    assert.equal(res.data.items[1].image, '');

    // Verify batch call used product_ids
    const catalogReq = requestedUrls.find((r) => r.url === '/products');
    assert.ok(catalogReq);
    assert.equal(catalogReq.params.product_ids, 'prod-1,prod-2');

    // Verify hydrated image was persisted in meta cache
    assert.equal(
      getItemMetaCache()['sku-1'].image,
      'https://minio.local/products/philips-dst5030.jpg'
    );
  });

  it('falls back gracefully to empty image (placeholder) if catalog hydration fails', async () => {
    storage.setItem('taca_access_token', 'jwt-fallback-user');

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/cart') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              cart_id: 'cart-fallback',
              items: [
                {
                  item_id: 'item-1',
                  product_id: 'prod-1',
                  sku_id: 'sku-1',
                  title_snapshot: 'Test Item',
                  unit_price_snapshot: 50000,
                  quantity: 1,
                  line_total: 50000,
                  available: true,
                },
              ],
            },
          },
        };
      }
      if (config.url === '/products') {
        throw new Error('Catalog service unavailable');
      }
      throw new Error(`Unexpected request: ${config.url}`);
    };

    const res = await cartApi.getCart();
    assert.equal(res.data.items.length, 1);
    assert.equal(res.data.items[0].image, '');
    assert.equal(res.data.items[0].name, 'Test Item');
  });

  it('mapCartItemFromApi prioritizes raw item image, then metaCache, then catalogMediaByProductId', () => {
    const mapped = mapCartItemFromApi(
      { item_id: 'i1', product_id: 'p1', sku_id: 's1', title_snapshot: 'A', quantity: 1 },
      {},
      { p1: 'https://cdn.example.com/from-catalog.jpg' }
    );
    assert.equal(mapped.image, 'https://cdn.example.com/from-catalog.jpg');
  });
});
