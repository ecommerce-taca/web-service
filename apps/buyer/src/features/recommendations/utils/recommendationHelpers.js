/**
 * Pure helpers & strict schema validators for TACA Recommendation Service.
 * Reference BE: D:\HDV\recommendation-service (app/api/v1/recommendations.py, telemetry.py)
 */

export const VALID_PLACEMENTS = Object.freeze(['HOME', 'PDP', 'CART']);

export const VALID_TELEMETRY_EVENT_TYPES = Object.freeze([
  'IMPRESSION',
  'VIEW_PDP',
  'CLICK',
  'DWELL',
  'ADD_TO_CART',
  'SKIP',
]);

const VALID_PLACEMENT_SET = new Set(VALID_PLACEMENTS);
const VALID_EVENT_TYPE_SET = new Set(VALID_TELEMETRY_EVENT_TYPES);

/**
 * Concise Vietnamese labels mapped from exact BE reason_code literals (app/pipeline/decision.py).
 */
export const REASON_CODE_LABELS = Object.freeze({
  SIMILAR_RECENT_VIEW: 'Tương tự sản phẩm bạn vừa xem',
  FREQUENTLY_BOUGHT_TOGETHER: 'Thường được mua cùng',
  BUDGET_MATCH: 'Phù hợp ngân sách của bạn',
  TRENDING_NOW: 'Đang thịnh hành',
  NEW_DISCOVERY: 'Khám phá mới dành cho bạn',
});

export const MAX_CART_SKUS_PARAM = 20;
export const MAX_RECOMMENDATION_LIMIT = 50;
export const MAX_TELEMETRY_BATCH_SIZE = 50;

export const resolveReasonLabel = (item = {}) => {
  const code = typeof item?.reason_code === 'string' ? item.reason_code.trim().toUpperCase() : '';
  if (code && REASON_CODE_LABELS[code]) {
    return REASON_CODE_LABELS[code];
  }
  const rawLabel = typeof item?.reason_label === 'string' ? item.reason_label.trim() : '';
  return rawLabel && rawLabel.length <= 60 ? rawLabel : '';
};

export const normalizePlacement = (placement) => {
  const normalized = typeof placement === 'string' ? placement.trim().toUpperCase() : '';
  return VALID_PLACEMENT_SET.has(normalized) ? normalized : null;
};

export const buildRecommendationQueryParams = ({
  placement,
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  limit = 12,
  offset = 0,
} = {}) => {
  const pl = normalizePlacement(placement);
  if (!pl) return null;

  const cleanSeedSku = typeof seedSku === 'string' ? seedSku.trim() : String(seedSku ?? '').trim();
  if (pl === 'PDP' && !cleanSeedSku) {
    return null;
  }

  const safeLimit = Math.max(1, Math.min(MAX_RECOMMENDATION_LIMIT, Math.trunc(Number(limit) || 12)));
  const safeOffset = Math.max(0, Math.min(200, Math.trunc(Number(offset) || 0)));

  const params = {
    placement: pl,
    limit: safeLimit,
    offset: safeOffset,
  };

  if (cleanSeedSku) {
    params.seed_sku = cleanSeedSku;
  }

  if (Array.isArray(cartSkus) && cartSkus.length > 0) {
    const uniqueCartSkus = Array.from(
      new Set(
        cartSkus
          .map((s) => String(s ?? '').trim())
          .filter(Boolean)
      )
    ).slice(0, MAX_CART_SKUS_PARAM);
    if (uniqueCartSkus.length > 0) {
      params.cart_skus = uniqueCartSkus.join(',');
    }
  }

  const cleanCategoryId = typeof categoryId === 'string' ? categoryId.trim() : '';
  if (cleanCategoryId) {
    params.category_id = cleanCategoryId;
  }

  return params;
};

const isProductUnavailableForRecommendation = (product) => {
  if (!product) return true;
  const status = typeof product.status === 'string' ? product.status.trim().toUpperCase() : '';
  const unavailableStatuses = new Set([
    'DRAFT',
    'INACTIVE',
    'BLOCKED',
    'ARCHIVED',
    'HIDDEN',
    'DELETED',
    'SUSPENDED',
    'REJECTED',
  ]);
  if (status && unavailableStatuses.has(status)) return true;
  if (status && status !== 'ACTIVE' && status !== 'PUBLISHED') return true;

  const stock = product.stock_display;
  if (typeof stock === 'number' && stock <= 0) return true;
  if (stock && typeof stock === 'object') {
    const stockStatus = String(stock.status || '').trim().toUpperCase();
    if (stockStatus === 'OUT_OF_STOCK') return true;
    const qty = Number(stock.available_qty_snapshot);
    if (Number.isFinite(qty) && qty <= 0 && stockStatus !== 'UNKNOWN' && stockStatus !== 'STALE') {
      return true;
    }
  }
  return false;
};

/**
 * Hydrates recommendation items strictly using authoritative Product Catalog objects.
 * - Never allows recommendation price, rating, image, stock or status to overwrite Catalog data.
 * - Deduplicates by product_id.
 * - Excludes seed/cart products & SKUs.
 * - Preserves BE recommendation order.
 */
export const mergeHydratedRecommendations = ({
  recItems = [],
  catalogProducts = [],
  excludeProductIds = [],
  excludeSkuIds = [],
  limit = 12,
} = {}) => {
  if (!Array.isArray(recItems) || recItems.length === 0) return [];
  if (!Array.isArray(catalogProducts) || catalogProducts.length === 0) return [];

  const excludedProducts = new Set(
    excludeProductIds.map((id) => String(id ?? '').trim()).filter(Boolean)
  );
  const excludedSkus = new Set(
    excludeSkuIds.map((id) => String(id ?? '').trim()).filter(Boolean)
  );

  const catalogById = new Map();
  for (const prod of catalogProducts) {
    const pid = String(prod?.product_id || prod?.id || '').trim();
    if (pid) {
      catalogById.set(pid, prod);
    }
  }

  const seenProducts = new Set();
  const merged = [];
  const safeLimit = Math.max(1, Math.min(MAX_RECOMMENDATION_LIMIT, Math.trunc(Number(limit) || 12)));

  for (let i = 0; i < recItems.length; i += 1) {
    const rec = recItems[i];
    if (!rec || typeof rec !== 'object') continue;

    const productId = String(rec.product_id ?? '').trim();
    const skuId = String(rec.sku_id ?? '').trim();
    if (!productId) continue;
    if (excludedProducts.has(productId) || (skuId && excludedSkus.has(skuId))) continue;
    if (seenProducts.has(productId)) continue;

    const authoritativeProduct = catalogById.get(productId);
    if (!authoritativeProduct) continue;
    if (isProductUnavailableForRecommendation(authoritativeProduct)) continue;

    seenProducts.add(productId);
    const reasonCode =
      typeof rec.reason_code === 'string' && rec.reason_code.trim()
        ? rec.reason_code.trim().toUpperCase()
        : '';

    merged.push({
      ...authoritativeProduct,
      _recMeta: {
        skuId: skuId || productId,
        productId,
        categoryId: String(
          authoritativeProduct.primary_category_id ||
            authoritativeProduct.category_id ||
            rec.category_id ||
            ''
        ),
        shopId: String(
          authoritativeProduct.shop_id ||
            authoritativeProduct.shop?.shop_id ||
            authoritativeProduct.shop?.id ||
            rec.shop_id ||
            ''
        ),
        rankPosition: Number.isFinite(Number(rec.rank)) && Number(rec.rank) > 0
          ? Math.trunc(Number(rec.rank))
          : i + 1,
        reasonCode,
        reasonLabel: resolveReasonLabel(rec),
        sourceChannel: typeof rec.source_channel === 'string' ? rec.source_channel : '',
      },
    });

    if (merged.length >= safeLimit) break;
  }

  return merged;
};

/**
 * Generates a UUID v4 (or safe fallback) for event_id / anonymous device_id.
 */
export const createRecommendationUuid = () => {
  if (typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

/**
 * Strictly validates and shapes a telemetry item to match BE TelemetryEventItem DTO.
 * Drops unsupported fields and rejects invalid event_type or missing required identifiers.
 */
export const sanitizeTelemetryEvent = (raw = {}) => {
  if (!raw || typeof raw !== 'object') return null;

  const eventType = typeof raw.event_type === 'string' ? raw.event_type.trim().toUpperCase() : '';
  if (!VALID_EVENT_TYPE_SET.has(eventType)) return null;

  const rawEventId = typeof raw.event_id === 'string' ? raw.event_id.trim() : '';
  const eventId = rawEventId.length >= 4 && rawEventId.length <= 128
    ? rawEventId
    : createRecommendationUuid();

  const skuId = String(raw.sku_id ?? '').trim().slice(0, 128);
  if (!skuId) return null;

  const event = {
    event_id: eventId,
    event_type: eventType,
    sku_id: skuId,
  };

  const productId = String(raw.product_id ?? '').trim();
  if (productId) event.product_id = productId.slice(0, 128);

  const categoryId = String(raw.category_id ?? '').trim();
  if (categoryId) event.category_id = categoryId.slice(0, 128);

  const shopId = String(raw.shop_id ?? '').trim();
  if (shopId) event.shop_id = shopId.slice(0, 128);

  const placement = normalizePlacement(raw.placement);
  if (placement) event.placement = placement;

  const requestId = String(raw.request_id ?? '').trim();
  if (requestId) event.request_id = requestId.slice(0, 128);

  const rankPos = Number(raw.rank_position);
  if (raw.rank_position !== undefined && raw.rank_position !== null && Number.isFinite(rankPos) && rankPos >= 1) {
    event.rank_position = Math.trunc(rankPos);
  }

  const dwell = Number(raw.dwell_time_sec);
  if (raw.dwell_time_sec !== undefined && raw.dwell_time_sec !== null && Number.isFinite(dwell) && dwell >= 0 && dwell <= 86400) {
    event.dwell_time_sec = Math.round(dwell * 100) / 100;
  }

  if (typeof raw.occurred_at === 'string' && raw.occurred_at.trim()) {
    event.occurred_at = raw.occurred_at.trim();
  } else {
    event.occurred_at = new Date().toISOString();
  }

  return event;
};

/**
 * Bounded deduplication cache to avoid unbounded memory growth on long browsing sessions.
 */
export const createTelemetryDeduper = (maxEntries = 500) => {
  const seen = new Set();
  return {
    checkAndMark(key) {
      if (!key) return true;
      if (seen.has(key)) return false;
      if (seen.size >= maxEntries) {
        const oldest = seen.values().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      seen.add(key);
      return true;
    },
    has(key) {
      return seen.has(key);
    },
    clear() {
      seen.clear();
    },
  };
};

/**
 * Resolves a single unambiguous ACTIVE in-stock SKU for quick add-to-cart in Cart recommendations.
 * Returns null if product has multiple SKUs requiring explicit user selection or is unavailable.
 */
export const resolveSinglePurchasableSku = (product) => {
  if (!product || isProductUnavailableForRecommendation(product)) return null;
  const skus = Array.isArray(product.skus) ? product.skus : [];
  if (skus.length === 0) return null;

  const purchasableSkus = skus.filter((sku) => {
    const skuId = String(sku?.sku_id || sku?.id || '').trim();
    if (!skuId) return false;
    const status = String(sku?.status || '').trim().toUpperCase();
    if (status && status !== 'ACTIVE') return false;
    const stock = sku?.stock_display;
    if (typeof stock === 'number' && stock <= 0) return false;
    if (stock && typeof stock === 'object') {
      const s = String(stock.status || '').trim().toUpperCase();
      if (s === 'OUT_OF_STOCK') return false;
      const qty = Number(stock.available_qty_snapshot);
      if (Number.isFinite(qty) && qty <= 0 && s !== 'UNKNOWN' && s !== 'STALE') return false;
    }
    return true;
  });

  if (purchasableSkus.length !== 1) return null;
  return purchasableSkus[0];
};
