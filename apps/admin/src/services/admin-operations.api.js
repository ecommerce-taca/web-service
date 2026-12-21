import apiClient from '../../../../shared/utils/api-client';

export const adminOperationsApi = {
  // A. Users list (user-service)
  getAdminUsers: async (params = {}, options = {}) => {
    const query = {
      page: Number(params.page) || 1,
      size: Number(params.size) || 20,
    };
    if (params.status && params.status !== 'ALL') query.status = params.status;
    if (params.q && params.q.trim()) query.q = params.q.trim();
    return apiClient.get('/admin/users', { params: query, signal: options?.signal });
  },

  // B. Shops list (user-service)
  getAdminShops: async (params = {}, options = {}) => {
    const query = {
      page: Number(params.page) || 1,
      size: Number(params.size) || 20,
    };
    if (params.status && params.status !== 'ALL') query.status = params.status;
    if (params.kyc_status && params.kyc_status !== 'ALL') query.kyc_status = params.kyc_status;
    if (params.q && params.q.trim()) query.q = params.q.trim();
    return apiClient.get('/admin/shops', { params: query, signal: options?.signal });
  },

  // C. Orders list & detail (order-service)
  getAdminOrders: async (params = {}, options = {}) => {
    const query = {
      page: Number(params.page) || 1,
      size: Number(params.size) || 20,
    };
    if (params.status && params.status !== 'ALL') query.status = params.status;
    if (params.q && params.q.trim()) query.q = params.q.trim();
    return apiClient.get('/admin/orders', { params: query, signal: options?.signal });
  },

  getAdminOrderDetail: async (orderId, options = {}) => {
    return apiClient.get(`/admin/orders/${encodeURIComponent(orderId)}`, { signal: options?.signal });
  },

  // D. Shipments list & detail (shipment-service)
  getAdminShipments: async (params = {}, options = {}) => {
    const query = {
      page: Number(params.page) || 1,
      size: Number(params.size) || 20,
    };
    if (params.status && params.status !== 'ALL') query.status = params.status;
    if (params.q && params.q.trim()) query.q = params.q.trim();
    return apiClient.get('/admin/shipments', { params: query, signal: options?.signal });
  },

  getAdminShipmentDetail: async (shipmentId, options = {}) => {
    return apiClient.get(`/admin/shipments/${encodeURIComponent(shipmentId)}`, { signal: options?.signal });
  },

  // E. Reviews list & detail (rating-comment-service)
  getAdminReviews: async (params = {}, options = {}) => {
    const query = {
      page: Number(params.page) || 1,
      size: Number(params.size) || 20,
    };
    if (params.status && params.status !== 'ALL') query.status = params.status;
    if (params.rating && params.rating !== 'ALL') query.rating = params.rating;
    if (params.q && params.q.trim()) query.q = params.q.trim();
    return apiClient.get('/admin/reviews', { params: query, signal: options?.signal });
  },

  getAdminReviewDetail: async (reviewId, options = {}) => {
    return apiClient.get(`/admin/reviews/${encodeURIComponent(reviewId)}`, { signal: options?.signal });
  },
};

export default adminOperationsApi;
