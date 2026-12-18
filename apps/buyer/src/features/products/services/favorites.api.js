import apiClient from '../../../../../../shared/utils/api-client';

// Backend: GET /users/me/favorites trả tối đa 100/trang (docs auth-user)
const DEFAULT_PAGE_SIZE = 100;

export const favoritesApi = {
  list: ({ page = 1, size = DEFAULT_PAGE_SIZE, signal } = {}) =>
    apiClient.get('/users/me/favorites', {
      params: { page, size },
      ...(signal ? { signal } : {}),
    }),
  add: (productId, { signal } = {}) =>
    apiClient.post(
      '/users/me/favorites',
      { product_id: productId },
      signal ? { signal } : undefined
    ),
  remove: (productId, { signal } = {}) =>
    apiClient.delete(
      `/users/me/favorites/${productId}`,
      signal ? { signal } : undefined
    ),
};

export default favoritesApi;
