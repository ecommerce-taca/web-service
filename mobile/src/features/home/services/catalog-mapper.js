/**
 * Pure query-param sanitizers & response mappers for Mobile Catalog/Search APIs.
 * Separated from apiClient so Node unit tests can verify BE DTO alignment
 * (NestJS ValidationPipe forbidNonWhitelisted) without RN runtime dependencies.
 */
import { normalizeProduct } from '../../../../../shared/utils/adapters/product.adapter.js';

export const CATALOG_SORT_MAP = Object.freeze({
  newest: 'newest',
  price_asc: 'price_asc',
  'price-asc': 'price_asc',
  price_desc: 'price_desc',
  'price-desc': 'price_desc',
});

export const SEARCH_SORT_MAP = Object.freeze({
  relevance: 'relevance',
  newest: 'newest',
  price_asc: 'price_asc',
  'price-asc': 'price_asc',
  price_desc: 'price_desc',
  'price-desc': 'price_desc',
  rating_desc: 'rating_desc',
});

/**
 * Whitelist đúng 8 field của QueryProductsDto (GET /products & GET /shops/:id/products)
 * để tránh HTTP 400 forbidNonWhitelisted trên Product Catalog Service.
 */
export const sanitizeCatalogQueryParams = (params = {}) => {
  const query = {};
  if (params.page !== undefined && params.page !== null) {
    query.page = Math.max(1, Math.trunc(Number(params.page) || 1));
  }
  if (params.size !== undefined && params.size !== null) {
    query.size = Math.max(1, Math.min(100, Math.trunc(Number(params.size) || 20)));
  }
  const categoryId =
    params.category_id ||
    params.categoryId ||
    (params.category && params.category !== 'all' ? params.category : undefined);
  if (categoryId) query.category_id = String(categoryId);

  if (params.shop_id) query.shop_id = String(params.shop_id);

  const minPrice = params.min_price !== undefined ? params.min_price : params.minPrice;
  if (minPrice !== undefined && minPrice !== null && minPrice !== '') {
    query.min_price = Math.max(0, Math.trunc(Number(minPrice) || 0));
  }
  const maxPrice = params.max_price !== undefined ? params.max_price : params.maxPrice;
  if (maxPrice !== undefined && maxPrice !== null && maxPrice !== '') {
    query.max_price = Math.max(0, Math.trunc(Number(maxPrice) || 0));
  }
  if (params.sort && CATALOG_SORT_MAP[params.sort]) {
    query.sort = CATALOG_SORT_MAP[params.sort];
  }
  const rawProductIds = params.product_ids || params.productIds;
  if (Array.isArray(rawProductIds) && rawProductIds.length > 0) {
    query.product_ids = rawProductIds.slice(0, 100).join(',');
  } else if (typeof rawProductIds === 'string' && rawProductIds.trim()) {
    query.product_ids = rawProductIds.trim();
  }
  return query;
};

/**
 * Chuẩn hóa query cho GET /products/search khớp Search Service BE
 */
export const buildSearchQueryParams = (params = {}) => {
  const q = String(params.q || '').trim();
  const brand = Array.isArray(params.brand) ? params.brand[0] : params.brand;
  const query = {};
  if (q) query.q = q;

  const categoryId =
    params.category_id ||
    (params.category && params.category !== 'all' ? params.category : undefined);
  if (categoryId) query.category_id = String(categoryId);

  if (brand && String(brand).trim()) query.brand = String(brand).trim();

  const minPrice = params.min_price !== undefined ? params.min_price : params.minPrice;
  if (minPrice !== undefined && minPrice !== null && minPrice !== '') {
    query.min_price = Math.max(0, Math.trunc(Number(minPrice) || 0));
  }
  const maxPrice = params.max_price !== undefined ? params.max_price : params.maxPrice;
  if (maxPrice !== undefined && maxPrice !== null && maxPrice !== '') {
    query.max_price = Math.max(0, Math.trunc(Number(maxPrice) || 0));
  }

  query.sort = SEARCH_SORT_MAP[params.sort] || (q ? 'relevance' : 'newest');
  if (params.page !== undefined) {
    query.page = Math.max(1, Math.trunc(Number(params.page) || 1));
  }
  if (params.size !== undefined) {
    query.size = Math.max(1, Math.min(100, Math.trunc(Number(params.size) || 20)));
  }
  return query;
};

/**
 * Chuẩn hóa chi tiết sản phẩm từ Backend bằng shared normalizeProduct
 * (hỗ trợ cả stock_display dạng object { available_qty_snapshot }, price_override, media[])
 */
export const normalizeRemoteProductDetail = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const normalized = normalizeProduct(raw);
  if (!normalized) return null;

  const images = (normalized.images || []).filter(
    (uri) => uri && uri !== 'https://placehold.co/400'
  );
  const image =
    normalized.image && normalized.image !== 'https://placehold.co/400'
      ? normalized.image
      : images[0] || '';

  const shopRaw = raw.shop_projection || raw.shop || {};
  const shopName = shopRaw.name || raw.shop_name || 'Gian hàng Taca';
  const shop = {
    id: String(shopRaw.shop_id || shopRaw.id || raw.shop_id || ''),
    name: shopName,
    initials: shopName.trim().slice(0, 2).toUpperCase() || 'TC',
    rating: Number(shopRaw.rating ?? 0),
    followers_count: Number(shopRaw.follower_count ?? shopRaw.followers_count ?? 0),
    response_rate: shopRaw.response_rate || '',
    response_time: shopRaw.response_time || '',
    is_official: Boolean(shopRaw.is_official ?? raw.is_official),
  };

  const skus = (normalized.skus || []).map((sku) => ({
    id: sku.id,
    sku_code: sku.sku_code || '',
    attributes: sku.attributes || {},
    price: Number(sku.price || normalized.price || 0),
    original_price: Number(sku.originalPrice || normalized.originalPrice || 0),
    stock: Number(sku.stock ?? 0),
  }));

  const totalSkuStock =
    skus.length > 0
      ? skus.reduce((sum, s) => sum + Math.max(0, Number(s.stock || 0)), 0)
      : Number(raw.stock_display?.available_qty_snapshot ?? raw.stock_display ?? raw.stock ?? 0);

  const price = Number(normalized.price || 0);
  const originalPrice = Number(normalized.originalPrice || price);

  return {
    id: normalized.id,
    name: normalized.name,
    slug: normalized.slug,
    brand: normalized.brand,
    price,
    originalPrice,
    discountPercent:
      originalPrice > price && originalPrice > 0
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : 0,
    rating: Number(normalized.rating || 0),
    reviewCount: Number(normalized.reviewCount || 0),
    soldCount: Number(normalized.soldCount || 0),
    stock: Number.isNaN(totalSkuStock) ? 0 : totalSkuStock,
    isOfficial: Boolean(raw.is_official ?? shop.is_official),
    shopId: shop.id,
    shopName: shop.name,
    image,
    images,
    description: normalized.description || '',
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
    attributeDefinitions: normalized.attribute_definitions || [],
    skus,
    shop: shop.id ? shop : null,
  };
};

/**
 * Chuẩn hóa item trả về từ Search Service (GET /products/search)
 */
export const normalizeSearchItem = (raw, hydratedUrlById = new Map()) => {
  const id = String(raw?.product_id || raw?.productId || raw?.id || '');
  const resolvedUrl = hydratedUrlById.get(id);
  const rawCover = raw?.cover_url || raw?.cover_media?.url || raw?.image || '';
  const fallbackUrl = /^(https?:)?\/\//.test(rawCover) ? rawCover : '';
  const price = Number(raw?.price?.amount ?? raw?.price ?? 0);
  const originalPrice = Number(raw?.original_price ?? raw?.originalPrice ?? price);

  return {
    id,
    name: raw?.title || raw?.name || 'Sản phẩm',
    slug: raw?.slug || '',
    brand: raw?.brand || '',
    price,
    originalPrice,
    discountPercent:
      originalPrice > price && originalPrice > 0
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : 0,
    rating: Number(raw?.rating_avg ?? raw?.rating ?? 0),
    soldCount: Number(raw?.sold_count ?? raw?.salesCount ?? 0),
    image: resolvedUrl || fallbackUrl,
    shopName: raw?.shop?.name || '',
    tag:
      originalPrice > price && originalPrice > 0
        ? `-${Math.round(((originalPrice - price) / originalPrice) * 100)}%`
        : null,
  };
};
