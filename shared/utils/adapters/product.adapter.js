import { isCancellation } from '../error-normalizer.js';

/**
 * Chuẩn hóa dữ liệu sản phẩm từ Backend NestJS sang Model thống nhất cho Frontend
 * Hỗ trợ tương thích đồng thời cả response Backend chuẩn ({ product_id, title, media, price_summary })
 * và Mock Fixtures ({ id, name, images }).
 * 
 * Đảm bảo tính nhất quán giữa 3 phân hệ: Buyer, Seller, Admin.
 */

/**
 * Xác thực URL media an toàn cho trình duyệt (không thay đổi hostname, path hay query params đã ký).
 * Từ chối object_key thô và domain mock `storage.example`.
 * @param {unknown} rawUrl
 * @param {{ allowBlob?: boolean, allowMock?: boolean }} [options]
 * @returns {string}
 */
export const sanitizeMediaUrl = (rawUrl, { allowBlob = false, allowMock = false } = {}) => {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (allowBlob && trimmed.startsWith('blob:')) {
    return trimmed;
  }
  if (/^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(trimmed)) {
    return trimmed;
  }
  // Cho phép đường dẫn tương đối bắt đầu bằng '/' (nhưng không nhầm với object_key thô 'products/...')
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  let candidate = trimmed;
  if (trimmed.startsWith('//')) {
    candidate = `https:${trimmed}`;
  } else if (!/^https?:\/\//i.test(trimmed)) {
    return '';
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const hostname = parsed.hostname.toLowerCase();
    if (!allowMock && (hostname === 'storage.example' || hostname.endsWith('.storage.example'))) {
      return '';
    }
    return trimmed;
  } catch {
    return '';
  }
};

/**
 * Trích xuất URL ảnh bìa thật từ response GET /products/{productId} (không fallback placeholder giả).
 * @param {Object} raw
 * @returns {string}
 */
export const extractProductCoverUrl = (raw) => {
  if (!raw || typeof raw !== 'object') return '';
  const target =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
  const mediaList = Array.isArray(target.media) ? target.media : [];
  const candidates = [
    target.cover_media?.url,
    ...mediaList.filter((m) => m?.is_cover).map((m) => m?.url),
    ...mediaList.map((m) => m?.url),
    target.image_url,
    target.image,
    ...(Array.isArray(target.images) ? target.images : []),
  ];
  for (const candidate of candidates) {
    const safeUrl = sanitizeMediaUrl(candidate);
    if (safeUrl) return safeUrl;
  }
  return '';
};

const setBoundedCacheEntry = (cache, key, value, maxSize = 500) => {
  if (!cache || typeof cache.set !== 'function') return;
  if (cache.size >= maxSize && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, value);
};

/**
 * Tải batch ảnh cover sản phẩm qua `/products?product_ids=...` (fallback `/products/:id` khi chỉ có 1 ID),
 * có deduplicate ID, cache giới hạn kích thước và hỗ trợ AbortSignal.
 */
export const fetchProductCoverMap = async ({
  productIds = [],
  apiClient,
  signal,
  cache = new Map(),
  maxCacheSize = 500,
  isMock = false,
  resolveMockCover = null,
} = {}) => {
  const uniqueIds = Array.from(
    new Set((productIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return {};

  const result = {};
  const missing = [];
  for (const id of uniqueIds) {
    if (cache.has(id)) {
      result[id] = cache.get(id);
    } else {
      missing.push(id);
    }
  }
  if (missing.length === 0) return result;

  if (isMock) {
    if (typeof resolveMockCover === 'function') {
      for (const id of missing) {
        const url = resolveMockCover(id) || '';
        if (url) setBoundedCacheEntry(cache, id, url, maxCacheSize);
        result[id] = url;
      }
    }
    return result;
  }

  if (!apiClient || typeof apiClient.get !== 'function') {
    for (const id of missing) result[id] = '';
    return result;
  }

  try {
    if (missing.length === 1) {
      const singleId = missing[0];
      const res = await apiClient.get(`/products/${encodeURIComponent(singleId)}`, {
        ...(signal ? { signal } : {}),
      });
      const cover = extractProductCoverUrl(res);
      if (cover) setBoundedCacheEntry(cache, singleId, cover, maxCacheSize);
      result[singleId] = cover || '';
      return result;
    }

    const BATCH_SIZE = 100;
    for (let i = 0; i < missing.length; i += BATCH_SIZE) {
      if (signal?.aborted) break;
      const chunk = missing.slice(i, i + BATCH_SIZE);
      const res = await apiClient.get('/products', {
        params: {
          product_ids: chunk.join(','),
          size: chunk.length,
        },
        ...(signal ? { signal } : {}),
      });
      const payload = res?.data;
      const list = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload)
          ? payload
          : Array.isArray(res)
            ? res
            : [];
      for (const item of list) {
        const itemId = String(item?.product_id || item?.id || item?._id || '').trim();
        if (!itemId) continue;
        const cover = extractProductCoverUrl(item);
        if (cover) setBoundedCacheEntry(cache, itemId, cover, maxCacheSize);
        result[itemId] = cover || '';
      }
    }
  } catch (err) {
    if (isCancellation(err)) {
      throw err;
    }
  }

  for (const id of missing) {
    if (!(id in result)) result[id] = '';
  }
  return result;
};

/**
 * Chuẩn hóa một sản phẩm đơn lẻ
 * @param {Object} raw - Dữ liệu thô từ BE hoặc Mock
 * @returns {Object} Product object chuẩn hóa
 */
export const normalizeProduct = (raw = {}) => {
  if (!raw) return null;
  const mediaList = Array.isArray(raw.media) ? raw.media : [];
  const safeMediaUrls = mediaList
    .map((m) => sanitizeMediaUrl(m?.url || m?.public_url))
    .filter(Boolean);
  const safeRawImages = Array.isArray(raw.images)
    ? raw.images
        .map((img) => sanitizeMediaUrl(typeof img === 'string' ? img : img?.url || img?.public_url))
        .filter(Boolean)
    : [];
  const coverMedia =
    sanitizeMediaUrl(raw.cover_media?.url) ||
    sanitizeMediaUrl(mediaList.find((m) => m?.is_cover)?.url) ||
    safeMediaUrls[0] ||
    sanitizeMediaUrl(raw.image) ||
    safeRawImages[0] ||
    '';

  const rawPriceObj = (raw.price && typeof raw.price === 'object') ? raw.price : {};
  const rawPriceSummary = raw.price_summary || rawPriceObj;
  const scalarPrice = (typeof raw.price === 'number' || typeof raw.price === 'string') ? Number(raw.price) : 0;
  const parsedBase = Number(
    rawPriceSummary.base_price ?? rawPriceObj.amount ?? (scalarPrice || raw.originalPrice || 0)
  );
  const basePrice = Number.isFinite(parsedBase) ? parsedBase : 0;
  const parsedSale = Number(
    rawPriceSummary.sale_price ?? rawPriceObj.amount ?? raw.sale_price ?? (scalarPrice || basePrice)
  );
  const salePrice = Number.isFinite(parsedSale) ? parsedSale : basePrice;

  return {
    id: String(raw.product_id || raw.id || raw._id || ''),
    productId: String(raw.product_id || raw.id || raw._id || ''),
    product_id: String(raw.product_id || raw.id || raw._id || ''),
    title: raw.title || raw.name || 'Sản phẩm không có tên',
    name: raw.title || raw.name || 'Sản phẩm không có tên',
    slug: raw.slug || '',
    brand: raw.brand || '',
    description: raw.description || '',
    price: salePrice > 0 ? salePrice : basePrice,
    originalPrice: basePrice > 0 ? basePrice : salePrice,
    price_summary: {
      base_price: basePrice,
      sale_price: salePrice > 0 ? salePrice : basePrice,
      currency: rawPriceSummary.currency || 'VND'
    },
    coverImage: coverMedia,
    image: coverMedia,
    images:
      safeMediaUrls.length > 0
        ? safeMediaUrls
        : safeRawImages.length > 0
          ? safeRawImages
          : coverMedia
            ? [coverMedia]
            : [],
    media: mediaList,
    primary_category_id:
      raw.categories?.primary_category_id ||
      raw.primary_category_id ||
      raw.category_id ||
      raw.categoryId ||
      raw.category ||
      '',
    category_id:
      raw.category_id ||
      raw.categoryId ||
      raw.categories?.primary_category_id ||
      raw.primary_category_id ||
      raw.category ||
      '',
    category:
      raw.category ||
      raw.categories?.primary_category_id ||
      raw.primary_category_id ||
      '',
    secondary_category_ids:
      raw.categories?.secondary_category_ids ||
      raw.secondary_category_ids ||
      [],
    rating: Number(raw.rating_summary?.avg ?? raw.rating_summary?.average_rating ?? raw.rating ?? 0),
    ratingCount: Number(raw.rating_summary?.count ?? raw.rating_summary?.review_count ?? raw.reviewCount ?? 0),
    reviewCount: Number(raw.rating_summary?.count ?? raw.rating_summary?.review_count ?? raw.reviewCount ?? 0),
    soldCount: Number(raw.sold_count || raw.soldCount || 0),
    status: typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim().toUpperCase() : '',
    version: Number(raw.version || 1),
    block_reason: raw.block_reason || '',
    stock_display: raw.stock_display ?? null,
    tax_rate_bps: raw.tax_rate_bps ?? null,
    skus: (raw.skus || []).map((sku, index) => {
      const skuId = String(sku.sku_id || sku._id || sku.id || '').trim();
      const skuPriceObj = (sku.price && typeof sku.price === 'object') ? sku.price : {};
      const skuScalarPrice = (typeof sku.price === 'number' || typeof sku.price === 'string') ? Number(sku.price) : 0;
      const skuPrice = Number(
        sku.price_override ?? skuPriceObj.sale_price ?? skuPriceObj.base_price ?? (skuScalarPrice || salePrice)
      ) || salePrice;
      const rawStock = sku.stock_display;
      const parsedStock =
        typeof rawStock === 'object' && rawStock !== null
          ? Number(rawStock.available_qty_snapshot ?? 0)
          : Number(rawStock ?? sku.stock ?? sku.available_quantity ?? 0);
      const safeStock = Number.isNaN(parsedStock) ? 0 : parsedStock;
      return {
        id: skuId,
        skuId,
        sku_id: skuId,
        sku_code: sku.sku_code || sku.seller_sku || `SKU-${index}`,
        seller_sku: sku.seller_sku || sku.sku_code || `SKU-${index}`,
        name: sku.name || sku.sku_code || sku.seller_sku || `Biến thể ${index + 1}`,
        attributes: sku.attributes || {},
        price: skuPrice,
        price_override: Number(sku.price_override || skuPrice),
        originalPrice: Number(skuPriceObj.base_price || basePrice),
        stock: safeStock,
        stock_display: (typeof rawStock === 'object' && rawStock !== null) ? rawStock : safeStock,
        stock_display_status: typeof rawStock === 'object' && rawStock !== null ? (rawStock.status || '') : '',
        barcode: sku.barcode || '',
        status: typeof sku.status === 'string' && sku.status.trim() ? sku.status.trim().toUpperCase() : ''
      };
    }),
    attributes: raw.attributes || [],
    attribute_definitions: raw.attribute_definitions || [],
    shop: raw.shop || raw.shop_projection || null,
    shop_id:
      raw.shop_id ||
      raw.shop?.shop_id ||
      raw.shop?.id ||
      raw.shop_projection?.shop_id ||
      ''
  };
};

/**
 * Chuẩn hóa danh sách sản phẩm từ các kiểu response khác nhau
 * @param {Array|Object} rawList - Mảng hoặc object chứa mảng { data: [], meta: {} }
 * @returns {Array} Mảng các sản phẩm đã chuẩn hóa
 */
export const normalizeProductList = (rawList) => {
  if (!rawList) return [];
  const list = Array.isArray(rawList)
    ? rawList
    : Array.isArray(rawList?.data)
    ? rawList.data
    : Array.isArray(rawList?.items)
    ? rawList.items
    : [];
  return list.map(normalizeProduct);
};

/**
 * Chuẩn hóa danh mục sản phẩm từ Backend NestJS
 * @param {Object} raw - Dữ liệu danh mục thô
 * @returns {Object} Category object chuẩn hóa
 */
export const normalizeCategory = (raw = {}) => {
  if (!raw) return null;
  const bps = Number(raw.tax_rate_bps ?? raw.taxRateBps ?? 0);
  return {
    id: String(raw.category_id || raw._id || raw.id || ''),
    categoryId: String(raw.category_id || raw._id || raw.id || ''),
    name: raw.name || '',
    slug: raw.slug || '',
    parent_id: raw.parent_id || raw.parentId || null,
    parentId: raw.parent_id || raw.parentId || null,
    tax_rate_bps: bps,
    taxRateBps: bps,
    tax: bps / 10000, // 1000 bps -> 0.10 (10%)
    taxPercentage: bps / 100, // 1000 bps -> 10%
    icon_url: raw.icon_url || raw.icon || '',
    icon: raw.icon_url || raw.icon || '',
    display_order: Number(raw.display_order ?? raw.displayOrder ?? raw.sort_order ?? 0),
    displayOrder: Number(raw.display_order ?? raw.displayOrder ?? raw.sort_order ?? 0),
    status: raw.status || 'ACTIVE',
    version: Number(raw.version || 1),
    children: Array.isArray(raw.children) ? raw.children.map(normalizeCategory) : []
  };
};

export default normalizeProduct;
