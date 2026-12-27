import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MAX_SEARCH_PRICE,
  parsePriceParam,
  parsePriceInputText,
  normalizePriceRange,
  formatPriceFilterLabel,
  computePriceStep,
  alignBoundsToStep,
  computeDataPriceBounds,
  resolveEffectivePriceBounds,
  buildSliderPriceFilterParams,
  clampToBounds,
} from '../apps/buyer/src/features/search/utils/priceRange.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

test('parsePriceParam and parsePriceInputText validate, sanitize, and clamp VND values', () => {
  assert.equal(parsePriceParam(undefined), undefined);
  assert.equal(parsePriceParam(''), undefined);
  assert.equal(parsePriceParam(-100), undefined);
  assert.equal(parsePriceParam('abc'), undefined);
  assert.equal(parsePriceParam('250000.9'), 250000);
  assert.equal(parsePriceParam(MAX_SEARCH_PRICE + 999), MAX_SEARCH_PRICE);

  assert.equal(parsePriceInputText(''), undefined);
  assert.equal(parsePriceInputText('   '), undefined);
  assert.equal(parsePriceInputText('1.250.000 đ'), 1250000);
  assert.equal(parsePriceInputText('500,000'), 500000);
  assert.equal(parsePriceInputText('0'), 0);
});

test('normalizePriceRange swaps inverted min/max cleanly', () => {
  assert.deepEqual(normalizePriceRange(100000, 500000), {
    minPrice: 100000,
    maxPrice: 500000,
    swapped: false,
  });
  assert.deepEqual(normalizePriceRange(5000000, 200000), {
    minPrice: 200000,
    maxPrice: 5000000,
    swapped: true,
  });
  assert.deepEqual(normalizePriceRange(undefined, 300000), {
    minPrice: undefined,
    maxPrice: 300000,
    swapped: false,
  });
});

test('formatPriceFilterLabel formats active price pills accurately in VND', () => {
  assert.equal(formatPriceFilterLabel(undefined, undefined), '');
  assert.equal(formatPriceFilterLabel(0, undefined), '');
  assert.match(formatPriceFilterLabel(100000, 500000), /100\.000.*500\.000/);
  assert.match(formatPriceFilterLabel(250000, undefined), /^Từ\s+250\.000/);
  assert.match(formatPriceFilterLabel(undefined, 150000), /^Đến\s+150\.000/);
  assert.match(formatPriceFilterLabel(0, 150000), /^Đến\s+150\.000/);
});

test('computePriceStep and alignBoundsToStep scale tightly for low-price and high-price categories', () => {
  // Books / accessories: 15.000 - 120.000
  const bookBounds = alignBoundsToStep(15000, 120000);
  assert.equal(bookBounds.step, 5000);
  assert.equal(bookBounds.min, 15000);
  assert.equal(bookBounds.max, 120000);

  // Very cheap accessories: 500 - 5.000
  const cheapBounds = alignBoundsToStep(500, 5000);
  assert.equal(cheapBounds.step, 500);
  assert.equal(cheapBounds.min, 500);
  assert.equal(cheapBounds.max, 5000);

  // Mock catalog electronics: 2.190.000 - 29.490.000
  const elecBounds = alignBoundsToStep(2190000, 29490000);
  assert.equal(elecBounds.step, 500000);
  assert.equal(elecBounds.min, 2000000);
  assert.equal(elecBounds.max, 29500000);

  // Single price point: 250.000
  const singleBounds = alignBoundsToStep(250000, 250000);
  assert.equal(singleBounds.min, 0);
  assert.equal(singleBounds.max, 250000);
  assert.equal(computePriceStep(0), 1000);
});

test('computeDataPriceBounds uses real facets/products and never fabricates hardcoded defaults', () => {
  assert.equal(computeDataPriceBounds({ facets: null, products: [], fallbackProducts: [] }), null);

  // From products only (e.g. GET /products without facets)
  const fromProducts = computeDataPriceBounds({
    products: [{ price: 45000 }, { price: 185000 }, { price: 0 }],
  });
  assert.equal(fromProducts.source, 'products');
  assert.equal(fromProducts.min, 45000);
  assert.equal(fromProducts.max, 185000);

  // From facets.price buckets (ignoring empty buckets)
  const fromFacets = computeDataPriceBounds({
    facets: {
      price: [
        { from: 0, to: 100000, count: 0 },
        { from: 100000, to: 500000, count: 12 },
        { from: 500000, to: 2000000, count: 4 },
      ],
    },
  });
  assert.equal(fromFacets.source, 'facets');
  assert.equal(fromFacets.min, 100000);
  assert.equal(fromFacets.max, 2000000);

  // All-zero-count facets.price buckets must NOT invent fake slider bounds when no products match
  assert.equal(
    computeDataPriceBounds({
      facets: {
        price: [
          { from: 0, to: 5000000, count: 0 },
          { from: 5000000, to: 20000000, count: 0 },
          { from: 20000000, count: 0 },
        ],
      },
      products: [],
    }),
    null
  );

  // From facets.price_stats object if provided by BE
  const fromStats = computeDataPriceBounds({
    facets: {
      price_stats: { min: 25000, max: 350000 },
    },
  });
  assert.equal(fromStats.min, 20000);
  assert.equal(fromStats.max, 350000);
});

test('resolveEffectivePriceBounds keeps baseline stable and expands for manual out-of-range inputs', () => {
  const baseline = { min: 100000, max: 1000000, step: 10000, source: 'products' };
  const narrowedFiltered = { min: 200000, max: 400000, step: 5000, source: 'products' };

  assert.deepEqual(
    resolveEffectivePriceBounds({
      baselineBounds: baseline,
      dataBounds: narrowedFiltered,
      selectedMin: 200000,
      selectedMax: 400000,
    }),
    baseline
  );

  const expanded = resolveEffectivePriceBounds({
    baselineBounds: baseline,
    dataBounds: narrowedFiltered,
    selectedMin: 20000,
    selectedMax: 5000000,
  });
  assert.ok(expanded.min <= 20000);
  assert.ok(expanded.max >= 5000000);

  // Direct URL entry with no baseline or product data yet
  const fromSelection = resolveEffectivePriceBounds({
    baselineBounds: null,
    dataBounds: null,
    selectedMin: 100000,
    selectedMax: 500000,
  });
  assert.equal(fromSelection.source, 'selection');
  assert.equal(fromSelection.min, 100000);
  assert.equal(fromSelection.max, 500000);
});

test('buildSliderPriceFilterParams leaves edges open-ended and clears filter when spanning full bounds', () => {
  const bounds = { min: 100000, max: 1000000, step: 10000 };

  assert.deepEqual(
    buildSliderPriceFilterParams({ minValue: 100000, maxValue: 1000000, bounds }),
    { minPrice: undefined, maxPrice: undefined }
  );
  assert.deepEqual(
    buildSliderPriceFilterParams({ minValue: 250000, maxValue: 1000000, bounds }),
    { minPrice: 250000, maxPrice: undefined }
  );
  assert.deepEqual(
    buildSliderPriceFilterParams({ minValue: 100000, maxValue: 600000, bounds }),
    { minPrice: undefined, maxPrice: 600000 }
  );
  assert.deepEqual(
    buildSliderPriceFilterParams({ minValue: 250000, maxValue: 600000, bounds }),
    { minPrice: 250000, maxPrice: 600000 }
  );
  assert.equal(clampToBounds(50000, bounds), 100000);
  assert.equal(clampToBounds(2000000, bounds), 1000000);
});

test('Buyer filter components replace fixed radio price tiers with accessible dual-range slider', () => {
  const filterSidebar = readRepoFile('apps/buyer/src/features/search/components/FilterSidebar.jsx');
  assert.match(filterSidebar, /<PriceRangeFilter/);
  assert.doesNotMatch(filterSidebar, /Dưới 5 triệu|5 - 15 triệu|Trên 15 triệu|PRICE_RANGES/);

  const priceFilter = readRepoFile('apps/buyer/src/features/search/components/PriceRangeFilter.jsx');
  assert.match(priceFilter, /type="range"/);
  assert.match(priceFilter, /aria-label="Giá tối thiểu"/);
  assert.match(priceFilter, /aria-label="Giá tối đa"/);
  assert.match(priceFilter, /aria-valuetext=/);
  assert.match(priceFilter, /inputMode="numeric"/);
  assert.match(priceFilter, /Tất cả mức giá/);
  assert.match(priceFilter, /Đặt lại/);
  assert.match(priceFilter, /SLIDER_DEBOUNCE_MS/);

  const searchPage = readRepoFile('apps/buyer/src/features/search/pages/SearchPage.jsx');
  assert.doesNotMatch(searchPage, /PRICE_MAP|PRICE_LABELS|under-5m/);
  assert.match(searchPage, /onPriceRangeApply=\{updatePriceRange\}/);
  assert.match(searchPage, /fetchedKey !== requestKey/);

  const categoryPage = readRepoFile('apps/buyer/src/features/products/pages/CategoryLandingPage.jsx');
  assert.doesNotMatch(categoryPage, /PRICE_MAP|PRICE_LABELS|under-5m/);
  assert.match(categoryPage, /onPriceRangeApply=\{updatePriceRange\}/);
});
