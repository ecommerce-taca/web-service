import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchQueryParams,
  normalizeRemoteProductDetail,
  normalizeSearchItem,
  sanitizeCatalogQueryParams,
} from '../mobile/src/features/home/services/catalog-mapper.js';

describe('Mobile Catalog & Search API Contract Alignment', () => {
  it('sanitizeCatalogQueryParams strips non-whitelisted fields to avoid NestJS 400 forbidNonWhitelisted', () => {
    const sanitized = sanitizeCatalogQueryParams({
      page: 2,
      size: 20,
      category: 'cat-uuid-1',
      brand: 'Sony',
      rating: 4.5,
      isOfficial: true,
      sort: 'sales',
      minPrice: 500000,
      maxPrice: 3000000,
      productIds: ['p1', 'p2'],
    });

    assert.deepEqual(sanitized, {
      page: 2,
      size: 20,
      category_id: 'cat-uuid-1',
      min_price: 500000,
      max_price: 3000000,
      product_ids: 'p1,p2',
    });
    assert.equal('brand' in sanitized, false);
    assert.equal('rating' in sanitized, false);
    assert.equal('isOfficial' in sanitized, false);
    assert.equal('sort' in sanitized, false);
  });

  it('sanitizeCatalogQueryParams preserves only CATALOG_SORT_MAP values (newest, price_asc, price_desc)', () => {
    assert.equal(sanitizeCatalogQueryParams({ sort: 'newest' }).sort, 'newest');
    assert.equal(sanitizeCatalogQueryParams({ sort: 'price-asc' }).sort, 'price_asc');
    assert.equal(sanitizeCatalogQueryParams({ sort: 'price_desc' }).sort, 'price_desc');
    assert.equal(sanitizeCatalogQueryParams({ sort: 'relevance' }).sort, undefined);
  });

  it('buildSearchQueryParams maps Search Service query fields and sort correctly', () => {
    const query = buildSearchQueryParams({
      q: '  sony xm5  ',
      category: 'cat-audio',
      brand: 'Sony',
      minPrice: 1000000,
      maxPrice: 8000000,
      sort: 'rating_desc',
      page: 1,
      size: 12,
    });

    assert.deepEqual(query, {
      q: 'sony xm5',
      category_id: 'cat-audio',
      brand: 'Sony',
      min_price: 1000000,
      max_price: 8000000,
      sort: 'rating_desc',
      page: 1,
      size: 12,
    });
  });

  it('normalizeRemoteProductDetail handles NestJS object stock_display, price_override, and missing rating (=0)', () => {
    const detail = normalizeRemoteProductDetail({
      product_id: 'prd-01',
      title: 'Sony WH-1000XM5',
      price_summary: { base_price: 7990000, sale_price: 6490000, currency: 'VND' },
      cover_media: { url: 'https://cdn.taca.vn/xm5.jpg' },
      rating_summary: { avg: 0, count: 0 },
      shop_projection: { shop_id: 'shop-1', name: 'Taca Audio', is_official: true },
      skus: [
        {
          sku_id: 'sku-1',
          sku_code: 'XM5-BLK',
          attributes: { 'Màu sắc': 'Đen' },
          price_override: 6390000,
          stock_display: { available_qty_snapshot: 14, status: 'IN_STOCK' },
        },
      ],
    });

    assert.equal(detail.id, 'prd-01');
    assert.equal(detail.rating, 0);
    assert.equal(detail.stock, 14);
    assert.equal(detail.skus[0].stock, 14);
    assert.equal(detail.skus[0].price, 6390000);
    assert.equal(detail.image, 'https://cdn.taca.vn/xm5.jpg');
  });

  it('normalizeSearchItem resolves Search Service shape and hydrated MinIO image URL', () => {
    const hydrated = new Map([['prd-99', 'https://signed.minio.local/prd-99.jpg']]);
    const item = normalizeSearchItem(
      {
        product_id: 'prd-99',
        title: 'Anker Nano 65W',
        price: { amount: 890000 },
        cover_url: 'products/prd-99/cover.jpg',
        rating_avg: 4.8,
      },
      hydrated
    );

    assert.equal(item.id, 'prd-99');
    assert.equal(item.price, 890000);
    assert.equal(item.rating, 4.8);
    assert.equal(item.image, 'https://signed.minio.local/prd-99.jpg');
  });
});
