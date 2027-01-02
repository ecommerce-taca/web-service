/**
 * Pure query-param sanitizers & response mappers verified directly against
 * live Backend DTOs via GitHub MCP:
 * - Product-Catalog-Service: QueryProductsDto, ProductCardDto, ProductDetailDto
 * - search-service: SuggestQueryDto, Suggestion[], SearchProductsQueryDto, ProductCard
 * - user-auth-service: GetPublicShopResponse, GetFollowerCountResponse, ContainsFavoritesResponse
 */

import { sanitizeMediaUrl } from '../../../../../shared/utils/adapters/product.adapter';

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
 * Whitelist đúng các field của QueryProductsDto (Product-Catalog-Service)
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
  if (params.discountedOnly === true) {
    query.discounted_only = true;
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
 * Chuẩn hóa query cho GET /products/search (SearchProductsQueryDto)
 */
export const buildSearchQueryParams = (params = {}) => {
  const MAX_SEARCH_PRICE = 1_000_000_000_000;
  const q = String(params.q || '').trim().slice(0, 200);
  const brand = Array.isArray(params.brand) ? params.brand[0] : params.brand;
  const query = {};
  if (q) query.q = q;

  const categoryId =
    params.category_id ||
    (params.category && params.category !== 'all' ? params.category : undefined);
  if (categoryId) query.category_id = String(categoryId);

  const shopId = params.shop_id || params.shopId;
  if (shopId && String(shopId).trim()) query.shop_id = String(shopId).trim();

  if (brand && String(brand).trim()) query.brand = String(brand).trim().slice(0, 120);

  if (params.attributes && typeof params.attributes === 'object') {
    for (const [attrKey, attrVal] of Object.entries(params.attributes)) {
      const cleanKey = String(attrKey || '').trim();
      const cleanVal = String(attrVal || '').trim();
      if (cleanKey && cleanVal) {
        query[`attribute[${cleanKey}]`] = cleanVal;
      }
    }
  }

  const parseBoundedPrice = (val) => {
    if (val === undefined || val === null || val === '') return undefined;
    const n = Number(val);
    if (!Number.isFinite(n)) return undefined;
    return Math.max(0, Math.min(MAX_SEARCH_PRICE, Math.trunc(n)));
  };
  let safeMinPrice = parseBoundedPrice(
    params.min_price !== undefined ? params.min_price : params.minPrice
  );
  let safeMaxPrice = parseBoundedPrice(
    params.max_price !== undefined ? params.max_price : params.maxPrice
  );
  if (safeMinPrice !== undefined && safeMaxPrice !== undefined && safeMinPrice > safeMaxPrice) {
    [safeMinPrice, safeMaxPrice] = [safeMaxPrice, safeMinPrice];
  }
  if (safeMinPrice !== undefined) query.min_price = safeMinPrice;
  if (safeMaxPrice !== undefined) query.max_price = safeMaxPrice;

  query.sort = SEARCH_SORT_MAP[params.sort] || (q ? 'relevance' : 'newest');
  const safeSize =
    params.size !== undefined
      ? Math.max(1, Math.min(100, Math.trunc(Number(params.size) || 20)))
      : 20;
  if (params.size !== undefined) {
    query.size = safeSize;
  }
  if (params.page !== undefined) {
    const maxAllowedPage = Math.max(1, Math.floor(10000 / safeSize));
    query.page = Math.max(1, Math.min(maxAllowedPage, Math.trunc(Number(params.page) || 1)));
    if (query.page > 1 && params.include_facets === undefined) {
      query.include_facets = false;
    }
  }
  return query;
};

/**
 * Trích xuất cặp giá (price, originalPrice) an toàn cho mọi DTO:
 * - ProductPriceDto: { base_price, sale_price, currency }
 * - price_summary:   { base_price, sale_price, currency }
 * - Search price:    { amount, currency }
 * - Numeric price:   6490000
 */
const extractPricePair = (raw = {}) => {
  const priceObj =
    raw?.price && typeof raw.price === 'object' ? raw.price : null;
  const summaryObj =
    raw?.price_summary && typeof raw.price_summary === 'object'
      ? raw.price_summary
      : null;

  const saleCandidate =
    priceObj?.sale_price ??
    priceObj?.amount ??
    summaryObj?.sale_price ??
    raw?.sale_price ??
    raw?.price_min ??
    (typeof raw?.price === 'number' || typeof raw?.price === 'string'
      ? raw.price
      : undefined) ??
    raw?.price_override;

  const baseCandidate =
    priceObj?.base_price ??
    summaryObj?.base_price ??
    raw?.original_price ??
    raw?.originalPrice ??
    raw?.price_max ??
    saleCandidate;

  const sale = Number(saleCandidate);
  const base = Number(baseCandidate);
  const safeSale = Number.isFinite(sale) && sale > 0 ? sale : 0;
  const safeBase = Number.isFinite(base) && base > 0 ? base : safeSale;

  return {
    price: safeSale > 0 ? safeSale : safeBase,
    originalPrice: safeBase >= safeSale ? safeBase : safeSale,
  };
};

/**
 * Chuẩn hóa ProductCardDto từ GET /products & GET /shops/:id/products
 */
export const normalizeCatalogCard = (raw = {}) => {
  const { price, originalPrice } = extractPricePair(raw);
  const discountPercent =
    originalPrice > price && originalPrice > 0
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;

  const mediaList = Array.isArray(raw.media) ? raw.media : [];
  const rawImage =
    raw.cover_media?.url ||
    mediaList.find((m) => m?.is_cover)?.url ||
    mediaList[0]?.url ||
    raw.image_url ||
    raw.image ||
    '';
  const image = sanitizeMediaUrl(rawImage);

  const stockStatus = raw.stock_display?.status || '';
  const numericStock =
    typeof raw.stock_display === 'object' && raw.stock_display !== null
      ? raw.stock_display.available_qty_snapshot !== undefined
        ? Number(raw.stock_display.available_qty_snapshot)
        : stockStatus === 'OUT_OF_STOCK'
          ? 0
          : -1
      : Number(raw.stock_display ?? raw.stock ?? -1);

  return {
    id: String(raw.product_id || raw.id || ''),
    name: raw.title || raw.name || 'Sản phẩm',
    slug: raw.slug || '',
    brand: raw.brand || '',
    price,
    originalPrice,
    discountPercent,
    rating: Number(raw.rating_summary?.avg ?? raw.rating_summary?.average_rating ?? raw.rating ?? 0),
    reviewCount: Number(raw.rating_summary?.count ?? raw.rating_summary?.review_count ?? raw.review_count ?? 0),
    soldCount: Number(raw.sold_count ?? raw.soldCount ?? 0),
    stock: Number.isNaN(numericStock) ? -1 : numericStock,
    stockStatus,
    status: raw.status ? String(raw.status).trim().toUpperCase() : undefined,
    categoryId: String(raw.primary_category_id || raw.category_id || ''),
    image,
    shopId: String(raw.shop?.shop_id || raw.shop?.id || raw.shop_id || ''),
    shopName: raw.shop?.name || raw.shop_name || '',
    tag: discountPercent > 0 ? `-${discountPercent}%` : raw.tag || null,
  };
};

export const parseStockDisplay = (rawStock, fallbackStock = null) => {
  if (rawStock && typeof rawStock === 'object') {
    const stockStatus =
      String(rawStock.status || '').trim().toUpperCase() || 'UNKNOWN';
    const rawQty = rawStock.available_qty_snapshot;
    const hasSnapshot =
      rawQty !== undefined && rawQty !== null && rawQty !== '';
    const parsedQty = hasSnapshot ? Number(rawQty) : null;
    const stock =
      parsedQty !== null && Number.isFinite(parsedQty)
        ? Math.max(0, parsedQty)
        : stockStatus === 'OUT_OF_STOCK' ||
            stockStatus === 'DISCONTINUED' ||
            stockStatus === 'UNAVAILABLE'
          ? 0
          : null;
    return { stock, stockStatus };
  }

  const candidate =
    rawStock !== undefined && rawStock !== null && rawStock !== ''
      ? rawStock
      : fallbackStock;

  if (candidate !== undefined && candidate !== null && candidate !== '') {
    const parsed = Number(candidate);
    if (Number.isFinite(parsed)) {
      const safe = Math.max(0, parsed);
      const stockStatus =
        safe <= 0 ? 'OUT_OF_STOCK' : safe <= 5 ? 'LOW_STOCK' : 'IN_STOCK';
      return { stock: safe, stockStatus };
    }
  }

  return { stock: null, stockStatus: 'UNKNOWN' };
};

export const isStockUnavailable = ({ stock, stockStatus, status: skuStatus } = {}) => {
  const normalizedSkuStatus = String(skuStatus || '').trim().toUpperCase();
  if (
    normalizedSkuStatus &&
    normalizedSkuStatus !== 'ACTIVE'
  ) {
    return true;
  }
  const status = String(stockStatus || '').trim().toUpperCase();
  if (
    status === 'OUT_OF_STOCK' ||
    status === 'DISCONTINUED' ||
    status === 'UNAVAILABLE'
  ) {
    return true;
  }
  if (
    stock !== null &&
    stock !== undefined &&
    Number.isFinite(Number(stock)) &&
    Number(stock) <= 0 &&
    status !== 'UNKNOWN' &&
    status !== 'STALE'
  ) {
    return true;
  }
  return false;
};

/**
 * Chuẩn hóa ProductDetailDto từ GET /products/:productId
 * Hỗ trợ đầy đủ attributes: AttributeItemDto[] ({ key, label, type, values })
 * lẫn attribute_definitions ({ name, display_as, values })
 */
export const normalizeRemoteProductDetail = (raw) => {
  if (!raw || typeof raw !== 'object') return null;

  const { price, originalPrice } = extractPricePair(raw);
  const discountPercent =
    originalPrice > price && originalPrice > 0
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;

  const rawMedia = Array.isArray(raw.media) ? raw.media : [];
  const sortedMedia = [...rawMedia].sort(
    (a, b) => Number(b?.is_cover ? 1 : 0) - Number(a?.is_cover ? 1 : 0) || Number(a?.sort_order ?? 0) - Number(b?.sort_order ?? 0)
  );
  const rawImages =
    sortedMedia.length > 0
      ? sortedMedia.map((m) => m?.url).filter(Boolean)
      : Array.isArray(raw.images)
        ? raw.images.filter(Boolean)
        : raw.cover_media?.url
          ? [raw.cover_media.url]
          : [];
  const images = rawImages.map((u) => sanitizeMediaUrl(u)).filter(Boolean);

  const shopRaw = raw.shop || raw.shop_projection || {};
  const shopName = shopRaw.name || raw.shop_name || 'Gian hàng Taca';
  const shopId = String(shopRaw.shop_id || shopRaw.id || raw.shop_id || '');
  const resolvedOwnerUserId = String(
    shopRaw.owner_user_id ||
      shopRaw.ownerUserId ||
      shopRaw.seller_user_id ||
      shopRaw.sellerUserId ||
      raw.owner_user_id ||
      raw.seller_user_id ||
      ''
  );
  const shop = shopId
    ? {
        id: shopId,
        name: shopName,
        slug: shopRaw.slug || '',
        logo_url: sanitizeMediaUrl(shopRaw.logo_url || ''),
        initials: shopName.trim().slice(0, 2).toUpperCase() || 'TC',
        rating: Number(shopRaw.rating ?? 0),
        followers_count: Number(shopRaw.follower_count ?? shopRaw.followers_count ?? 0),
        response_rate: shopRaw.response_rate || '',
        response_time: shopRaw.response_time || '',
        is_official: Boolean(shopRaw.is_verified ?? shopRaw.is_official ?? raw.is_official),
        owner_user_id: resolvedOwnerUserId,
        seller_user_id: resolvedOwnerUserId,
      }
    : null;

  // Chuẩn hóa attributes (ProductDetailDto.attributes) hoặc attribute_definitions
  const rawAttributes =
    Array.isArray(raw.attributes) && raw.attributes.length > 0
      ? raw.attributes
      : Array.isArray(raw.attribute_definitions)
        ? raw.attribute_definitions
        : [];

  const attributeDefinitions = rawAttributes.map((attr) => {
    const key = String(attr.key || attr.name || '');
    const name = String(attr.label || attr.name || attr.key || '');
    return {
      key,
      name,
      display_as:
        attr.display_as ||
        (String(attr.type || '').toUpperCase() === 'COLOR' ? 'COLOR_SWATCH' : 'PLAIN'),
      values: Array.isArray(attr.values) ? attr.values.map(String) : [],
      value_meta: attr.value_meta || {},
    };
  });

  const skus = Array.isArray(raw.skus)
    ? raw.skus.map((sku, idx) => {
        const skuPrices = extractPricePair(sku);
        const parsedStockInfo = parseStockDisplay(sku.stock_display, sku.stock);
        const normalizedAttrs = {};
        if (sku.attributes && typeof sku.attributes === 'object') {
          for (const [k, v] of Object.entries(sku.attributes)) {
            normalizedAttrs[k] = String(v);
          }
        }
        return {
          id: String(sku.sku_id || sku.id || `sku-${idx}`),
          sku_code: sku.seller_sku || sku.sku_code || '',
          status: String(sku.status || 'ACTIVE').trim().toUpperCase(),
          attributes: normalizedAttrs,
          price: skuPrices.price || price,
          original_price: skuPrices.originalPrice || originalPrice,
          stock: parsedStockInfo.stock,
          stockStatus: parsedStockInfo.stockStatus,
        };
      })
    : [];

  let totalStock = null;
  let productStockStatus = 'UNKNOWN';
  if (skus.length > 0) {
    const knownQtySkus = skus.filter((s) => s.stock !== null && s.stock !== undefined);
    const availableSkus = skus.filter((s) => !isStockUnavailable(s));
    if (availableSkus.length === 0) {
      totalStock = 0;
      productStockStatus = 'OUT_OF_STOCK';
    } else if (knownQtySkus.length > 0) {
      totalStock = knownQtySkus.reduce(
        (sum, s) => sum + Math.max(0, Number(s.stock || 0)),
        0
      );
      productStockStatus = availableSkus.some((s) => s.stockStatus === 'IN_STOCK')
        ? 'IN_STOCK'
        : availableSkus[0].stockStatus || 'IN_STOCK';
    } else {
      totalStock = null;
      productStockStatus = availableSkus.some((s) => s.stockStatus === 'IN_STOCK')
        ? 'IN_STOCK'
        : availableSkus[0].stockStatus || 'UNKNOWN';
    }
  } else {
    const parsedProductStock = parseStockDisplay(raw.stock_display, raw.stock);
    totalStock = parsedProductStock.stock;
    productStockStatus = parsedProductStock.stockStatus;
  }

  return {
    id: String(raw.product_id || raw.id || ''),
    name: raw.title || raw.name || 'Sản phẩm',
    slug: raw.slug || '',
    brand: raw.brand || '',
    status: raw.status ? String(raw.status).trim().toUpperCase() : undefined,
    categoryId: String(raw.primary_category_id || raw.category_id || ''),
    price,
    originalPrice,
    discountPercent,
    rating: Number(raw.rating_summary?.avg ?? raw.rating_summary?.average_rating ?? raw.rating ?? 0),
    reviewCount: Number(raw.rating_summary?.count ?? raw.rating_summary?.review_count ?? raw.review_count ?? 0),
    soldCount: Number(raw.sold_count ?? raw.soldCount ?? 0),
    stock: totalStock,
    stockStatus: productStockStatus,
    taxRateBps:
      raw.tax_rate_bps !== undefined && raw.tax_rate_bps !== null && Number.isFinite(Number(raw.tax_rate_bps))
        ? Number(raw.tax_rate_bps)
        : null,
    isOfficial: Boolean(shop?.is_official ?? raw.is_official),
    shopId,
    shopName,
    image: images[0] || '',
    images,
    description: raw.description || '',
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
    attributeDefinitions,
    skus,
    shop,
  };
};

/**
 * Chuẩn hóa item trả về từ Search Service (ProductCard trong result.mapper.ts)
 */
export const normalizeSearchItem = (raw, hydratedUrlById = new Map()) => {
  const id = String(raw?.product_id || raw?.productId || raw?.id || '');
  const resolvedUrl = sanitizeMediaUrl(hydratedUrlById.get(id) || '');
  const rawCover = raw?.cover_url || raw?.cover_media?.url || raw?.image || '';
  const fallbackUrl = sanitizeMediaUrl(rawCover);
  const { price, originalPrice } = extractPricePair(raw);
  const discountPercent =
    originalPrice > price && originalPrice > 0
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;

  let stock = null;
  let stockStatus = 'UNKNOWN';
  if (raw?.in_stock === false) {
    stock = 0;
    stockStatus = 'OUT_OF_STOCK';
  } else if (raw?.stock_display || raw?.stock !== undefined) {
    const parsed = parseStockDisplay(raw?.stock_display, raw?.stock);
    stock = parsed.stock;
    stockStatus = parsed.stockStatus;
  } else if (raw?.in_stock === true) {
    stockStatus = 'IN_STOCK';
  }

  return {
    id,
    name: raw?.title || raw?.name || 'Sản phẩm',
    slug: raw?.slug || '',
    brand: raw?.brand || '',
    price,
    originalPrice,
    discountPercent,
    rating: Number(raw?.rating_avg ?? raw?.rating ?? 0),
    reviewCount: Number(raw?.rating_count ?? raw?.review_count ?? 0),
    soldCount: Number(raw?.sales_count ?? raw?.sold_count ?? raw?.salesCount ?? 0),
    stock,
    stockStatus,
    status: raw?.status ? String(raw.status).trim().toUpperCase() : undefined,
    isOfficial: Boolean(raw?.is_official ?? raw?.shop?.is_verified ?? raw?.shop?.is_official),
    shopId: String(raw?.shop_id || raw?.shop?.shop_id || raw?.shop?.id || ''),
    categoryId: String(raw?.category_id || raw?.primary_category_id || ''),
    image: resolvedUrl || fallbackUrl,
    shopName: raw?.shop?.name || raw?.shop_name || '',
    tag: discountPercent > 0 ? `-${discountPercent}%` : null,
  };
};

/**
 * Chuẩn hóa response từ GET /search/suggest?prefix=...
 * BE trả Suggestion[] ({ text, type: 'QUERY'|'PRODUCT'|'BRAND', product_id? })
 */
export const normalizeSuggestResponse = (unwrapped) => {
  if (Array.isArray(unwrapped)) {
    const keywords = [];
    const brands = [];
    const topProducts = [];
    for (const item of unwrapped) {
      if (!item || typeof item !== 'object') continue;
      const text = String(item.text || '').trim();
      if (!text) continue;
      if (item.type === 'PRODUCT' && item.product_id) {
        topProducts.push({
          id: String(item.product_id),
          title: text,
          price: 0,
          thumbnail: '',
        });
      } else if (item.type === 'BRAND') {
        brands.push(text);
        keywords.push(text);
      } else {
        keywords.push(text);
      }
    }
    return {
      keywords: Array.from(new Set(keywords)).slice(0, 6),
      brands: Array.from(new Set(brands)).slice(0, 6),
      categories: [],
      topProducts: topProducts.slice(0, 4),
    };
  }

  return {
    keywords: Array.isArray(unwrapped?.keywords) ? unwrapped.keywords : [],
    brands: Array.isArray(unwrapped?.brands) ? unwrapped.brands : [],
    categories: Array.isArray(unwrapped?.categories) ? unwrapped.categories : [],
    topProducts: Array.isArray(unwrapped?.topProducts) ? unwrapped.topProducts : [],
  };
};

/**
 * Chuẩn hóa GetPublicShopResponse từ user-auth-service
 * Fields BE: id, name, slug, logo_url, description, is_verified, status, follower_count, is_following, created_at
 */
export const normalizePublicShop = (
  payload = {},
  { fallbackFollowers = 0, isFollowing = false } = {}
) => {
  const name = payload.name || 'Gian hàng Taca';
  const rawFollowers =
    payload.follower_count ?? payload.followers_count ?? fallbackFollowers;
  const followersCount = Number(rawFollowers);
  const resolvedPublicOwnerId = String(
    payload.owner_user_id ||
      payload.ownerUserId ||
      payload.seller_user_id ||
      payload.sellerUserId ||
      ''
  );
  return {
    id: String(payload.id || payload.shop_id || ''),
    name,
    slug: payload.slug || '',
    logo_url: sanitizeMediaUrl(payload.logo_url || ''),
    initials: name.trim().slice(0, 2).toUpperCase() || 'TC',
    business_name: payload.business_name || '',
    description: payload.description || '',
    rating: Number(payload.rating ?? 0),
    rating_count: Number(payload.rating_count ?? 0),
    followers_count: Number.isFinite(followersCount) && followersCount >= 0 ? followersCount : 0,
    response_rate: payload.response_rate || '',
    response_time: payload.response_time || '',
    products_count: Number(payload.products_count ?? 0),
    is_official: Boolean(payload.is_verified ?? payload.is_official),
    is_following: Boolean(payload.is_following ?? isFollowing),
    location: payload.location || '',
    owner_user_id: resolvedPublicOwnerId,
    seller_user_id: resolvedPublicOwnerId,
    vouchers: Array.isArray(payload.vouchers) ? payload.vouchers : [],
  };
};

/**
 * Duyệt đệ quy cây danh mục (tối đa 5 cấp từ Product-Catalog-Service) thành danh sách phẳng
 */
export const flattenCategoryTree = (tree = [], depth = 0, parentId = null) => {
  if (!Array.isArray(tree)) return [];
  const result = [];
  for (const node of tree) {
    if (!node || !node.id) continue;
    result.push({
      ...node,
      depth,
      parentId,
    });
    if (Array.isArray(node.children) && node.children.length > 0) {
      result.push(...flattenCategoryTree(node.children, depth + 1, node.id));
    }
  }
  return result;
};

/**
 * Chuyển đổi tham số category (UUID hoặc slug) sang ID thực tế trong cây danh mục
 */
export const resolveCategoryIdFromTree = (tree = [], rawCategory = '') => {
  const trimmed = String(rawCategory || '').trim();
  if (!trimmed) return '';
  const flat = flattenCategoryTree(tree);
  const lower = trimmed.toLowerCase();
  const byId = flat.find((c) => String(c.id).toLowerCase() === lower);
  if (byId) return String(byId.id);
  const bySlug = flat.find((c) => String(c.slug || '').toLowerCase() === lower);
  if (bySlug) return String(bySlug.id);
  return trimmed;
};

const FACET_ATTRIBUTE_LABELS_VI = Object.freeze({
  color: 'Màu sắc',
  colour: 'Màu sắc',
  mau_sac: 'Màu sắc',
  size: 'Kích cỡ',
  kich_co: 'Kích cỡ',
  storage: 'Dung lượng',
  capacity: 'Dung lượng',
  dung_luong: 'Dung lượng',
  ram: 'RAM',
  cpu: 'Vi xử lý',
  chip: 'Chip xử lý',
  screen_size: 'Kích thước màn hình',
  material: 'Chất liệu',
  chat_lieu: 'Chất liệu',
  origin: 'Xuất xứ',
  xuat_xu: 'Xuất xứ',
  warranty: 'Bảo hành',
  bao_hanh: 'Bảo hành',
  brand: 'Thương hiệu',
  style: 'Kiểu dáng',
  weight: 'Trọng lượng',
  gender: 'Giới tính',
});

export const formatFacetAttributeLabel = (attrKey = '') => {
  const raw = String(attrKey || '').trim();
  if (!raw) return 'Thuộc tính';
  const normalized = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (FACET_ATTRIBUTE_LABELS_VI[normalized]) {
    return FACET_ATTRIBUTE_LABELS_VI[normalized];
  }
  const spaced = raw.replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/**
 * Chuẩn hóa ContainsFavoritesResponse (Map<String, Boolean>) từ user-auth-service
 */
export const normalizeContainsFavorites = (payload) => {
  if (Array.isArray(payload)) {
    return payload.map(String);
  }
  if (payload && typeof payload === 'object') {
    return Object.entries(payload)
      .filter(([, isFav]) => Boolean(isFav))
      .map(([productId]) => String(productId));
  }
  return [];
};
