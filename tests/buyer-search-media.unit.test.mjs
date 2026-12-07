import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { productApi } = await import('../apps/buyer/src/features/products/services/product.api.js');

describe('Buyer Search Media URL Resolution', () => {
  let originalGet;

  beforeEach(() => {
    originalGet = apiClient.get;
  });

  afterEach(() => {
    apiClient.get = originalGet;
  });

  it('batch-hydrates presigned cover_media URLs for search results with object keys', async () => {
    const calls = [];
    apiClient.get = async (url, config) => {
      calls.push({ url, params: config?.params });
      if (url === '/products/search') {
        return {
          data: [
            {
              product_id: 'prod-1',
              title: 'iPhone 6',
              slug: 'spu-iphone-6',
              price: { amount: 29490000, currency: 'VND' },
              cover_url: 'products/shop-1/product-prod-1/media-1.jpg',
              rating_avg: 0,
              shop: { shop_id: 'shop-1', name: 'Shop 1' },
            },
            {
              product_id: 'prod-2',
              title: 'Samsung Galaxy 14',
              slug: 'samsung-galaxy-14',
              price: { amount: 2490000, currency: 'VND' },
              cover_url: 'products/shop-1/product-prod-2/media-2.jpg',
              rating_avg: 0,
              shop: { shop_id: 'shop-1', name: 'Shop 1' },
            },
          ],
          meta: { total: 2 },
        };
      }
      if (url === '/products') {
        return {
          data: [
            {
              product_id: 'prod-1',
              cover_media: { url: 'http://localhost:9000/bucket/media-1.jpg?X-Amz-Signature=abc' },
            },
            {
              product_id: 'prod-2',
              cover_media: { url: 'http://localhost:9000/bucket/media-2.jpg?X-Amz-Signature=def' },
            },
          ],
        };
      }
      throw new Error(`Unexpected url: ${url}`);
    };

    const res = await productApi.searchProducts({ sort: 'newest' });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, '/products');
    assert.equal(calls[1].params.product_ids, 'prod-1,prod-2');
    assert.equal(
      res.data.items[0].image,
      'http://localhost:9000/bucket/media-1.jpg?X-Amz-Signature=abc',
    );
    assert.equal(
      res.data.items[1].image,
      'http://localhost:9000/bucket/media-2.jpg?X-Amz-Signature=def',
    );
  });

  it('returns empty image when product has no cover media or catalog hydration fails', async () => {
    apiClient.get = async (url) => {
      if (url === '/products/search') {
        return {
          data: [
            {
              product_id: 'prod-no-cover',
              title: 'No Cover',
              slug: 'no-cover',
              price: { amount: 100000, currency: 'VND' },
              cover_url: undefined,
            },
            {
              product_id: 'prod-with-key',
              title: 'With Key',
              slug: 'with-key',
              price: { amount: 200000, currency: 'VND' },
              cover_url: 'products/shop-1/product-prod-with-key/media.jpg',
            },
          ],
          meta: { total: 2 },
        };
      }
      if (url === '/products') {
        throw new Error('Catalog temporarily unavailable');
      }
      throw new Error(`Unexpected url: ${url}`);
    };

    const res = await productApi.searchProducts({ sort: 'newest' });
    assert.equal(res.data.items.length, 2);
    assert.equal(res.data.items[0].image, '');
    assert.equal(res.data.items[1].image, '');
  });

  it('preserves full http(s) cover_url without calling catalog hydration', async () => {
    const calls = [];
    apiClient.get = async (url) => {
      calls.push(url);
      return {
        data: [
          {
            product_id: 'prod-http',
            title: 'External Image',
            slug: 'external-image',
            price: { amount: 500000, currency: 'VND' },
            cover_url: 'https://cdn.example.com/img.png',
          },
        ],
        meta: { total: 1 },
      };
    };

    const res = await productApi.searchProducts({ sort: 'newest' });
    assert.deepEqual(calls, ['/products/search']);
    assert.equal(res.data.items[0].image, 'https://cdn.example.com/img.png');
  });
});
