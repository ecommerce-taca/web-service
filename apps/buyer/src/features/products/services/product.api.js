import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import { normalizeSearchProductItem } from '../utils/productSelection';

import { CATEGORIES_TREE, PRODUCTS_CATALOG } from './product.mock';

export { CATEGORIES_TREE, PRODUCTS_CATALOG };

// Sort của SortBar → sort của Search Service (docs search §3.1: relevance|newest|price_asc|price_desc|rating_desc)
const SEARCH_SORT_MAP = {
  relevance: 'relevance',
  'price-asc': 'price_asc',
  price_asc: 'price_asc',
  'price-desc': 'price_desc',
  price_desc: 'price_desc',
  newest: 'newest',
  rating_desc: 'rating_desc',
  'rating-desc': 'rating_desc',
};

let categoriesCache = null;
let categoriesCacheTimestamp = 0;
let inFlightCategoriesPromise = null;
const categoryByIdCache = new Map();
const CATEGORIES_CACHE_TTL = 15 * 60 * 1000; // 15 phút

const CATALOG_SORT_MAP = {
  newest: 'newest',
  price_asc: 'price_asc',
  'price-asc': 'price_asc',
  price_desc: 'price_desc',
  'price-desc': 'price_desc',
};

const sanitizeCatalogQueryParams = (params = {}) => {
  const query = {};
  if (params.page !== undefined && params.page !== null) {
    query.page = Math.max(1, Math.trunc(Number(params.page) || 1));
  }
  if (params.size !== undefined && params.size !== null) {
    query.size = Math.max(1, Math.min(100, Math.trunc(Number(params.size) || 20)));
  }
  const categoryId = params.category_id || params.categoryId || (params.category && params.category !== 'all' ? params.category : undefined);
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

export const productApi = {
  /**
   * Tìm kiếm sản phẩm qua Search Service: GET /products/search
   * @param {Object} params - { q, category, brand, minPrice, maxPrice, sort, page, size }
   * @returns {Promise<{data: {items: Array, total: number}}>} cùng shape với getProducts ở mock mode
   */
  searchProducts: async (params = {}, options = {}) => {
    if (isMockMode()) {
      return productApi.getProducts(params, options);
    }
    const MAX_SEARCH_PRICE = 1_000_000_000_000;
    const q = String(params.q || '').trim().slice(0, 200);
    const safeSize = Math.max(1, Math.min(100, Math.trunc(Number(params.size) || 20)));
    const maxAllowedPage = Math.max(1, Math.floor(10000 / safeSize));
    const safePage = Math.max(1, Math.min(maxAllowedPage, Math.trunc(Number(params.page) || 1)));

    const parseBoundedPrice = (val) => {
      if (val === undefined || val === null || val === '') return undefined;
      const n = Number(val);
      if (!Number.isFinite(n)) return undefined;
      return Math.max(0, Math.min(MAX_SEARCH_PRICE, Math.trunc(n)));
    };
    let safeMinPrice = parseBoundedPrice(params.minPrice);
    let safeMaxPrice = parseBoundedPrice(params.maxPrice);
    if (safeMinPrice !== undefined && safeMaxPrice !== undefined && safeMinPrice > safeMaxPrice) {
      [safeMinPrice, safeMaxPrice] = [safeMaxPrice, safeMinPrice];
    }

    const query = {
      q: q || undefined,
      category_id: params.category && params.category !== 'all' ? params.category : undefined,
      brand: params.brand ? String(params.brand).trim().slice(0, 120) : undefined,
      min_price: safeMinPrice,
      max_price: safeMaxPrice,
      // 'popular'/'sales' không có ở Search → relevance khi có từ khoá, newest khi chỉ duyệt
      sort: SEARCH_SORT_MAP[params.sort] || (q ? 'relevance' : 'newest'),
      page: safePage,
      size: safeSize,
      ...(safePage > 1 ? { include_facets: false } : {}),
    };
    if (params.attributes && typeof params.attributes === 'object') {
      Object.entries(params.attributes).forEach(([attrKey, attrVal]) => {
        const cleanKey = String(attrKey || '').trim();
        const cleanVal = String(attrVal || '').trim();
        if (cleanKey && cleanVal) {
          query[`attribute[${cleanKey}]`] = cleanVal;
        }
      });
    }
    const res = await apiClient.get('/products/search', { params: query, signal: options.signal });
    const rawItems = Array.isArray(res?.data) ? res.data : [];

    // Resolve private MinIO object keys via Product Catalog batch hydration (1 request, no N+1)
    const mediaUrlByProductId = new Map();
    const idsToResolve = rawItems
      .filter((p) => p?.product_id && p?.cover_url && !/^(https?:)?\/\//.test(p.cover_url))
      .map((p) => p.product_id);

    if (idsToResolve.length > 0) {
      try {
        const catalogRes = await apiClient.get('/products', {
          params: {
            product_ids: idsToResolve.slice(0, 100).join(','),
            size: Math.min(100, idsToResolve.length),
          },
          signal: options.signal,
        });
        const hydratedList = Array.isArray(catalogRes?.data) ? catalogRes.data : [];
        for (const item of hydratedList) {
          const safeUrl = sanitizeMediaUrl(item?.cover_media?.url);
          if (item?.product_id && safeUrl) {
            mediaUrlByProductId.set(item.product_id, safeUrl);
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError' || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          throw err;
        }
        // Fallback silently if batch media resolution fails; ProductCard renders placeholder
      }
    }

    const items = rawItems.map((p) => {
      const resolvedUrl = mediaUrlByProductId.get(p.product_id);
      return normalizeSearchProductItem(p, resolvedUrl);
    });
    return { data: { items, total: res?.meta?.total ?? items.length }, meta: res?.meta };
  },

  /**
   * Lấy danh sách sản phẩm có bộ lọc, sắp xếp, phân trang và batch hydration
   * @param {Object} params - { q, category_id, category, shop_id, min_price, max_price, rating, sort, page, size, product_ids }
   */
  getProducts: async (params = {}, options = {}) => {
    const signal = options.signal || params.signal;

    // 1. Chế độ LIVE Backend (whitelist đúng 8 params trong QueryProductsDto để tránh 400 forbidNonWhitelisted)
    if (!isMockMode()) {
      const normalizedParams = sanitizeCatalogQueryParams(params);
      return apiClient.get('/products', { params: normalizedParams, signal });
    }

    // 2. Chế độ Mock Catalog (giả lập delay nhẹ 150ms để kiểm tra loading state)
    await new Promise((res, rej) => {
      const timer = setTimeout(res, 150);
      if (signal) {
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          rej(new DOMException('Aborted', 'AbortError'));
        });
      }
    });

    let result = [...PRODUCTS_CATALOG];

    // Batch hydration theo product_ids (nếu có: chuỗi phẩy hoặc mảng)
    if (params.product_ids) {
      const ids = Array.isArray(params.product_ids)
        ? params.product_ids.map(String)
        : String(params.product_ids).split(',').map(s => s.trim());
      result = result.filter(item => ids.includes(String(item.id)));
      return {
        data: {
          items: result,
          total: result.length,
          page: 1,
          size: result.length,
          total_pages: 1
        },
        meta: {
          page: 1,
          size: result.length,
          total: result.length,
          total_pages: 1
        }
      };
    }

    // Lọc theo shop_id
    if (params.shop_id) {
      result = result.filter(item => item.shop?.id === params.shop_id || item.shop_projection?.shop_id === params.shop_id);
    }

    // Lọc theo text search q
    if (params.q) {
      const qLower = params.q.trim().toLowerCase();
      result = result.filter(item => 
        (item.name && item.name.toLowerCase().includes(qLower)) ||
        (item.title && item.title.toLowerCase().includes(qLower)) ||
        (item.brand && item.brand.toLowerCase().includes(qLower)) ||
        (item.description && item.description.toLowerCase().includes(qLower))
      );
    }

    // Lọc theo danh mục (category_id hoặc category)
    const categoryFilter = params.category_id || params.category;
    if (categoryFilter && categoryFilter !== 'all') {
      result = result.filter(item => 
        item.category === categoryFilter || 
        item.primary_category_id === categoryFilter
      );
    }

    // Lọc theo thương hiệu
    if (params.brand) {
      const brands = Array.isArray(params.brand) ? params.brand : [params.brand];
      if (brands.length > 0) {
        result = result.filter(item => brands.some(b => b.toLowerCase() === item.brand?.toLowerCase()));
      }
    }

    // Lọc khoảng giá
    const minP = params.min_price !== undefined ? params.min_price : params.minPrice;
    if (minP !== undefined && minP !== null && minP !== '') {
      result = result.filter(item => item.price >= Number(minP));
    }
    const maxP = params.max_price !== undefined ? params.max_price : params.maxPrice;
    if (maxP !== undefined && maxP !== null && maxP !== '') {
      result = result.filter(item => item.price <= Number(maxP));
    }

    // Lọc rating
    if (params.rating) {
      result = result.filter(item => item.rating >= Number(params.rating));
    }

    // Lọc official store
    if (params.isOfficial || params.is_official) {
      result = result.filter(item => item.isOfficial);
    }

    // Sắp xếp
    const sort = params.sort || 'popular';
    if (sort === 'sales') {
      result.sort((a, b) => b.soldCount - a.soldCount);
    } else if (sort === 'newest') {
      result.sort((a, b) => b.id - a.id);
    } else if (sort === 'price-asc' || sort === 'price_asc') {
      result.sort((a, b) => a.price - b.price);
    } else if (sort === 'price-desc' || sort === 'price_desc') {
      result.sort((a, b) => b.price - a.price);
    } else {
      result.sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0));
    }

    const page = Number(params.page) || 1;
    const size = Number(params.size) || 20;
    const startIndex = (page - 1) * size;
    const paginatedItems = result.slice(startIndex, startIndex + size);
    const totalPages = Math.ceil(result.length / size) || 1;

    return {
      data: {
        items: paginatedItems,
        total: result.length,
        page,
        size,
        total_pages: totalPages,
        totalPages
      },
      meta: {
        page,
        size,
        total: result.length,
        total_pages: totalPages
      }
    };
  },

  /**
   * Lấy chi tiết sản phẩm theo ID
   * @param {string|number} productId
   */
  getProductById: async (productId, options = {}) => {
    const signal = options?.signal;
    if (!isMockMode()) {
      return apiClient.get(`/products/${productId}`, signal ? { signal } : undefined);
    }

    await new Promise((res, rej) => {
      const timer = setTimeout(res, 100);
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timer);
          rej(new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            rej(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      }
    });
    const strId = String(productId);
    const found = PRODUCTS_CATALOG.find(p => String(p.id) === strId || p.slug === strId);
    if (found) {
      return { data: found };
    }
    return { data: PRODUCTS_CATALOG[0] };
  },

  /**
   * Lấy cây danh mục sản phẩm (Tree view, max depth 5)
   */
  getCategories: async (options = {}) => {
    const now = Date.now();
    if (categoriesCache && (now - categoriesCacheTimestamp < CATEGORIES_CACHE_TTL)) {
      return categoriesCache;
    }
    if (!isMockMode()) {
      const signal = options?.signal;
      if (!inFlightCategoriesPromise) {
        // Không gắn signal của caller đầu tiên vào request dùng chung để tránh abort dây chuyền
        inFlightCategoriesPromise = apiClient
          .get('/categories')
          .then((res) => {
            categoriesCache = res;
            categoriesCacheTimestamp = Date.now();
            return res;
          })
          .finally(() => {
            inFlightCategoriesPromise = null;
          });
      }
      if (!signal) {
        return inFlightCategoriesPromise;
      }
      return new Promise((resolve, reject) => {
        if (signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        signal.addEventListener('abort', onAbort, { once: true });
        inFlightCategoriesPromise.then(
          (res) => {
            signal.removeEventListener('abort', onAbort);
            resolve(res);
          },
          (err) => {
            signal.removeEventListener('abort', onAbort);
            reject(err);
          }
        );
      });
    }
    const mockRes = { data: CATEGORIES_TREE };
    categoriesCache = mockRes;
    categoriesCacheTimestamp = now;
    return mockRes;
  },

  /**
   * Lấy chi tiết một danh mục
   * @param {string} categoryId
   */
  getCategoryById: async (categoryId, options = {}) => {
    const cacheKey = String(categoryId || '');
    const cached = categoryByIdCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CATEGORIES_CACHE_TTL) {
      return cached.data;
    }
    if (!isMockMode()) {
      const signal = options?.signal;
      const res = await apiClient.get(`/categories/${categoryId}`, signal ? { signal } : undefined);
      categoryByIdCache.set(cacheKey, { data: res, ts: Date.now() });
      return res;
    }
    const found = CATEGORIES_TREE.find(c => c.id === categoryId || c.slug === categoryId);
    const res = { data: found || CATEGORIES_TREE[0] };
    categoryByIdCache.set(cacheKey, { data: res, ts: Date.now() });
    return res;
  },

  /**
   * Lấy danh sách sản phẩm của một shop (shopId là UUID)
   * @param {string} shopId
   * @param {Object} params
   */
  getShopProducts: async (shopId, params = {}, options = {}) => {
    const signal = options?.signal || params?.signal;
    if (!isMockMode()) {
      return apiClient.get(`/shops/${shopId}/products`, {
        params: sanitizeCatalogQueryParams(params),
        ...(signal ? { signal } : {}),
      });
    }
    return productApi.getProducts({ ...params, shop_id: shopId }, { signal });
  },
};

export default productApi;
