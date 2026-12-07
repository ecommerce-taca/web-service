/**
 * Pure mapping and formatting helpers for Seller Products list.
 * Keeps raw API fields intact while normalizing price, status, media, stock, and sold count.
 */

export const SELLER_PRODUCT_STATUS_META = {
  ACTIVE: { label: 'Đang bán', type: 'active' },
  DRAFT: { label: 'Bản nháp', type: 'pending' },
  INACTIVE: { label: 'Tạm ẩn', type: 'hidden' },
  BLOCKED: { label: 'Bị khóa', type: 'danger' },
  ARCHIVED: { label: 'Đã lưu trữ', type: 'archived' },
};

const parsePositiveNumber = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
};

const parseNonNegativeNumber = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
};

export const formatVndPrice = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '—';
  return `${num.toLocaleString('vi-VN')} ₫`;
};

/**
 * Resolve display price from SPU `skus`, `price_summary` (sale_price -> base_price -> min_price), or `price_range`.
 * Never defaults to 0 when price data is missing.
 */
export const resolveSellerProductPrice = (spu = {}) => {
  if (Array.isArray(spu.skus) && spu.skus.length > 0) {
    const prices = spu.skus
      .map((s) => {
        if (typeof s.price === 'object' && s.price !== null) {
          return parsePositiveNumber(s.price.sale_price ?? s.price.base_price);
        }
        return parsePositiveNumber(
          s.price_override ?? (typeof s.price === 'number' ? s.price : String(s.price || '').replace(/\D/g, ''))
        );
      })
      .filter((p) => p !== null);

    if (prices.length > 0) {
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      return {
        display:
          minP === maxP
            ? formatVndPrice(minP)
            : `${minP.toLocaleString('vi-VN')} – ${maxP.toLocaleString('vi-VN')} ₫`,
        effectivePrice: minP,
        salePrice: minP,
        basePrice: null,
        hasDiscount: false,
      };
    }
  }

  const summary = spu.price_summary;
  if (summary && typeof summary === 'object') {
    const salePrice = parsePositiveNumber(summary.sale_price);
    const basePrice = parsePositiveNumber(summary.base_price);
    const effectivePrice = salePrice ?? basePrice;

    if (effectivePrice !== null) {
      return {
        display: formatVndPrice(effectivePrice),
        effectivePrice,
        salePrice,
        basePrice,
        hasDiscount: Boolean(salePrice !== null && basePrice !== null && salePrice < basePrice),
      };
    }

    const minP = parsePositiveNumber(summary.min_price);
    const maxP = parsePositiveNumber(summary.max_price) ?? minP;
    if (minP !== null) {
      return {
        display:
          minP === maxP
            ? formatVndPrice(minP)
            : `${minP.toLocaleString('vi-VN')} – ${maxP.toLocaleString('vi-VN')} ₫`,
        effectivePrice: minP,
        salePrice: minP,
        basePrice: null,
        hasDiscount: false,
      };
    }
  }

  if (spu.price_range && spu.price_range !== '0 ₫' && spu.price_range !== '0') {
    return {
      display: spu.price_range,
      effectivePrice: null,
      salePrice: null,
      basePrice: null,
      hasDiscount: false,
    };
  }

  return {
    display: '—',
    effectivePrice: null,
    salePrice: null,
    basePrice: null,
    hasDiscount: false,
  };
};

/**
 * Resolve status label and badge type according to Backend ProductStatus enum.
 */
export const resolveSellerProductStatus = (status, isOutOfStock = false) => {
  const normalized = String(status || '').trim().toUpperCase();
  if (normalized === 'INACTIVE' && isOutOfStock) {
    return { label: 'Hết hàng', type: 'out_of_stock', normalized };
  }
  const matched = SELLER_PRODUCT_STATUS_META[normalized];
  if (matched) {
    return { ...matched, normalized };
  }
  return {
    label: normalized || 'Không xác định',
    type: 'default',
    normalized,
  };
};

/**
 * Resolve cover image URL from `cover_media` or fallback fields. Returns null if unavailable.
 */
export const resolveSellerProductMediaUrl = (spu = {}) => {
  if (spu.cover_media && typeof spu.cover_media === 'object') {
    return spu.cover_media.url || spu.cover_media.public_url || null;
  }
  if (typeof spu.cover_media === 'string' && spu.cover_media.trim()) {
    return spu.cover_media.trim();
  }
  if (typeof spu.coverImage === 'string' && spu.coverImage.trim()) {
    return spu.coverImage.trim();
  }
  if (typeof spu.image === 'string' && spu.image.trim()) {
    return spu.image.trim();
  }
  return null;
};

/**
 * Aggregate SKU-level inventory items from Inventory Service into a Map keyed by `product_id`.
 */
export const aggregateInventoryByProduct = (inventoryItems = []) => {
  const map = new Map();
  if (!Array.isArray(inventoryItems)) return map;

  for (const item of inventoryItems) {
    const productId = item?.product_id;
    if (!productId) continue;
    const available = parseNonNegativeNumber(item.available_qty) ?? 0;
    const existing = map.get(productId);
    if (existing) {
      existing.availableQty += available;
      existing.skuCount += 1;
    } else {
      map.set(productId, { availableQty: available, skuCount: 1 });
    }
  }
  return map;
};

/**
 * Resolve available stock for a product. Returns null if no real stock data is available.
 */
export const resolveSellerProductStock = (spu = {}, inventoryByProduct = null) => {
  const directStock = parseNonNegativeNumber(spu.stock_display ?? spu.total_stock);
  if (directStock !== null) return directStock;

  const spuId = spu.product_id || spu.id || spu.productId;
  if (spuId && inventoryByProduct instanceof Map && inventoryByProduct.has(spuId)) {
    return inventoryByProduct.get(spuId).availableQty;
  }
  return null;
};

/**
 * Resolve sold count for a product. Returns null if no real sold count data is available.
 */
export const resolveSellerProductSoldCount = (spu = {}) => {
  return parseNonNegativeNumber(spu.sold_count ?? spu.sold);
};
