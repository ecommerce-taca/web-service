import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { mockDelay } from '../../../lib/mock-data';
import { appStorage, STORAGE_KEYS } from '../../../lib/storage';
import { normalizeContainsFavorites } from '../../home/services/catalog-mapper';

const readMockFavoriteIds = async () => {
  const ids = await appStorage.getJSON(STORAGE_KEYS.FAVORITES, []);
  return Array.isArray(ids) ? ids.map(String) : [];
};

const writeMockFavoriteIds = async (ids) => {
  const unique = Array.from(new Set(ids.map(String)));
  await appStorage.setJSON(STORAGE_KEYS.FAVORITES, unique);
  return unique;
};

/**
 * Wishlist / Favorites API (TEST-04)
 * Khớp contract Web Buyer:
 * - GET    /users/me/favorites
 * - POST   /users/me/favorites         { product_id }
 * - DELETE /users/me/favorites/{id}
 */
const extractPagedItems = (payload) =>
  Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.items)
        ? payload.items
        : [];

const MAX_FAVORITES_PAGES = 10;

export const favoritesApi = {
  getFavoriteIds: async () => {
    if (isMockMode()) {
      await mockDelay(120);
      return readMockFavoriteIds();
    }

    const ids = [];
    const seen = new Set();
    let page = 1;
    let totalPages = 1;

    do {
      const response = await apiClient.get('/users/me/favorites', {
        params: { page, size: 100 },
      });
      const items = extractPagedItems(unwrapApiResponse(response));
      for (const item of items) {
        const id = String(item?.product_id ?? item?.id ?? '');
        if (id && !seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
      const reportedPages = Number(response?.meta?.total_pages ?? 1);
      totalPages =
        Number.isFinite(reportedPages) && reportedPages > 0
          ? Math.min(reportedPages, MAX_FAVORITES_PAGES)
          : 1;
      if (items.length < 100) break;
      page += 1;
    } while (page <= totalPages);

    return ids;
  },

  addFavorite: async (productId) => {
    const id = String(productId);
    if (isMockMode()) {
      await mockDelay(100);
      const current = await readMockFavoriteIds();
      return writeMockFavoriteIds([...current, id]);
    }

    await apiClient.post('/users/me/favorites', { product_id: id });
    return { product_id: id, liked: true };
  },

  removeFavorite: async (productId) => {
    const id = String(productId);
    if (isMockMode()) {
      await mockDelay(100);
      const current = await readMockFavoriteIds();
      return writeMockFavoriteIds(current.filter((item) => item !== id));
    }

    await apiClient.delete(`/users/me/favorites/${id}`);
    return { product_id: id, liked: false };
  },

  checkFavoriteStatus: async (productIds = []) => {
    const ids = (Array.isArray(productIds) ? productIds : [productIds])
      .map(String)
      .filter(Boolean);
    if (ids.length === 0) return [];

    if (isMockMode()) {
      const current = new Set(await readMockFavoriteIds());
      return ids.filter((id) => current.has(id));
    }

    const response = await apiClient.get('/users/me/favorites/contains', {
      params: { product_ids: ids.join(',') },
    });
    const payload = unwrapApiResponse(response);
    return normalizeContainsFavorites(payload);
  },
};
