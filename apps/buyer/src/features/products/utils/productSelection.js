import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';

export const ACTIVE_PRODUCT_STATUSES = Object.freeze(new Set(['ACTIVE', 'PUBLISHED']));

export const ACTIVE_SKU_STATUSES = Object.freeze(new Set(['ACTIVE']));

export const UNAVAILABLE_PRODUCT_STATUSES = Object.freeze(
  new Set(['DRAFT', 'INACTIVE', 'BLOCKED', 'ARCHIVED', 'HIDDEN', 'DELETED', 'SUSPENDED', 'REJECTED'])
);

export const UNAVAILABLE_SKU_STATUSES = Object.freeze(
  new Set(['INACTIVE', 'ARCHIVED', 'DISABLED', 'DELETED', 'HIDDEN'])
);

export const normalizeEntityStatus = (status) =>
  typeof status === 'string' && status.trim() ? status.trim().toUpperCase() : '';

/**
 * Phân loại trạng thái Product:
 * - 'ACTIVE': đang hoạt động / được phát hành ('ACTIVE', 'PUBLISHED')
 * - 'UNAVAILABLE': ngừng bán / ẩn / khóa / nháp / đã xóa
 * - 'UNKNOWN': có chuỗi status nhưng không nằm trong danh sách đã biết (không mặc định là ACTIVE)
 * - 'MISSING': không có trường status (null/undefined/'') (không mặc định là ACTIVE)
 */
export const getProductStatusState = (product) => {
  const status = normalizeEntityStatus(product?.status);
  if (!status) return 'MISSING';
  if (ACTIVE_PRODUCT_STATUSES.has(status)) return 'ACTIVE';
  if (UNAVAILABLE_PRODUCT_STATUSES.has(status)) return 'UNAVAILABLE';
  return 'UNKNOWN';
};

export const getSkuStatusState = (sku) => {
  if (!sku) return 'UNAVAILABLE';
  const status = normalizeEntityStatus(sku.status);
  if (!status) return 'MISSING';
  if (ACTIVE_SKU_STATUSES.has(status)) return 'ACTIVE';
  if (UNAVAILABLE_SKU_STATUSES.has(status)) return 'UNAVAILABLE';
  return 'UNKNOWN';
};

export const isProductUnavailable = (product) => getProductStatusState(product) === 'UNAVAILABLE';

export const isProductStatusUnknown = (product) => getProductStatusState(product) === 'UNKNOWN';

export const isSkuUnavailable = (sku) => {
  if (!sku) return true;
  return getSkuStatusState(sku) === 'UNAVAILABLE';
};

export const isSkuStatusUnknown = (sku) => Boolean(sku) && getSkuStatusState(sku) === 'UNKNOWN';

const isSkuNonPurchasableStatus = (sku) => {
  const state = getSkuStatusState(sku);
  return state === 'UNAVAILABLE' || state === 'UNKNOWN';
};

const isSkuInStock = (sku, product) => {
  const stock = toStockInfo(sku?.stock_display ?? product?.stock_display);
  return (
    stock.status !== 'OUT_OF_STOCK' &&
    !(stock.qty !== null && stock.qty <= 0 && stock.status !== 'UNKNOWN' && stock.status !== 'STALE')
  );
};

export const toStockInfo = (stock) => {
  if (typeof stock === 'number' && Number.isFinite(stock)) {
    return {
      status: stock <= 0 ? 'OUT_OF_STOCK' : stock <= 5 ? 'LOW_STOCK' : 'IN_STOCK',
      qty: stock,
    };
  }
  if (stock && typeof stock === 'object') {
    return {
      status: normalizeEntityStatus(stock.status) || 'UNKNOWN',
      qty:
        stock.available_qty_snapshot !== null &&
        stock.available_qty_snapshot !== undefined &&
        Number.isFinite(Number(stock.available_qty_snapshot))
          ? Number(stock.available_qty_snapshot)
          : null,
    };
  }
  return { status: 'UNKNOWN', qty: null };
};

export const collectSkuAttributeKeys = (skus = []) => {
  const skuAttrKeySet = new Set();
  if (!Array.isArray(skus)) return skuAttrKeySet;

  skus.forEach((sku) => {
    if (sku?.attributes && typeof sku.attributes === 'object') {
      Object.keys(sku.attributes).forEach((key) =>
        skuAttrKeySet.add(String(key).toLowerCase())
      );
    }
  });
  return skuAttrKeySet;
};

export const resolveProductAttributeDefinitions = (product, providedSkuAttrKeySet = null) => {
  if (!product || typeof product !== 'object') return [];
  let rawDefs = [];
  if (Array.isArray(product.attributes) && product.attributes.length > 0) {
    rawDefs = product.attributes.map((a) => ({
      name: a.label || a.name || a.key,
      key: a.key || a.name,
      display_as: a.type === 'color' || a.key === 'color' ? 'COLOR_SWATCH' : 'PLAIN',
      values: Array.isArray(a.values) ? a.values : [],
      value_meta: a.value_meta || {},
    }));
  } else if (Array.isArray(product.attribute_definitions) && product.attribute_definitions.length > 0) {
    rawDefs = product.attribute_definitions.map((a) => ({
      name: a.label || a.name || a.key,
      key: a.key || a.name,
      display_as: a.display_as || (a.key === 'color' ? 'COLOR_SWATCH' : 'PLAIN'),
      values: Array.isArray(a.allowed_values)
        ? a.allowed_values
        : Array.isArray(a.values)
          ? a.values
          : [],
      value_meta: a.value_meta || {},
    }));
  } else if (Array.isArray(product.variants) && product.variants.length > 0) {
    rawDefs = product.variants.map((v) => ({
      name: v.type === 'storage' ? 'Dung lượng' : v.type === 'ram' ? 'RAM' : 'Màu sắc',
      key: v.type || '',
      display_as: v.type === 'color' ? 'COLOR_SWATCH' : 'PLAIN',
      values: Array.isArray(v.options) ? v.options : [],
      value_meta: {},
    }));
  }

  if (rawDefs.length === 0 || !Array.isArray(product.skus) || product.skus.length === 0) {
    return rawDefs;
  }

  const skuAttrKeySet =
    providedSkuAttrKeySet instanceof Set
      ? providedSkuAttrKeySet
      : collectSkuAttributeKeys(product.skus);
  if (skuAttrKeySet.size === 0) {
    return [];
  }

  return rawDefs.filter((def) => {
    const nameLower = String(def?.name || '').toLowerCase();
    const keyLower = String(def?.key || '').toLowerCase();
    return (nameLower && skuAttrKeySet.has(nameLower)) || (keyLower && skuAttrKeySet.has(keyLower));
  });
};

const getSkuAttrValue = (skuAttrs, attrDef) => {
  if (!skuAttrs || typeof skuAttrs !== 'object' || !attrDef) return undefined;
  const name = String(attrDef.name || '').trim();
  const key = String(attrDef.key || '').trim();
  if (name && skuAttrs[name] !== undefined) return skuAttrs[name];
  if (key && skuAttrs[key] !== undefined) return skuAttrs[key];
  const matchedKey = Object.keys(skuAttrs).find(
    (k) =>
      (name && k.toLowerCase() === name.toLowerCase()) ||
      (key && k.toLowerCase() === key.toLowerCase())
  );
  return matchedKey !== undefined ? skuAttrs[matchedKey] : undefined;
};

export const buildDefaultSelectedAttributes = (product, attributeDefinitions = []) => {
  if (!Array.isArray(attributeDefinitions) || attributeDefinitions.length === 0) {
    return {};
  }

  const skus = Array.isArray(product?.skus) ? product.skus : [];
  // Ưu tiên chọn mặc định SKU đang ACTIVE (và còn hàng nếu biết tồn kho), bỏ qua UNAVAILABLE/UNKNOWN
  const preferredSku =
    skus.find((sku) => getSkuStatusState(sku) === 'ACTIVE' && isSkuInStock(sku, product)) ||
    skus.find((sku) => !isSkuNonPurchasableStatus(sku) && isSkuInStock(sku, product)) ||
    skus.find((sku) => getSkuStatusState(sku) === 'ACTIVE') ||
    skus.find((sku) => !isSkuNonPurchasableStatus(sku)) ||
    null;

  if (preferredSku?.attributes && typeof preferredSku.attributes === 'object') {
    const fromPreferred = {};
    let matchedAll = true;
    attributeDefinitions.forEach((def) => {
      const val = getSkuAttrValue(preferredSku.attributes, def);
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        fromPreferred[def.name] = String(val);
      } else {
        matchedAll = false;
      }
    });
    if (matchedAll && Object.keys(fromPreferred).length === attributeDefinitions.length) {
      return fromPreferred;
    }
  }

  const initial = {};
  attributeDefinitions.forEach((attr) => {
    if (Array.isArray(attr.values) && attr.values.length > 0) {
      initial[attr.name] = attr.values[0];
    }
  });
  return initial;
};

export const resolveActiveSku = (
  skus,
  selectedAttributes = {},
  attributeDefinitions = [],
  product = null
) => {
  if (!Array.isArray(skus) || skus.length === 0) return null;
  if (!Array.isArray(attributeDefinitions) || attributeDefinitions.length === 0) {
    return (
      skus.find((sku) => getSkuStatusState(sku) === 'ACTIVE' && isSkuInStock(sku, product)) ||
      skus.find((sku) => !isSkuNonPurchasableStatus(sku) && isSkuInStock(sku, product)) ||
      skus.find((sku) => getSkuStatusState(sku) === 'ACTIVE') ||
      skus.find((sku) => !isSkuNonPurchasableStatus(sku)) ||
      skus[0]
    );
  }
  return (
    skus.find((sku) => {
      if (!sku?.attributes || typeof sku.attributes !== 'object') return false;
      return attributeDefinitions.every((def) => {
        const selectedVal = selectedAttributes[def.name];
        if (selectedVal === undefined || selectedVal === null || String(selectedVal).trim() === '') {
          return false;
        }
        const skuVal = getSkuAttrValue(sku.attributes, def);
        if (skuVal === undefined || skuVal === null || String(skuVal).trim() === '') {
          return false;
        }
        return String(skuVal).trim().toLowerCase() === String(selectedVal).trim().toLowerCase();
      });
    }) || null
  );
};

export const resolveSkuPricing = (product, activeSku, resolvedSkuPriceOverride = undefined) => {
  const hasSkuList = Array.isArray(product?.skus) && product.skus.length > 0;
  const hasMissingSku = hasSkuList && !activeSku;

  const resolvedSkuPrice =
    resolvedSkuPriceOverride ??
    (typeof activeSku?.price === 'number' && Number.isFinite(activeSku.price) && activeSku.price > 0
      ? activeSku.price
      : activeSku?.price?.sale_price ?? activeSku?.price?.base_price ?? activeSku?.price_override);
  const rawPrice = hasMissingSku
    ? null
    : (resolvedSkuPrice ??
      (typeof product?.price === 'object'
        ? product.price?.sale_price ?? product.price?.base_price
        : product?.price));
  const currentPrice =
    rawPrice === null || rawPrice === undefined
      ? 0
      : typeof rawPrice === 'object'
        ? Number(rawPrice?.sale_price ?? rawPrice?.base_price ?? 0) || 0
        : Number(rawPrice) || 0;

  const resolvedSkuOriginal =
    typeof activeSku?.originalPrice === 'number' &&
    Number.isFinite(activeSku.originalPrice) &&
    activeSku.originalPrice > 0
      ? activeSku.originalPrice
      : activeSku?.price?.base_price;
  const rawOriginal = hasMissingSku
    ? null
    : (resolvedSkuOriginal ??
      (typeof product?.price === 'object' ? product.price?.base_price : product?.originalPrice));
  const currentOriginalPrice =
    rawOriginal === null || rawOriginal === undefined
      ? null
      : typeof rawOriginal === 'object'
        ? Number(rawOriginal?.base_price ?? currentPrice) || null
        : Number(rawOriginal) || null;

  const discountPercent = hasMissingSku
    ? null
    : currentOriginalPrice && currentPrice > 0 && currentOriginalPrice > currentPrice
      ? Math.round(((currentOriginalPrice - currentPrice) / currentOriginalPrice) * 100)
      : currentOriginalPrice && currentPrice > 0 && currentOriginalPrice <= currentPrice
        ? null
        : product?.discount ?? null;

  return { currentPrice, currentOriginalPrice, discountPercent };
};

export const resolveSkuAvailability = (product, activeSku, stockAvailableQuantity = null) => {
  const hasSkuList = Array.isArray(product?.skus) && product.skus.length > 0;
  const hasMissingSku = hasSkuList && !activeSku;
  const productStatusState = getProductStatusState(product);
  const skuStatusState = activeSku ? getSkuStatusState(activeSku) : 'MISSING';
  const productUnavailable = productStatusState === 'UNAVAILABLE';
  const productStatusUnknown = productStatusState === 'UNKNOWN';
  const skuUnavailable = Boolean(activeSku && skuStatusState === 'UNAVAILABLE');
  const skuStatusUnknown = Boolean(activeSku && skuStatusState === 'UNKNOWN');

  const rawStock = activeSku?.stock_display ?? product?.stock_display;
  const stockInfo = toStockInfo(
    stockAvailableQuantity !== null && stockAvailableQuantity !== undefined
      ? typeof rawStock === 'object' && rawStock !== null
        ? { ...rawStock, available_qty_snapshot: stockAvailableQuantity }
        : { status: toStockInfo(rawStock).status, available_qty_snapshot: stockAvailableQuantity }
      : rawStock
  );
  const isOutOfStock =
    hasMissingSku ||
    stockInfo.status === 'OUT_OF_STOCK' ||
    (stockInfo.qty !== null &&
      stockInfo.qty <= 0 &&
      stockInfo.status !== 'UNKNOWN' &&
      stockInfo.status !== 'STALE');

  const realSkuId = String(activeSku?.sku_id || activeSku?.id || '').trim();
  const realSkuCode = String(
    activeSku?.sku_code || activeSku?.seller_sku || realSkuId || product?.sku || ''
  ).trim();
  const targetSkuId = hasMissingSku || (hasSkuList && !realSkuId) ? '' : (realSkuId || realSkuCode);

  const canPurchase =
    !productUnavailable &&
    !productStatusUnknown &&
    !hasMissingSku &&
    !skuUnavailable &&
    !skuStatusUnknown &&
    !isOutOfStock &&
    Boolean(targetSkuId);

  let unavailableReason = '';
  if (productUnavailable) {
    unavailableReason = 'Sản phẩm hiện không còn kinh doanh.';
  } else if (productStatusUnknown) {
    unavailableReason = 'Trạng thái sản phẩm chưa xác định, tạm thời không thể mua.';
  } else if (hasMissingSku) {
    unavailableReason = 'Phân loại bạn chọn không tồn tại hoặc không khả dụng.';
  } else if (skuUnavailable) {
    unavailableReason = 'Phân loại này đang tạm ngừng bán.';
  } else if (skuStatusUnknown) {
    unavailableReason = 'Trạng thái phân loại chưa xác định, tạm thời không thể mua.';
  } else if (isOutOfStock) {
    unavailableReason = 'Sản phẩm/phân loại này hiện tạm hết hàng.';
  } else if (!targetSkuId) {
    unavailableReason = 'Không xác định được mã SKU hợp lệ cho sản phẩm này.';
  }

  const maxQuantity =
    stockInfo?.qty != null && Number.isFinite(Number(stockInfo.qty)) && Number(stockInfo.qty) > 0
      ? Math.max(1, Math.min(999, Math.trunc(Number(stockInfo.qty))))
      : 999;

  return {
    canPurchase,
    unavailableReason,
    productStatusState,
    skuStatusState,
    productUnavailable,
    productStatusUnknown,
    hasMissingSku,
    skuUnavailable,
    skuStatusUnknown,
    isOutOfStock,
    stockInfo,
    targetSkuId,
    currentSkuCode: realSkuCode || '—',
    maxQuantity,
  };
};

/**
 * Chuẩn hóa item trả về từ Search Service (GET /products/search)
 * mà không làm rơi product_id, shop_id, category_id, stock_display, status, originalPrice, discount, soldCount.
 */
export const normalizeSearchProductItem = (raw = {}, resolvedImageUrl = '') => {
  const id = String(raw?.product_id || raw?.id || '').trim();
  const safeFallbackUrl = sanitizeMediaUrl(raw?.cover_url || raw?.cover_media?.url);
  const priceObj = raw?.price && typeof raw.price === 'object' ? raw.price : null;
  const price =
    priceObj !== null
      ? Number(priceObj.amount ?? priceObj.sale_price ?? priceObj.base_price ?? 0) || 0
      : Number(raw?.price ?? 0) || 0;
  const rawOriginal =
    priceObj?.base_price ??
    raw?.price_summary?.base_price ??
    raw?.originalPrice ??
    raw?.original_price ??
    null;
  const originalPrice =
    rawOriginal !== null && rawOriginal !== undefined && Number.isFinite(Number(rawOriginal))
      ? Number(rawOriginal)
      : null;
  const discount =
    raw?.discount !== undefined && raw?.discount !== null && Number.isFinite(Number(raw.discount))
      ? Number(raw.discount)
      : originalPrice !== null && originalPrice > price && price > 0
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : null;
  const categoryId = String(
    raw?.primary_category_id ||
      raw?.category_id ||
      (Array.isArray(raw?.category_ids) && raw.category_ids.length > 0 ? raw.category_ids[0] : '') ||
      ''
  ).trim();
  const shopId = String(raw?.shop_id || raw?.shop?.shop_id || raw?.shop?.id || '').trim();
  const soldCount =
    raw?.sales_count ?? raw?.sold_count ?? raw?.soldCount ?? null;

  return {
    id,
    productId: id,
    product_id: id,
    title: raw?.title || raw?.name || '',
    name: raw?.title || raw?.name || '',
    slug: raw?.slug || '',
    brand: raw?.brand || '',
    price,
    originalPrice,
    discount,
    image: resolvedImageUrl || safeFallbackUrl || '',
    coverImage: resolvedImageUrl || safeFallbackUrl || '',
    rating: Number(raw?.rating_avg ?? raw?.rating_summary?.avg ?? raw?.rating ?? 0),
    ratingCount: Number(raw?.rating_count ?? raw?.rating_summary?.count ?? raw?.reviewCount ?? 0),
    reviewCount: Number(raw?.rating_count ?? raw?.rating_summary?.count ?? raw?.reviewCount ?? 0),
    soldCount: soldCount !== null && soldCount !== undefined ? Number(soldCount) || 0 : null,
    shop: raw?.shop || null,
    shop_id: shopId,
    category_id: categoryId,
    primary_category_id: categoryId,
    category_ids: Array.isArray(raw?.category_ids) ? raw.category_ids : (categoryId ? [categoryId] : []),
    status: normalizeEntityStatus(raw?.status || raw?.visibility_status),
    stock_display: raw?.stock_display ?? (raw?.in_stock === false ? { status: 'OUT_OF_STOCK', available_qty_snapshot: 0 } : null),
    isOfficial: Boolean(raw?.isOfficial ?? raw?.shop?.is_official),
    tags: Array.isArray(raw?.tags) ? raw.tags : [],
  };
};
