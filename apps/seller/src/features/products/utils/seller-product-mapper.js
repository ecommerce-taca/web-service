import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter.js';

/**
 * Pure mapping and formatting helpers for Seller Products list.
 * Keeps raw API fields intact while normalizing price, status, media, stock, and sold count.
 */

const SELLER_PRODUCT_STATUS_META = {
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
    return sanitizeMediaUrl(spu.cover_media.url || spu.cover_media.public_url) || null;
  }
  if (typeof spu.cover_media === 'string' && spu.cover_media.trim()) {
    return sanitizeMediaUrl(spu.cover_media) || null;
  }
  if (typeof spu.coverImage === 'string' && spu.coverImage.trim()) {
    return sanitizeMediaUrl(spu.coverImage) || null;
  }
  if (typeof spu.image === 'string' && spu.image.trim()) {
    return sanitizeMediaUrl(spu.image) || null;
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

export const getSellerProductId = (spu = {}) => spu?.product_id || spu?.id || spu?.productId || null;

/**
 * Evaluate client-side publish eligibility for a Seller product row.
 * Final authoritative validation (including description and READY cover media) remains on Backend
 * because the list endpoint omits `description` and presigned cover URLs may transiently fail.
 */
export const evaluateSellerProductPublishEligibility = (spu = {}) => {
  const status = String(spu?.status || '').trim().toUpperCase();
  if (status === 'ACTIVE') {
    return {
      eligible: false,
      code: 'ALREADY_ACTIVE',
      reason: 'Sản phẩm đang được mở bán, không cần đăng bán lại.',
    };
  }
  if (status === 'BLOCKED') {
    return {
      eligible: false,
      code: 'PRODUCT_BLOCKED',
      reason: 'Sản phẩm đang bị khóa bởi quản trị viên nên không thể đăng bán.',
    };
  }
  if (status === 'ARCHIVED') {
    return {
      eligible: false,
      code: 'PRODUCT_ARCHIVED',
      reason: 'Sản phẩm đã lưu trữ vĩnh viễn và không thể đăng bán lại.',
    };
  }
  if (status !== 'DRAFT' && status !== 'INACTIVE') {
    return {
      eligible: false,
      code: 'PRODUCT_STATE_INVALID',
      reason: 'Trạng thái sản phẩm hiện tại không cho phép đăng bán.',
    };
  }

  const title = String(spu?.title || spu?.name || '').trim();
  if (!title) {
    return {
      eligible: false,
      code: 'PRODUCT_TITLE_REQUIRED',
      reason: 'Thiếu tên sản phẩm.',
    };
  }

  const hasExplicitPrimaryCategory =
    spu?.primary_category_id !== undefined || spu?.categories !== undefined;
  const primaryCategoryId = spu?.primary_category_id || spu?.categories?.primary_category_id || null;
  if (hasExplicitPrimaryCategory && !primaryCategoryId) {
    return {
      eligible: false,
      code: 'PRODUCT_CATEGORY_REQUIRED',
      reason: 'Chưa gắn danh mục chính.',
    };
  }

  const skuCount = Array.isArray(spu?.skus)
    ? spu.skus.length
    : spu?.sku_count !== undefined && spu?.sku_count !== null
      ? Number(spu.sku_count)
      : null;
  if (skuCount !== null && (!Number.isFinite(skuCount) || skuCount <= 0)) {
    return {
      eligible: false,
      code: 'PRODUCT_SKU_REQUIRED',
      reason: 'Chưa có biến thể SKU nào.',
    };
  }

  const priceInfo = resolveSellerProductPrice(spu);
  if (priceInfo.effectivePrice === null && priceInfo.display === '—') {
    return {
      eligible: false,
      code: 'PRODUCT_PRICE_INVALID',
      reason: 'Chưa có giá bán hợp lệ (phải lớn hơn 0).',
    };
  }

  return { eligible: true, code: null, reason: null };
};

/**
 * Split selected products into eligible and ineligible lists for bulk publishing.
 */
export const partitionBulkPublishSelection = (products = []) => {
  const eligibleItems = [];
  const ineligibleItems = [];
  const seen = new Set();

  for (const product of Array.isArray(products) ? products : []) {
    const productId = getSellerProductId(product);
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);

    const eligibility = evaluateSellerProductPublishEligibility(product);
    const title = String(product?.title || product?.name || productId).trim();

    if (eligibility.eligible) {
      eligibleItems.push(product);
    } else {
      ineligibleItems.push({
        product,
        productId,
        title,
        code: eligibility.code,
        reason: eligibility.reason,
      });
    }
  }

  return { eligibleItems, ineligibleItems };
};

/**
 * Evaluate client-side unpublish eligibility for a Seller product row.
 * Matches Backend POST /seller/products/:productId/unpublish precondition:
 * only ACTIVE products can transition to INACTIVE.
 */
export const evaluateSellerProductUnpublishEligibility = (spu = {}) => {
  const status = String(spu?.status || '').trim().toUpperCase();
  if (status === 'ACTIVE') {
    return { eligible: true, code: null, reason: null };
  }
  if (status === 'INACTIVE') {
    return {
      eligible: false,
      code: 'ALREADY_INACTIVE',
      reason: 'Sản phẩm đang ở trạng thái tạm ẩn.',
    };
  }
  if (status === 'DRAFT') {
    return {
      eligible: false,
      code: 'PRODUCT_DRAFT',
      reason: 'Sản phẩm đang là bản nháp, chưa được đăng bán.',
    };
  }
  if (status === 'BLOCKED') {
    return {
      eligible: false,
      code: 'PRODUCT_BLOCKED',
      reason: 'Sản phẩm đang bị khóa bởi quản trị viên nên không thể tạm ẩn.',
    };
  }
  if (status === 'ARCHIVED') {
    return {
      eligible: false,
      code: 'PRODUCT_ARCHIVED',
      reason: 'Sản phẩm đã lưu trữ vĩnh viễn và không thể tạm ẩn.',
    };
  }
  return {
    eligible: false,
    code: 'PRODUCT_STATE_INVALID',
    reason: 'Trạng thái sản phẩm hiện tại không cho phép tạm ẩn.',
  };
};

/**
 * Split selected products into eligible and ineligible lists for bulk unpublishing.
 */
export const partitionBulkUnpublishSelection = (products = []) => {
  const eligibleItems = [];
  const ineligibleItems = [];
  const seen = new Set();

  for (const product of Array.isArray(products) ? products : []) {
    const productId = getSellerProductId(product);
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);

    const eligibility = evaluateSellerProductUnpublishEligibility(product);
    const title = String(product?.title || product?.name || productId).trim();

    if (eligibility.eligible) {
      eligibleItems.push(product);
    } else {
      ineligibleItems.push({
        product,
        productId,
        title,
        code: eligibility.code,
        reason: eligibility.reason,
      });
    }
  }

  return { eligibleItems, ineligibleItems };
};

/**
 * Resolve sold count for a product. Returns null if no real sold count data is available.
 */
export const resolveSellerProductSoldCount = (spu = {}) => {
  return parseNonNegativeNumber(spu.sold_count ?? spu.sold);
};
