import { formatCurrencyVnd, formatNumberVi } from '../../../../../../shared/utils/format.js';

export const MAX_SEARCH_PRICE = 1_000_000_000_000;

/**
 * Parse a numeric URL/filter price param into a non-negative integer, or undefined if absent/invalid.
 */
export const parsePriceParam = (rawValue) => {
  if (rawValue === undefined || rawValue === null || rawValue === '') return undefined;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.min(MAX_SEARCH_PRICE, Math.trunc(parsed));
};

/**
 * Parse a user-typed price string (may contain thousand separators, spaces, or currency suffix).
 */
export const parsePriceInputText = (rawText) => {
  if (rawText === undefined || rawText === null) return undefined;
  const digitsOnly = String(rawText).replace(/[^\d]/g, '');
  if (!digitsOnly) return undefined;
  const parsed = Number(digitsOnly);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.min(MAX_SEARCH_PRICE, Math.trunc(parsed));
};

/**
 * Validate and normalize a min/max pair. Swaps if minPrice > maxPrice.
 */
export const normalizePriceRange = (rawMin, rawMax) => {
  const minPrice = parsePriceParam(rawMin);
  const maxPrice = parsePriceParam(rawMax);
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    return { minPrice: maxPrice, maxPrice: minPrice, swapped: true };
  }
  return { minPrice, maxPrice, swapped: false };
};

/**
 * Format a numeric value as VND string with Vietnamese thousand separators.
 */
export const formatPriceVnd = (value) => formatCurrencyVnd(value);

/**
 * Format a numeric value for an input field (empty string when unset).
 */
export const formatPriceInputDisplay = (value) => {
  if (value === undefined || value === null || value === '') return '';
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return '';
  return formatNumberVi(Math.trunc(num));
};

/**
 * Build a concise human-readable label for the active price filter pill.
 */
export const formatPriceFilterLabel = (minPrice, maxPrice) => {
  const normalized = normalizePriceRange(minPrice, maxPrice);
  const hasMin = normalized.minPrice !== undefined && normalized.minPrice > 0;
  const hasMax = normalized.maxPrice !== undefined;

  if (hasMin && hasMax) {
    return `${formatCurrencyVnd(normalized.minPrice)} – ${formatCurrencyVnd(normalized.maxPrice)}`;
  }
  if (hasMin) {
    return `Từ ${formatCurrencyVnd(normalized.minPrice)}`;
  }
  if (hasMax) {
    return `Đến ${formatCurrencyVnd(normalized.maxPrice)}`;
  }
  if (normalized.minPrice === 0 && hasMax) {
    return `Đến ${formatCurrencyVnd(normalized.maxPrice)}`;
  }
  return '';
};

/**
 * Compute an appropriate VND slider step based strictly on the actual data span.
 * Scales smoothly from small items (books, accessories) up to high-value electronics.
 */
export const computePriceStep = (span) => {
  const safeSpan = Math.max(0, Number(span) || 0);
  if (safeSpan <= 0) return 1_000;
  if (safeSpan <= 10_000) return 500;
  if (safeSpan <= 50_000) return 1_000;
  if (safeSpan <= 200_000) return 5_000;
  if (safeSpan <= 1_000_000) return 10_000;
  if (safeSpan <= 5_000_000) return 50_000;
  if (safeSpan <= 25_000_000) return 100_000;
  if (safeSpan <= 100_000_000) return 500_000;
  if (safeSpan <= 500_000_000) return 1_000_000;
  return 5_000_000;
};

/**
 * Align raw min/max prices tightly to a clean step without inflating small-price categories.
 */
export const alignBoundsToStep = (rawMin, rawMax) => {
  const cleanMin = Number.isFinite(rawMin) ? Math.max(0, Math.min(MAX_SEARCH_PRICE, rawMin)) : 0;
  const cleanMax = Number.isFinite(rawMax) ? Math.max(0, Math.min(MAX_SEARCH_PRICE, rawMax)) : 0;

  let minCandidate = Math.min(cleanMin, cleanMax);
  let maxCandidate = Math.max(cleanMin, cleanMax);

  if (maxCandidate <= 0) {
    return null;
  }
  if (maxCandidate === minCandidate) {
    minCandidate = 0;
  }

  const step = computePriceStep(maxCandidate - minCandidate);
  const alignedMin = Math.max(0, Math.floor(minCandidate / step) * step);
  let alignedMax = Math.ceil(maxCandidate / step) * step;
  if (alignedMax <= alignedMin) {
    alignedMax = alignedMin + step;
  }

  return {
    min: alignedMin,
    max: Math.min(MAX_SEARCH_PRICE, alignedMax),
    step,
  };
};

const toValidPrice = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(MAX_SEARCH_PRICE, num);
};

/**
 * Extract candidate min/max prices from Search Service facets (price stats object or range buckets).
 */
export const extractPricesFromFacets = (facets) => {
  if (!facets || typeof facets !== 'object') return [];

  const statsObj = facets.price_stats || facets.priceStats || facets.price_range;
  if (statsObj && typeof statsObj === 'object' && !Array.isArray(statsObj)) {
    const min = toValidPrice(statsObj.min ?? statsObj.min_price ?? statsObj.from);
    const max = toValidPrice(statsObj.max ?? statsObj.max_price ?? statsObj.to);
    const vals = [];
    if (min !== null) vals.push(min);
    if (max !== null) vals.push(max);
    if (vals.length > 0) return vals;
  }

  const buckets = Array.isArray(facets.price) ? facets.price : [];
  if (buckets.length === 0) return [];

  const hasCountField = buckets.some((b) => b && b.count !== undefined && b.count !== null);
  const nonEmptyBuckets = buckets.filter((b) => b && Number(b.count) > 0);
  if (hasCountField && nonEmptyBuckets.length === 0) {
    return [];
  }
  const sourceBuckets = nonEmptyBuckets.length > 0 ? nonEmptyBuckets : buckets.filter(Boolean);

  const values = [];
  for (const bucket of sourceBuckets) {
    const fromVal = toValidPrice(bucket.from ?? bucket.min);
    const toVal = toValidPrice(bucket.to ?? bucket.max);
    if (fromVal !== null) values.push(fromVal);
    if (toVal !== null) values.push(toVal);
  }
  return values;
};

/**
 * Extract candidate prices from loaded product items.
 */
export const extractPricesFromProducts = (products) => {
  if (!Array.isArray(products) || products.length === 0) return [];
  const allValues = [];
  for (const product of products) {
    if (!product || typeof product !== 'object') continue;
    const candidates = [
      typeof product.price === 'object' && product.price !== null
        ? product.price.amount ?? product.price.sale_price ?? product.price.base_price
        : product.price,
      product.price_min,
      product.price_max,
      product.price_summary?.min_price,
      product.price_summary?.max_price,
    ];
    for (const candidate of candidates) {
      const valid = toValidPrice(candidate);
      if (valid !== null) allValues.push(valid);
    }
  }
  // Ignore zero-valued placeholders if real positive prices exist
  const positiveValues = allValues.filter((v) => v > 0);
  return positiveValues.length > 0 ? positiveValues : allValues;
};

/**
 * Compute dynamic price bounds strictly from available facets and/or real product data.
 * Returns null if no real price data is present.
 */
export const computeDataPriceBounds = ({ facets = null, products = [], fallbackProducts = [] } = {}) => {
  const facetPrices = extractPricesFromFacets(facets);
  const productPrices = extractPricesFromProducts(products);

  let combined = [];
  let source = null;

  if (facetPrices.length > 0 && productPrices.length > 0) {
    combined = [...facetPrices, ...productPrices];
    source = 'mixed';
  } else if (facetPrices.length > 0) {
    combined = facetPrices;
    source = 'facets';
  } else if (productPrices.length > 0) {
    combined = productPrices;
    source = 'products';
  } else {
    const fallbackPrices = extractPricesFromProducts(fallbackProducts);
    if (fallbackPrices.length > 0) {
      combined = fallbackPrices;
      source = 'catalog';
    }
  }

  if (combined.length === 0) return null;

  const positiveOnly = combined.filter((v) => v > 0);
  const pool = positiveOnly.length > 0 ? positiveOnly : combined;
  const rawMin = Math.min(...pool);
  const rawMax = Math.max(...pool);
  const aligned = alignBoundsToStep(rawMin, rawMax);
  if (!aligned) return null;

  return { ...aligned, source };
};

/**
 * Resolve stable slider bounds by combining the context baseline with any active selected min/max.
 * Ensures the track never shrinks beneath the user's thumb during filtering and never clips active values.
 */
export const resolveEffectivePriceBounds = ({
  baselineBounds = null,
  dataBounds = null,
  selectedMin,
  selectedMax,
} = {}) => {
  const base = baselineBounds || dataBounds;
  const cleanMin = parsePriceParam(selectedMin);
  const cleanMax = parsePriceParam(selectedMax);

  if (!base) {
    if (cleanMin !== undefined && cleanMax !== undefined) {
      const aligned = alignBoundsToStep(cleanMin, cleanMax);
      return aligned ? { ...aligned, source: 'selection' } : null;
    }
    if (cleanMax !== undefined && cleanMax > 0) {
      const aligned = alignBoundsToStep(0, cleanMax);
      return aligned ? { ...aligned, source: 'selection' } : null;
    }
    return null;
  }

  let nextMin = base.min;
  let nextMax = base.max;
  let expanded = false;

  if (cleanMin !== undefined && cleanMin < nextMin) {
    nextMin = cleanMin;
    expanded = true;
  }
  if (cleanMax !== undefined && cleanMax > nextMax) {
    nextMax = cleanMax;
    expanded = true;
  }
  if (cleanMin !== undefined && cleanMin > nextMax) {
    nextMax = cleanMin;
    expanded = true;
  }

  if (!expanded) {
    return base;
  }

  const aligned = alignBoundsToStep(nextMin, nextMax);
  return aligned ? { ...aligned, source: base.source } : base;
};

/**
 * Convert slider thumb positions into API/URL filter params.
 * Leaves bounds open-ended when a thumb rests at the track's outer edge so products outside
 * sampled bounds (when BE doesn't return full facets) aren't accidentally excluded.
 */
export const buildSliderPriceFilterParams = ({ minValue, maxValue, bounds }) => {
  if (!bounds || bounds.max <= bounds.min) {
    return { minPrice: undefined, maxPrice: undefined };
  }
  const normalized = normalizePriceRange(minValue, maxValue);
  const safeMin = normalized.minPrice ?? bounds.min;
  const safeMax = normalized.maxPrice ?? bounds.max;

  const atMinEdge = safeMin <= bounds.min;
  const atMaxEdge = safeMax >= bounds.max;

  if (atMinEdge && atMaxEdge) {
    return { minPrice: undefined, maxPrice: undefined };
  }

  return {
    minPrice: atMinEdge ? undefined : safeMin,
    maxPrice: atMaxEdge ? undefined : safeMax,
  };
};

/**
 * Clamp a numeric value within [bounds.min, bounds.max] for visual thumb placement.
 */
export const clampToBounds = (value, bounds) => {
  if (!bounds) return 0;
  const num = Number(value);
  if (!Number.isFinite(num)) return bounds.min;
  return Math.max(bounds.min, Math.min(bounds.max, num));
};
