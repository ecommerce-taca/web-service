import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import {
  MOCK_CATEGORIES,
  MOCK_FLASH_DEALS,
  MOCK_FLASH_SLOTS,
  MOCK_PRODUCTS,
  MOCK_REVIEWS,
  MOCK_SHOPS,
  mockDelay,
} from '../../../lib/mock-data';
import { followingShopStorage, tokenStorage } from '../../../lib/storage';
import {
  normalizeCategory,
  normalizeProductList,
  sanitizeMediaUrl,
} from '../../../../../shared/utils/adapters/product.adapter';
import {
  buildSearchQueryParams,
  isStockUnavailable,
  normalizeCatalogCard,
  normalizePublicShop,
  normalizeRemoteProductDetail,
  normalizeSearchItem,
  normalizeSuggestResponse,
  sanitizeCatalogQueryParams,
} from './catalog-mapper';

const mapMockProductCard = (item) => ({
  ...normalizeProductList([item])[0],
  id: item.id,
  name: item.name,
  slug: item.slug,
  brand: item.brand,
  price: item.price,
  originalPrice: item.original_price,
  discountPercent: item.discount_percent,
  rating: item.rating,
  reviewCount: item.review_count,
  soldCount: item.sold_count,
  stock: item.stock,
  tag: item.tag,
  isOfficial: Boolean(item.is_official),
  shopId: item.shop_id,
  shopName: item.shop_name,
  categoryId: item.category_id,
  image: item.image_url,
  images:
    Array.isArray(item.images) && item.images.length > 0
      ? item.images
      : [item.image_url],
});

const mapMockProductDetail = (item) => {
  const base = mapMockProductCard(item);
  const shop = MOCK_SHOPS[item.shop_id] || Object.values(MOCK_SHOPS)[0];
  return {
    ...base,
    description: item.description || '',
    highlights: Array.isArray(item.highlights) ? item.highlights : [],
    attributeDefinitions: Array.isArray(item.attribute_definitions)
      ? item.attribute_definitions
      : [],
    skus: Array.isArray(item.skus) ? item.skus : [],
    shop,
  };
};

export const catalogApi = {
  getFeaturedProducts: async ({ limit = 12, page = 1, discountedOnly = false } = {}) => {
    if (isMockMode()) {
      await mockDelay(250);
      return MOCK_PRODUCTS.slice(0, limit).map(mapMockProductCard);
    }

    const response = await apiClient.get('/products', {
      params: sanitizeCatalogQueryParams({ size: limit, page, discountedOnly }),
    });
    const payload = unwrapApiResponse(response);
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.products)
          ? payload.products
          : [];
    return items.map(normalizeCatalogCard);
  },

  getCategories: async () => {
    if (isMockMode()) {
      await mockDelay(180);
      return MOCK_CATEGORIES.map((item) => normalizeCategory(item));
    }

    const response = await apiClient.get('/categories');
    const payload = unwrapApiResponse(response);
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.categories)
          ? payload.categories
          : [];
    return items.map((item) => normalizeCategory(item));
  },

  getFlashDeals: async () => {
    if (isMockMode()) {
      await mockDelay(220);
      return {
        slots: MOCK_FLASH_SLOTS,
        activeSlotId: '12:00',
        countdownSeconds: 2 * 3600 + 14 * 60 + 36,
        deals: MOCK_FLASH_DEALS,
      };
    }

    // Real Mode: chỉ hiển thị sản phẩm có giá giảm thật từ BE, không tự chế fixture
    const products = await catalogApi.getFeaturedProducts({ limit: 24, discountedOnly: true });
    const discounted = products
      .filter(
        (p) => Number(p.originalPrice) > Number(p.price) && Number(p.price) > 0
      )
      .map((p) => {
        const discountPct = Math.round(
          ((Number(p.originalPrice) - Number(p.price)) /
            Number(p.originalPrice)) *
            100
        );
        const stockSt = String(p.stockStatus || '').toUpperCase();
        const isOut = isStockUnavailable({
          stock: p.stock,
          stockStatus: stockSt,
        });
        const statusText = isOut
          ? 'Tạm hết hàng'
          : stockSt === 'LOW_STOCK'
            ? Number(p.stock) > 0
              ? `Sắp hết hàng (còn ${p.stock})`
              : 'Sắp hết hàng'
            : stockSt === 'STALE'
              ? 'Tồn kho đang đồng bộ'
              : Number(p.stock) > 0
                ? `Còn ${p.stock} sản phẩm`
                : 'Đang mở bán';
        return {
          id: p.id,
          productId: p.id,
          name: p.name,
          price: p.price,
          originalPrice: p.originalPrice,
          discountLabel: discountPct > 0 ? `-${discountPct}%` : null,
          soldPercent: null,
          statusText,
          soldOut: isOut,
          slot: null,
          image: sanitizeMediaUrl(p.image),
        };
      });

    return {
      slots: [],
      activeSlotId: null,
      countdownSeconds: 0,
      deals: discounted,
    };
  },

  getSearchSuggestions: async (query, { signal } = {}) => {
    const trimmed = String(query || '').trim();
    if (trimmed.length < 2) {
      return { keywords: [], categories: [], topProducts: [] };
    }

    if (isMockMode()) {
      await mockDelay(120);
      const qLower = trimmed.toLowerCase();

      const categories = MOCK_CATEGORIES.filter((cat) =>
        cat.name.toLowerCase().includes(qLower)
      ).slice(0, 3);

      const matched = MOCK_PRODUCTS.filter(
        (p) =>
          p.name.toLowerCase().includes(qLower) ||
          (p.brand && p.brand.toLowerCase().includes(qLower)) ||
          (p.shop_name && p.shop_name.toLowerCase().includes(qLower))
      );

      const keywordSet = new Set([trimmed]);
      matched.slice(0, 4).forEach((p) => {
        const shortPhrase = p.name.split(/\s+/).slice(0, 5).join(' ');
        keywordSet.add(shortPhrase);
      });

      const topProducts = matched.slice(0, 4).map((p) => ({
        id: p.id,
        title: p.name,
        price: p.price,
        thumbnail: p.image_url,
        rating: p.rating,
      }));

      return {
        keywords: Array.from(keywordSet).slice(0, 5),
        categories,
        topProducts,
      };
    }

    // Real BE (search-service SuggestQueryDto): dùng ?prefix=...&limit=... (tối đa 100 ký tự)
    const boundedPrefix = trimmed.slice(0, 100);
    const response = await apiClient.get('/search/suggest', {
      params: { prefix: boundedPrefix, limit: 8 },
      signal,
    });
    const unwrapped = unwrapApiResponse(response);
    const normalized = normalizeSuggestResponse(unwrapped);

    // Hydrate ảnh bìa & giá thật cho PRODUCT suggestions (search-service chỉ trả { text, type, product_id })
    const idsToHydrate = (normalized.topProducts || [])
      .filter((p) => p?.id && (!p.thumbnail || !p.price || p.price <= 0))
      .map((p) => String(p.id));
    if (idsToHydrate.length > 0) {
      try {
        const uniqueIds = Array.from(new Set(idsToHydrate)).slice(0, 10);
        const catalogRes = await apiClient.get('/products', {
          params: sanitizeCatalogQueryParams({
            product_ids: uniqueIds,
            size: uniqueIds.length,
          }),
          signal,
        });
        const hydratedPayload = unwrapApiResponse(catalogRes);
        const hydratedList = Array.isArray(hydratedPayload)
          ? hydratedPayload
          : Array.isArray(hydratedPayload?.items)
            ? hydratedPayload.items
            : [];
        const metaById = new Map();
        for (const item of hydratedList) {
          const pid = item?.product_id || item?.id;
          if (!pid) continue;
          const card = normalizeCatalogCard(item);
          metaById.set(String(pid), {
            thumbnail: card.image || '',
            price: Number(card.price || 0),
          });
        }
        normalized.topProducts = normalized.topProducts.map((p) => {
          const meta = metaById.get(String(p.id));
          if (!meta) return p;
          return {
            ...p,
            thumbnail: p.thumbnail || meta.thumbnail,
            price: p.price > 0 ? p.price : meta.price,
          };
        });
      } catch (err) {
        if (
          err?.name === 'AbortError' ||
          err?.name === 'CanceledError' ||
          err?.code === 'ERR_CANCELED'
        ) {
          throw err;
        }
      }
    }

    return normalized;
  },

  searchProducts: async (params = {}, { signal } = {}) => {
    const {
      q = '',
      category = '',
      brand = '',
      minPrice,
      maxPrice,
      sort = 'relevance',
      page = 1,
      size = 20,
    } = params;

    if (isMockMode()) {
      await mockDelay(220);
      let list = [...MOCK_PRODUCTS];

      const trimmedQ = String(q || '').trim().toLowerCase();
      if (trimmedQ) {
        list = list.filter(
          (p) =>
            p.name.toLowerCase().includes(trimmedQ) ||
            (p.brand && p.brand.toLowerCase().includes(trimmedQ)) ||
            (p.shop_name && p.shop_name.toLowerCase().includes(trimmedQ)) ||
            (p.description && p.description.toLowerCase().includes(trimmedQ))
        );
      }

      if (category && category !== 'all') {
        list = list.filter(
          (p) => p.category_id === category || p.slug.includes(category)
        );
      }

      const brandValue = Array.isArray(brand) ? brand[0] : brand;
      if (brandValue) {
        list = list.filter(
          (p) =>
            String(p.brand || '').toLowerCase() ===
            String(brandValue).toLowerCase()
        );
      }

      if (minPrice !== undefined && minPrice !== null && minPrice !== '') {
        list = list.filter((p) => p.price >= Number(minPrice));
      }
      if (maxPrice !== undefined && maxPrice !== null && maxPrice !== '') {
        list = list.filter((p) => p.price <= Number(maxPrice));
      }

      if (sort === 'rating_desc') {
        list.sort((a, b) => b.rating - a.rating || b.review_count - a.review_count);
      } else if (sort === 'newest') {
        list.reverse();
      } else if (sort === 'price_asc') {
        list.sort((a, b) => a.price - b.price);
      } else if (sort === 'price_desc') {
        list.sort((a, b) => b.price - a.price);
      } else {
        list.sort((a, b) => b.review_count - a.review_count);
      }

      const safePage = Math.max(1, Number(page) || 1);
      const safeSize = Math.max(1, Number(size) || 20);
      const startIndex = (safePage - 1) * safeSize;
      const sliced = list.slice(startIndex, startIndex + safeSize);

      return {
        items: sliced.map(mapMockProductCard),
        total: list.length,
        page: safePage,
        size: safeSize,
      };
    }

    // Real Mode: dùng Search Service khi có bất kỳ tiêu chí lọc/tìm kiếm nào để nhận đủ meta.facets & sort
    const trimmedQ = String(q || '').trim();
    const hasBrand = Boolean(Array.isArray(brand) ? brand[0] : brand);
    const hasCategory = Boolean(category && category !== 'all');
    const hasShopId = Boolean(params.shop_id || params.shopId);
    const hasPrice = Boolean(
      (minPrice !== undefined && minPrice !== null && minPrice !== '') ||
      (maxPrice !== undefined && maxPrice !== null && maxPrice !== '')
    );
    const hasAttributes = Boolean(
      params.attributes &&
        typeof params.attributes === 'object' &&
        Object.values(params.attributes).some((v) => String(v || '').trim())
    );
    const useSearchService = Boolean(
      trimmedQ ||
        hasBrand ||
        hasCategory ||
        hasShopId ||
        hasPrice ||
        hasAttributes ||
        sort === 'rating_desc' ||
        sort === 'relevance' ||
        sort === 'newest' ||
        sort === 'price_asc' ||
        sort === 'price_desc' ||
        !trimmedQ
    );

    if (useSearchService) {
      const searchQuery = buildSearchQueryParams({
        q: trimmedQ,
        category,
        shopId: params.shop_id || params.shopId,
        brand,
        minPrice,
        maxPrice,
        attributes: params.attributes,
        sort,
        page,
        size,
      });
      const response = await apiClient.get('/products/search', {
        params: searchQuery,
        signal,
      });
      const payload = unwrapApiResponse(response);
      const rawItems = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.items)
          ? payload.items
          : [];

      // Batch hydrate private MinIO object keys hoặc domain không hợp lệ trong 1 request duy nhất
      const hydratedUrlById = new Map();
      const idsToResolve = rawItems
        .filter((item) => item?.product_id && !sanitizeMediaUrl(item?.cover_url || ''))
        .map((item) => item.product_id);

      if (idsToResolve.length > 0) {
        try {
          const catalogRes = await apiClient.get('/products', {
            params: sanitizeCatalogQueryParams({
              product_ids: idsToResolve.slice(0, 100),
              size: Math.min(100, idsToResolve.length),
            }),
            signal,
          });
          const hydratedList = unwrapApiResponse(catalogRes);
          if (Array.isArray(hydratedList)) {
            for (const item of hydratedList) {
              const safeUrl = sanitizeMediaUrl(item?.cover_media?.url || '');
              if (item?.product_id && safeUrl) {
                hydratedUrlById.set(String(item.product_id), safeUrl);
              }
            }
          }
        } catch (err) {
          if (
            err?.name === 'AbortError' ||
            err?.name === 'CanceledError' ||
            err?.code === 'ERR_CANCELED'
          ) {
            throw err;
          }
        }
      }

      const items = rawItems.map((raw) =>
        normalizeSearchItem(raw, hydratedUrlById)
      );
      return {
        items,
        total: response?.meta?.total ?? items.length,
        facets: response?.meta?.facets || null,
        page,
        size,
      };
    }

    // Duyệt catalog không từ khóa: dùng whitelist QueryProductsDto trên GET /products
    const catalogQuery = sanitizeCatalogQueryParams({
      category,
      minPrice,
      maxPrice,
      sort,
      page,
      size,
    });
    const response = await apiClient.get('/products', {
      params: catalogQuery,
      signal,
    });
    const payload = unwrapApiResponse(response);
    const rawItems = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : [];
    const items = rawItems.map(normalizeCatalogCard);
    return {
      items,
      total: response?.meta?.total ?? items.length,
      page,
      size,
    };
  },

  getProductDetail: async (productId, options = {}) => {
    if (isMockMode()) {
      await mockDelay(220);
      const found =
        MOCK_PRODUCTS.find(
          (p) =>
            String(p.id) === String(productId) || p.slug === String(productId)
        ) || MOCK_PRODUCTS[0];
      return mapMockProductDetail(found);
    }

    const response = await apiClient.get(`/products/${encodeURIComponent(productId)}`, {
      ...(options?.signal ? { signal: options.signal } : {}),
    });
    const payload = unwrapApiResponse(response);
    return normalizeRemoteProductDetail(payload);
  },

  getProductReviews: async (
    productId,
    { rating, withMedia = false, sort, page = 1, size = 10, signal } = {}
  ) => {
    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeSize = Math.max(1, Math.min(100, Math.trunc(Number(size) || 10)));
    if (isMockMode()) {
      await mockDelay(180);
      const exactMatches = MOCK_REVIEWS.filter(
        (r) => String(r.product_id) === String(productId)
      );
      const basePool = exactMatches.length > 0 ? exactMatches : MOCK_REVIEWS;

      let filtered = [...basePool];
      if (rating) {
        filtered = filtered.filter((r) => Number(r.rating) === Number(rating));
      }
      if (withMedia) {
        filtered = filtered.filter(
          (r) => Array.isArray(r.media) && r.media.length > 0
        );
      }

      const count = basePool.length;
      const avg =
        count > 0
          ? Number(
              (basePool.reduce((sum, r) => sum + r.rating, 0) / count).toFixed(1)
            )
          : 0;
      const start = (safePage - 1) * safeSize;

      return {
        aggregate: { avg, count },
        reviews: filtered.slice(start, start + safeSize),
        total: filtered.length,
        page: safePage,
        size: safeSize,
      };
    }

    const response = await apiClient.get(`/products/${encodeURIComponent(productId)}/reviews`, {
      params: {
        ...(rating ? { rating: Number(rating) } : {}),
        ...(withMedia ? { with_media: true } : {}),
        ...(sort ? { sort } : {}),
        page: safePage,
        size: safeSize,
      },
      ...(signal ? { signal } : {}),
    });
    const payload = unwrapApiResponse(response);
    const rawReviews = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.reviews)
        ? payload.reviews
        : [];

    const reviews = rawReviews.map((r) => ({
      id: String(r.review_id || r.reviewId || r.id || ''),
      author_name:
        r.author?.display_name || r.user?.fullName || 'Khách hàng Taca',
      rating: Number(r.rating || 0),
      variant_label: r.variant_label || r.variantPurchased || '',
      comment: r.comment || '',
      media: Array.isArray(r.media)
        ? r.media
            .map((m) => sanitizeMediaUrl(typeof m === 'string' ? m : m?.url || ''))
            .filter(Boolean)
        : Array.isArray(r.images)
          ? r.images.map((m) => sanitizeMediaUrl(m || '')).filter(Boolean)
          : [],
      is_verified_purchase: Boolean(r.is_verified_purchase),
      seller_reply:
        r.seller_reply?.content ||
        r.sellerReply?.reply ||
        (typeof r.seller_reply === 'string' ? r.seller_reply : null),
      seller_reply_at:
        r.seller_reply?.replied_at ||
        r.seller_reply?.created_at ||
        r.sellerReply?.repliedAt ||
        '',
      created_at: r.created_at || r.createdAt || '',
    }));

    const aggregateSource =
      payload?.aggregate || response?.meta?.ratingSummary || {};

    return {
      aggregate: {
        avg: Number(aggregateSource.avg ?? 0),
        count: Number(
          aggregateSource.count ?? aggregateSource.totalReviews ?? reviews.length
        ),
        distribution:
          aggregateSource.distribution && typeof aggregateSource.distribution === 'object'
            ? aggregateSource.distribution
            : null,
      },
      reviews,
      total: Number(response?.meta?.total ?? aggregateSource.count ?? reviews.length),
      page: Number(response?.meta?.page ?? safePage),
      size: Number(response?.meta?.size ?? safeSize),
    };
  },

  getShopProfile: async (shopId) => {
    if (isMockMode()) {
      await mockDelay(200);
      const found =
        MOCK_SHOPS[shopId] ||
        Object.values(MOCK_SHOPS).find((s) => s.slug === shopId) ||
        Object.values(MOCK_SHOPS)[0];
      const followingIds = await followingShopStorage.getIds();
      const isFollowing = followingIds.includes(found.id);
      return {
        ...found,
        is_following: isFollowing,
        followers_count: found.followers_count + (isFollowing ? 1 : 0),
      };
    }

    let targetShopId = String(shopId || '').trim();
    let response;
    try {
      response = await apiClient.get(`/shops/${encodeURIComponent(targetShopId)}`);
    } catch (err) {
      const status = Number(err?.response?.status ?? err?.status ?? 0);
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetShopId);
      if (!isUuid && (status === 400 || status === 404)) {
        // Giải mã slug -> UUID shop qua Product Catalog khi deep link truyền slug
        const scanRes = await apiClient.get('/products', {
          params: sanitizeCatalogQueryParams({ page: 1, size: 50 }),
        });
        const scanList = unwrapApiResponse(scanRes);
        const candidates = Array.isArray(scanList)
          ? scanList
          : Array.isArray(scanList?.items)
            ? scanList.items
            : [];
        const matched = candidates.find(
          (item) =>
            String(item?.shop?.slug || '').toLowerCase() === targetShopId.toLowerCase() &&
            (item?.shop?.shop_id || item?.shop?.id)
        );
        const resolvedFromSlug = matched?.shop?.shop_id || matched?.shop?.id;
        if (!resolvedFromSlug) throw err;
        targetShopId = String(resolvedFromSlug);
        response = await apiClient.get(`/shops/${encodeURIComponent(targetShopId)}`);
      } else {
        throw err;
      }
    }
    const payload = unwrapApiResponse(response) || {};
    const resolvedShopUuid = String(payload.id || payload.shop_id || targetShopId);
    const needsFollowCheck = payload.is_following === undefined;

    const [liveFollowersCount, isFollowing] = await Promise.all([
      apiClient
        .get(`/shops/${encodeURIComponent(resolvedShopUuid)}/followers/count`)
        .then((countRes) => {
          const countPayload = unwrapApiResponse(countRes);
          const n = Number(countPayload?.follower_count ?? countPayload?.followers_count);
          return Number.isFinite(n) && n >= 0 ? n : null;
        })
        .catch(() => null),
      needsFollowCheck
        ? tokenStorage
            .getAccessToken()
            .then(async (accessToken) => {
              if (!accessToken) return false;
              const targetId = String(payload.id || shopId);
              let page = 1;
              let totalPages = 1;
              const MAX_FOLLOW_CHECK_PAGES = 10;
              do {
                const followRes = await apiClient.get('/users/me/following', {
                  params: { page, size: 100 },
                });
                const followList = unwrapApiResponse(followRes);
                if (!Array.isArray(followList) || followList.length === 0) return false;
                if (
                  followList.some(
                    (entry) => String(entry?.shop_id || entry?.id || '') === targetId
                  )
                ) {
                  return true;
                }
                const reportedPages = Number(followRes?.meta?.total_pages ?? 1);
                totalPages =
                  Number.isFinite(reportedPages) && reportedPages > 0
                    ? Math.min(reportedPages, MAX_FOLLOW_CHECK_PAGES)
                    : 1;
                if (followList.length < 100) return false;
                page += 1;
              } while (page <= totalPages);
              return false;
            })
            .catch(() => false)
        : Promise.resolve(Boolean(payload.is_following)),
    ]);

    const resolvedFollowerPayload =
      liveFollowersCount !== null
        ? { ...payload, follower_count: liveFollowersCount }
        : payload;

    return normalizePublicShop(
      { ...resolvedFollowerPayload, id: resolvedShopUuid },
      { fallbackFollowers: liveFollowersCount ?? 0, isFollowing }
    );
  },

  getShopProductsPage: async (
    shopId,
    { sort = '', categoryId = '', page = 1, size = 20 } = {}
  ) => {
    const safePage = Math.max(1, Number(page) || 1);
    const safeSize = Math.max(1, Math.min(100, Number(size) || 20));
    if (isMockMode()) {
      await mockDelay(220);
      let list = MOCK_PRODUCTS.filter((p) => p.shop_id === shopId);
      if (list.length === 0) {
        list = MOCK_PRODUCTS.slice(0, 4);
      }
      if (categoryId) {
        list = list.filter((p) => String(p.category_id || p.categoryId || '') === String(categoryId));
      }
      if (sort === 'newest') {
        list = [...list].reverse();
      } else if (sort === 'price_asc') {
        list = [...list].sort((a, b) => a.price - b.price);
      } else if (sort === 'price_desc') {
        list = [...list].sort((a, b) => b.price - a.price);
      }
      const start = (safePage - 1) * safeSize;
      return {
        items: list.slice(start, start + safeSize).map(mapMockProductCard),
        total: list.length,
        page: safePage,
        size: safeSize,
      };
    }

    const response = await apiClient.get(`/shops/${encodeURIComponent(shopId)}/products`, {
      params: sanitizeCatalogQueryParams({
        page: safePage,
        size: safeSize,
        sort,
        ...(categoryId ? { category_id: categoryId } : {}),
      }),
    });
    const payload = unwrapApiResponse(response);
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : [];
    const normalized = items.map(normalizeCatalogCard);
    return {
      items: normalized,
      total: Number(response?.meta?.total ?? normalized.length),
      page: Number(response?.meta?.page ?? safePage),
      size: Number(response?.meta?.size ?? safeSize),
    };
  },

  getShopProducts: async (shopId, { sort = '', page = 1, size = 20 } = {}) => {
    const pageResult = await catalogApi.getShopProductsPage(shopId, {
      sort,
      page,
      size,
    });
    return pageResult.items;
  },

  followShop: async (shopId) => {
    if (isMockMode()) {
      await mockDelay(150);
      await followingShopStorage.follow(shopId);
      return { shop_id: shopId, is_following: true };
    }
    const response = await apiClient.post(`/shops/${encodeURIComponent(shopId)}/follow`);
    return unwrapApiResponse(response);
  },

  unfollowShop: async (shopId) => {
    if (isMockMode()) {
      await mockDelay(150);
      await followingShopStorage.unfollow(shopId);
      return { shop_id: shopId, is_following: false };
    }
    const response = await apiClient.delete(`/shops/${encodeURIComponent(shopId)}/follow`);
    return unwrapApiResponse(response);
  },
};
