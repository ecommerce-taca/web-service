import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchQueryParams,
  normalizeCatalogCard,
  normalizeContainsFavorites,
  normalizePublicShop,
  normalizeRemoteProductDetail,
  normalizeSearchItem,
  normalizeSuggestResponse,
  sanitizeCatalogQueryParams,
} from '../mobile/src/features/home/services/catalog-mapper.js';

describe('Mobile API Contract Tests — Verified Against Real Backend DTOs', () => {
  it('QueryProductsDto (Product-Catalog-Service): strips non-whitelisted params to prevent HTTP 400', () => {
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
    assert.equal('sort' in sanitized, false);
  });

  it('QueryProductsDto: sends discounted_only only for discounted catalog requests', () => {
    assert.deepEqual(sanitizeCatalogQueryParams({ size: 24, page: 1, discountedOnly: true }), {
      page: 1,
      size: 24,
      discounted_only: true,
    });
    assert.equal('discounted_only' in sanitizeCatalogQueryParams({ discountedOnly: false }), false);
  });

  it('ProductCardDto (Product-Catalog-Service): parses object price { base_price, sale_price } without NaN', () => {
    const card = normalizeCatalogCard({
      product_id: '01912f31-prd-1',
      shop: { shop_id: 'shop-uuid-1', name: 'Taca Audio', slug: 'taca-audio', logo_url: null },
      primary_category_id: 'cat-1',
      title: 'Sony WH-1000XM5',
      slug: 'sony-wh-1000xm5',
      price: { base_price: 7990000, sale_price: 6490000, currency: 'VND' },
      cover_media: { media_id: 'm1', url: 'https://cdn.taca.vn/xm5.jpg', content_type: 'image/jpeg' },
      rating_summary: { avg: null, count: 0 },
      stock_display: { status: 'IN_STOCK', as_of: '2026-12-13T00:00:00Z' },
    });

    assert.equal(card.id, '01912f31-prd-1');
    assert.equal(card.price, 6490000);
    assert.equal(card.originalPrice, 7990000);
    assert.equal(card.discountPercent, 19);
    assert.equal(card.rating, 0);
    assert.equal(card.image, 'https://cdn.taca.vn/xm5.jpg');
    assert.equal(card.tag, '-19%');
  });

  it('ProductDetailDto (Product-Catalog-Service): parses attributes[] ({ key, label, values }) and SkuDetailDto[]', () => {
    const detail = normalizeRemoteProductDetail({
      product_id: '01912f31-prd-1',
      status: 'ACTIVE',
      title: 'Sony WH-1000XM5',
      slug: 'sony-wh-1000xm5',
      description: 'Tai nghe chống ồn ANC',
      brand: 'Sony',
      shop: { shop_id: 'shop-uuid-1', name: 'Taca Audio', slug: 'taca-audio', logo_url: null },
      primary_category_id: 'cat-1',
      price: { base_price: 7990000, sale_price: 6490000, currency: 'VND' },
      rating_summary: { avg: 4.8, count: 42 },
      attributes: [
        { key: 'color', label: 'Màu sắc', type: 'COLOR', values: ['Đen', 'Bạc'] },
        { key: 'edition', label: 'Phiên bản', type: 'STRING', values: ['Tiêu chuẩn'] },
      ],
      skus: [
        {
          sku_id: 'sku-uuid-1',
          seller_sku: 'XM5-BLK-STD',
          attributes: { color: 'Đen', edition: 'Tiêu chuẩn' },
          price: { base_price: 7990000, sale_price: 6490000, currency: 'VND' },
          stock_display: { status: 'IN_STOCK', available_qty_snapshot: 18, as_of: null },
        },
        {
          sku_id: 'sku-uuid-2',
          seller_sku: 'XM5-SLV-STD',
          attributes: { color: 'Bạc', edition: 'Tiêu chuẩn' },
          price: { base_price: 7990000, sale_price: 6590000, currency: 'VND' },
          stock_display: { status: 'OUT_OF_STOCK', available_qty_snapshot: 0, as_of: null },
        },
      ],
      media: [
        { media_id: 'm2', url: 'https://cdn.taca.vn/2.jpg', content_type: 'image/jpeg', is_cover: false, sort_order: 2 },
        { media_id: 'm1', url: 'https://cdn.taca.vn/1.jpg', content_type: 'image/jpeg', is_cover: true, sort_order: 1 },
      ],
    });

    assert.equal(detail.price, 6490000);
    assert.equal(detail.originalPrice, 7990000);
    assert.equal(detail.image, 'https://cdn.taca.vn/1.jpg');
    assert.equal(detail.attributeDefinitions.length, 2);
    assert.equal(detail.attributeDefinitions[0].key, 'color');
    assert.equal(detail.attributeDefinitions[0].name, 'Màu sắc');
    assert.equal(detail.attributeDefinitions[0].display_as, 'COLOR_SWATCH');
    assert.equal(detail.skus[0].stock, 18);
    assert.equal(detail.skus[0].attributes.color, 'Đen');
    assert.equal(detail.skus[1].stock, 0);
    assert.equal(detail.stock, 18);
  });

  it('SuggestController (search-service): parses Suggestion[] array with QUERY, BRAND, and PRODUCT types', () => {
    const parsed = normalizeSuggestResponse([
      { text: 'sony wh-1000xm5', type: 'QUERY' },
      { text: 'Sony', type: 'BRAND' },
      { text: 'Tai nghe Sony WH-1000XM5', type: 'PRODUCT', product_id: '01912f31-prd-1' },
    ]);

    assert.deepEqual(parsed.keywords, ['sony wh-1000xm5', 'Sony']);
    assert.equal(parsed.topProducts.length, 1);
    assert.equal(parsed.topProducts[0].id, '01912f31-prd-1');
    assert.equal(parsed.topProducts[0].title, 'Tai nghe Sony WH-1000XM5');
  });

  it('SearchProductsQueryDto & ProductCard (search-service): maps query & hydrated cover_url accurately', () => {
    const query = buildSearchQueryParams({
      q: '  sony  ',
      category: 'cat-audio',
      brand: 'Sony',
      minPrice: 1000000,
      maxPrice: 8000000,
      sort: 'rating_desc',
      page: 1,
      size: 12,
    });
    assert.equal(query.q, 'sony');
    assert.equal(query.sort, 'rating_desc');

    const hydrated = new Map([['prd-99', 'https://signed.minio.local/prd-99.jpg']]);
    const item = normalizeSearchItem(
      {
        product_id: 'prd-99',
        title: 'Anker Nano 65W',
        slug: 'anker-nano-65w',
        shop: { shop_id: 's1', name: 'Anker VN' },
        price: { amount: 890000, currency: 'VND' },
        cover_url: 'products/prd-99/cover.jpg',
        rating_avg: 4.8,
      },
      hydrated
    );
    assert.equal(item.price, 890000);
    assert.equal(item.image, 'https://signed.minio.local/prd-99.jpg');
    assert.equal(item.shopName, 'Anker VN');
  });

  it('GetPublicShopResponse & ContainsFavoritesResponse (user-auth-service): parses is_verified, follower_count, and Map<UUID, Boolean>', () => {
    const shop = normalizePublicShop(
      {
        id: 'shop-uuid-1',
        name: 'Taca Audio Official',
        slug: 'taca-audio',
        logo_url: 'https://cdn.taca.vn/logo.png',
        description: 'Official audio store',
        is_verified: true,
        status: 'ACTIVE',
        follower_count: 12450,
        is_following: true,
      },
      { isFollowing: false }
    );
    assert.equal(shop.is_official, true);
    assert.equal(shop.followers_count, 12450);
    assert.equal(shop.is_following, true);

    const notFollowing = normalizePublicShop({ id: 'shop-uuid-2', is_following: false }, { isFollowing: true });
    assert.equal(notFollowing.is_following, false);

    const favIds = normalizeContainsFavorites({
      'prd-1': true,
      'prd-2': false,
      'prd-3': true,
    });
    assert.deepEqual(favIds, ['prd-1', 'prd-3']);
  });
});
