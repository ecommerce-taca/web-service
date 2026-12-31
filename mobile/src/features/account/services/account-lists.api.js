import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import {
  MOCK_PRODUCTS,
  MOCK_SHOPS,
  mockDelay,
} from '../../../lib/mock-data';
import {
  appStorage,
  followingShopStorage,
  STORAGE_KEYS,
  tokenStorage,
} from '../../../lib/storage';
import {
  normalizeCatalogCard,
  normalizePublicShop,
  sanitizeCatalogQueryParams,
} from '../../home/services/catalog-mapper';
import { favoritesApi } from '../../products/services/favorites.api';
import {
  buildDeleteReviewBody,
  buildUpdateReviewBody,
} from './account-mapper';

const DEFAULT_MOCK_MY_REVIEWS = [
  {
    review_id: 'rv-mobile-8502',
    product_id: 'prod-keychron-k2-pro',
    product_name: 'Bàn phím cơ Keychron K2 Pro QMK/VIA',
    shop_name: 'Keychron Official VN',
    variant_label: 'Brown Switch · Nhôm đen',
    rating: 5,
    comment: 'Gõ cực êm, kết nối 3 thiết bị mượt mà và giao hàng rất nhanh.',
    version: 1,
    created_at: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
    edited_at: null,
  },
];

const getCurrentScopeUserId = async () => {
  const user = await tokenStorage.getUser();
  return String(user?.user_id || user?.id || user?.sub || '').trim();
};

const readStoredReviews = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, null);
  if (isMockMode()) {
    if (Array.isArray(stored)) return stored;
    await appStorage.setJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, DEFAULT_MOCK_MY_REVIEWS);
    return DEFAULT_MOCK_MY_REVIEWS;
  }
  const currentUserId = await getCurrentScopeUserId();
  if (!currentUserId || !Array.isArray(stored)) {
    return [];
  }
  return stored.filter((item) => String(item?.user_id || '') === currentUserId);
};

const writeStoredReviews = async (list) => {
  if (isMockMode()) {
    await appStorage.setJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, list);
    return list;
  }
  const currentUserId = await getCurrentScopeUserId();
  if (!currentUserId) {
    await appStorage.remove(STORAGE_KEYS.SUBMITTED_REVIEWS);
    return [];
  }
  const scoped = list.map((item) => ({ ...item, user_id: currentUserId }));
  await appStorage.setJSON(STORAGE_KEYS.SUBMITTED_REVIEWS, scoped);
  return scoped;
};

export const MAX_FOLLOWING_PAGES = 10;
export const MAX_FOLLOWING_ITEMS = MAX_FOLLOWING_PAGES * 100;

export const accountListsApi = {
  /**
   * Lấy danh sách sản phẩm yêu thích kèm metadata phân trang (tối đa 1.000 mục).
   */
  getWishlistProductsWithMeta: async () => {
    const favResult = await favoritesApi.getFavoriteIdsWithMeta();
    const favoriteIds = favResult.ids || [];
    if (!favoriteIds.length) {
      return { items: [], truncated: false, total: 0 };
    }

    if (isMockMode()) {
      const idSet = new Set(favoriteIds.map(String));
      const items = MOCK_PRODUCTS.filter((p) => idSet.has(String(p.id))).map((p) => ({
        id: String(p.id),
        name: p.name,
        price: p.price,
        originalPrice: p.original_price,
        discountPercent: p.discount_percent,
        rating: p.rating,
        soldCount: p.sold_count,
        image: p.image_url,
        shopName: p.shop_name,
        tag: p.tag,
      }));
      return { items, truncated: false, total: items.length };
    }

    const allItems = [];
    for (let i = 0; i < favoriteIds.length && i < 1000; i += 100) {
      const chunk = favoriteIds.slice(i, i + 100);
      const res = await apiClient.get('/products', {
        params: sanitizeCatalogQueryParams({
          product_ids: chunk,
          size: chunk.length,
        }),
      });
      const payload = unwrapApiResponse(res);
      const items = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.items)
          ? payload.items
          : [];
      allItems.push(...items);
    }
    const byId = new Map();
    for (const rawItem of allItems) {
      const normalized = normalizeCatalogCard(rawItem);
      if (normalized?.id) {
        byId.set(String(normalized.id), normalized);
      }
    }
    const orderedItems = favoriteIds
      .slice(0, 1000)
      .map((id) => byId.get(String(id)))
      .filter(Boolean);
    const truncated = Boolean(favResult.truncated || favoriteIds.length > 1000);
    return {
      items: orderedItems,
      truncated,
      total: Number(favResult.total || favoriteIds.length),
    };
  },

  /**
   * Lấy danh sách sản phẩm yêu thích đầy đủ thông tin (batch hydrate qua GET /products?product_ids=...)
   */
  getWishlistProducts: async () => {
    const result = await accountListsApi.getWishlistProductsWithMeta();
    return result.items;
  },

  /**
   * Lấy danh sách Shop đang theo dõi kèm metadata phân trang (tối đa 1.000 mục).
   */
  getFollowingShopsWithMeta: async () => {
    if (isMockMode()) {
      await mockDelay(180);
      const ids = await followingShopStorage.getIds();
      const items = ids
        .map((id) => MOCK_SHOPS[id])
        .filter(Boolean)
        .map((s) => ({ ...s, is_following: true }));
      return { items, truncated: false, total: items.length };
    }

    const allEntries = [];
    const seenShopIds = new Set();
    let page = 1;
    let totalPages = 1;
    let total = 0;
    let truncated = false;

    do {
      const response = await apiClient.get('/users/me/following', {
        params: { page, size: 100 },
      });
      const payload = unwrapApiResponse(response);
      const list = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.items)
          ? payload.items
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
      for (const entry of list) {
        const key = String(entry?.shop_id || entry?.id || '');
        if (key && seenShopIds.has(key)) continue;
        if (key) seenShopIds.add(key);
        allEntries.push(entry);
      }
      const reportedTotal = Number(response?.meta?.total ?? 0);
      if (Number.isFinite(reportedTotal) && reportedTotal > total) {
        total = reportedTotal;
      }
      const reportedPages = Number(response?.meta?.total_pages ?? 0);
      const hasValidPages = Number.isFinite(reportedPages) && reportedPages > 0;
      totalPages = hasValidPages
        ? Math.min(reportedPages, MAX_FOLLOWING_PAGES)
        : 1;
      if (hasValidPages && reportedPages > MAX_FOLLOWING_PAGES) {
        truncated = true;
      }
      if (list.length < 100) break;
      page += 1;
    } while (page <= totalPages);

    if (total > allEntries.length && page > MAX_FOLLOWING_PAGES) {
      truncated = true;
    }

    const items = allEntries.map((entry) => ({
      ...normalizePublicShop(
        {
          ...entry,
          id: entry.shop_id || entry.id,
          name: entry.name || entry.shop_name,
          shop_name: entry.shop_name || entry.name,
          follower_count: entry.follower_count ?? entry.followers_count ?? 0,
        },
        { isFollowing: true }
      ),
      followed_at: entry.followed_at || '',
    }));

    return {
      items,
      truncated,
      total: total || items.length,
    };
  },

  /**
   * Lấy danh sách Shop đang theo dõi: GET /users/me/following
   */
  getFollowingShops: async () => {
    const result = await accountListsApi.getFollowingShopsWithMeta();
    return result.items;
  },

  /**
   * Danh sách đánh giá của tôi (đồng bộ từ client storage sau khi gửi; BE hiện hỗ trợ PATCH/DELETE theo review_id)
   */
  getMyReviews: async () => {
    if (isMockMode()) {
      await mockDelay(160);
    }
    return readStoredReviews();
  },

  updateReview: async (reviewId, { version, rating, comment }) => {
    const body = buildUpdateReviewBody({ version, rating, comment });
    const nowIso = new Date().toISOString();

    if (!isMockMode()) {
      try {
        const response = await apiClient.patch(
          `/reviews/${encodeURIComponent(reviewId)}`,
          body
        );
        const updated = unwrapApiResponse(response) || {};
        const current = await readStoredReviews();
        const next = current.map((item) =>
          String(item.review_id) === String(reviewId)
            ? {
                ...item,
                rating: updated.rating ?? body.rating ?? item.rating,
                comment: updated.comment ?? body.comment ?? item.comment,
                version: Number(updated.version ?? body.version + 1),
                edited_at: updated.edited_at || nowIso,
              }
            : item
        );
        await writeStoredReviews(next);
        return updated;
      } catch (err) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        if (err?.response?.status === 404 || errCode === 'REVIEW_NOT_FOUND') {
          const current = await readStoredReviews();
          await writeStoredReviews(
            current.filter((item) => String(item.review_id) !== String(reviewId))
          );
        }
        throw err;
      }
    }

    await mockDelay(220);
    const current = await readStoredReviews();
    const next = current.map((item) =>
      String(item.review_id) === String(reviewId)
        ? {
            ...item,
            rating: body.rating ?? item.rating,
            comment: body.comment ?? item.comment,
            version: body.version + 1,
            edited_at: nowIso,
          }
        : item
    );
    await writeStoredReviews(next);
    return next.find((item) => String(item.review_id) === String(reviewId));
  },

  deleteReview: async (reviewId, { version, reason } = {}) => {
    const body = buildDeleteReviewBody({ version, reason });

    if (!isMockMode()) {
      try {
        await apiClient.delete(`/reviews/${encodeURIComponent(reviewId)}`, {
          data: body,
        });
      } catch (err) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        if (err?.response?.status === 404 || errCode === 'REVIEW_NOT_FOUND') {
          const current = await readStoredReviews();
          await writeStoredReviews(
            current.filter((item) => String(item.review_id) !== String(reviewId))
          );
        }
        throw err;
      }
    } else {
      await mockDelay(200);
    }

    const current = await readStoredReviews();
    await writeStoredReviews(
      current.filter((item) => String(item.review_id) !== String(reviewId))
    );
    return { success: true };
  },
};
