import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';

const STORAGE_KEY = 'taca_buyer_submitted_reviews';
export const REVIEW_EDIT_WINDOW_DAYS = 30;
export const REVIEW_COMMENT_MAX_LENGTH = 5000;

const ERROR_MESSAGES = {
  REVIEW_INVALID_INPUT: 'Dữ liệu đánh giá không hợp lệ. Vui lòng kiểm tra lại.',
  REVIEW_MEDIA_INVALID: 'Hình ảnh đính kèm không hợp lệ hoặc chưa sẵn sàng.',
  REVIEW_UNAUTHENTICATED: 'Vui lòng đăng nhập để thực hiện thao tác này.',
  REVIEW_FORBIDDEN: 'Bạn không có quyền thao tác trên đánh giá này.',
  REVIEW_NOT_FOUND: 'Không tìm thấy đánh giá.',
  REVIEW_NOT_ELIGIBLE: 'Bạn chỉ có thể đánh giá sản phẩm thuộc đơn hàng đã giao thành công.',
  REVIEW_ALREADY_EXISTS: 'Bạn đã đánh giá sản phẩm này cho đơn hàng hiện tại.',
  REVIEW_EDIT_EXPIRED: 'Đã quá thời hạn 30 ngày kể từ lúc tạo, không thể chỉnh sửa đánh giá.',
  REVIEW_MEDIA_LIMIT_EXCEEDED: 'Tối đa 6 tệp đính kèm cho mỗi đánh giá.',
  REVIEW_VERSION_CONFLICT: 'Đánh giá đã được cập nhật trước đó. Vui lòng tải lại trang.',
  REVIEW_DEPENDENCY_UNAVAILABLE: 'Hệ thống đang xác minh trạng thái giao hàng. Vui lòng thử lại sau ít phút.',
  REVIEW_INTERNAL_ERROR: 'Hệ thống đánh giá đang gặp sự cố. Vui lòng thử lại sau.',
};

export const extractReviewErrorMessage = (error) => {
  const errObj = error?.response?.data?.error;
  if (errObj?.code && ERROR_MESSAGES[errObj.code]) {
    return ERROR_MESSAGES[errObj.code];
  }
  return getSafeErrorMessage(error, 'Có lỗi xảy ra. Vui lòng thử lại.');
};

const getCurrentUserId = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('taca_user');
    const user = raw ? JSON.parse(raw) : null;
    return user?.id || user?.user_id || user?.sub || null;
  } catch {
    return null;
  }
};

const getStoredSubmittedReviews = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const currentUserId = getCurrentUserId();
    if (!Array.isArray(list)) return [];
    if (!currentUserId) return list.filter((r) => !r.user_id);
    return list.filter((r) => !r.user_id || String(r.user_id) === String(currentUserId));
  } catch (e) {
    console.error('Failed to parse buyer reviews from localStorage', e);
    return [];
  }
};

const saveStoredSubmittedReviews = (reviews) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(reviews));
  } catch (e) {
    console.error('Failed to save buyer reviews to localStorage', e);
  }
};

export const isWithinEditWindow = (createdAt) => {
  if (!createdAt) return false;
  const deadline = new Date(createdAt);
  deadline.setDate(deadline.getDate() + REVIEW_EDIT_WINDOW_DAYS);
  return new Date() <= deadline;
};

// Initial default reviews for mock mode only
const DEFAULT_PRODUCT_REVIEWS = [
  {
    review_id: 'rv-01912fd0',
    product_id: 'PROD_1',
    sku_id: 'sku-01912f33',
    variant_label: 'Titan tự nhiên - 256GB',
    rating: 5,
    comment: 'Máy đẹp, nguyên seal và giao hàng siêu nhanh. Đóng gói rất cẩn thận, mình rất yên tâm khi mua hàng ở Taca.',
    media: [
      { media_id: 'rm-1', url: 'https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=300&auto=format&fit=crop&q=80', type: 'IMAGE', status: 'READY' }
    ],
    author: { display_name: 'Nguyễn M. A', avatar_url: null },
    is_verified_purchase: true,
    seller_reply: null,
    created_at: '2026-08-27T10:00:00Z',
    edited_at: null
  },
  {
    review_id: 'rv-01912fd1',
    product_id: 'PROD_1',
    sku_id: 'sku-01912f34',
    variant_label: 'Titan Đen - 512GB',
    rating: 5,
    comment: 'Chất lượng xuất sắc, đúng chuẩn Apple chính hãng VNA. Sẽ tiếp tục ủng hộ shop.',
    media: [],
    author: { display_name: 'Trần V. B', avatar_url: null },
    is_verified_purchase: true,
    seller_reply: null,
    created_at: '2026-08-26T14:20:00Z',
    edited_at: null
  },
  {
    review_id: 'rv-01912fd2',
    product_id: 'PROD_1',
    sku_id: 'sku-01912f33',
    variant_label: 'Titan Tự Nhiên - 256GB',
    rating: 4,
    comment: 'Sản phẩm tốt, nhân viên tư vấn nhiệt tình. Thời gian giao hàng hơi chậm hơn 1 ngày do mưa.',
    media: [],
    author: { display_name: 'Lê T. C', avatar_url: null },
    is_verified_purchase: true,
    seller_reply: null,
    created_at: '2026-08-25T09:15:00Z',
    edited_at: null
  }
];

export const reviewApi = {
  /**
   * Lấy danh sách đánh giá công khai của sản phẩm: GET /api/v1/products/{productId}/reviews
   * @param {string} productId
   * @param {Object} params - { rating, with_media, page, size, sort }
   * @param {Object} options - { signal }
   */
  getProductReviews: async (productId, params = {}, options = {}) => {
    if (!isMockMode()) {
      const queryParams = {};
      if (params.rating !== undefined && params.rating !== null) queryParams.rating = Number(params.rating);
      if (params.with_media !== undefined) queryParams.with_media = Boolean(params.with_media);
      if (params.page !== undefined) queryParams.page = Number(params.page);
      if (params.size !== undefined) queryParams.size = Math.min(100, Math.max(1, Number(params.size)));
      if (params.sort === 'newest' || params.sort === 'rating_desc') queryParams.sort = params.sort;

      const response = await apiClient.get(`/products/${productId}/reviews`, {
        params: queryParams,
        signal: options.signal,
      });
      const resData = response?.data || {};
      const reviews = Array.isArray(resData.reviews) ? resData.reviews : [];
      const aggregate = resData.aggregate || {
        avg: 0,
        count: 0,
        distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }
      };

      return {
        data: { aggregate, reviews },
        meta: response?.meta || { page: queryParams.page || 1, size: queryParams.size || 20, total: reviews.length, total_pages: 1 }
      };
    }

    // Mock Mode
    const localSubmitted = getStoredSubmittedReviews().filter(r => r.product_id === String(productId));
    let allReviews = [...localSubmitted, ...DEFAULT_PRODUCT_REVIEWS];

    if (params.rating) {
      allReviews = allReviews.filter(r => Number(r.rating) === Number(params.rating));
    }
    if (params.with_media) {
      allReviews = allReviews.filter(r => r.media && r.media.length > 0);
    }
    if (params.sort === 'rating_desc') {
      allReviews.sort((a, b) => b.rating - a.rating || new Date(b.created_at) - new Date(a.created_at));
    } else {
      allReviews.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    const count = allReviews.length;
    const avg = count > 0 ? Math.round((allReviews.reduce((sum, r) => sum + r.rating, 0) / count) * 100) / 100 : 0;
    const distribution = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    allReviews.forEach(r => {
      const star = String(r.rating);
      if (distribution[star] !== undefined) distribution[star] += 1;
    });

    return {
      data: {
        aggregate: { avg, count, distribution },
        reviews: allReviews
      },
      meta: {
        page: params.page || 1,
        size: params.size || 20,
        total: count,
        total_pages: Math.max(1, Math.ceil(count / (params.size || 20)))
      }
    };
  },

  /**
   * Gửi đánh giá sản phẩm đã mua: POST /api/v1/products/{productId}/reviews
   * Contract: { order_id, sku_id, rating, comment?, media_ids? } (forbidNonWhitelisted)
   */
  submitReview: async (productId, reviewData) => {
    const orderId = String(reviewData.order_id || '').trim();
    const skuId = String(reviewData.sku_id || '').trim();
    if (!orderId || !skuId) {
      throw new Error('Thiếu thông tin đơn hàng (order_id) hoặc phân loại sản phẩm (sku_id) hợp lệ để đánh giá.');
    }

    const cleanPayload = {
      order_id: orderId,
      sku_id: skuId,
      rating: Math.min(5, Math.max(1, Math.round(Number(reviewData.rating)))),
    };

    const trimmedComment = typeof reviewData.comment === 'string' ? reviewData.comment.trim() : '';
    if (trimmedComment) {
      cleanPayload.comment = trimmedComment.slice(0, REVIEW_COMMENT_MAX_LENGTH);
    }
    if (Array.isArray(reviewData.media_ids) && reviewData.media_ids.length > 0) {
      cleanPayload.media_ids = reviewData.media_ids.slice(0, 6).map(String);
    }

    const currentUserId = getCurrentUserId();

    if (!isMockMode()) {
      try {
        const response = await apiClient.post(`/products/${productId}/reviews`, cleanPayload);
        const created = response?.data || {};
        const submittedRecord = {
          review_id: created.review_id || `rv-${Date.now()}`,
          user_id: currentUserId,
          product_id: String(created.product_id || productId),
          order_id: cleanPayload.order_id,
          sku_id: String(created.sku_id || cleanPayload.sku_id),
          rating: Number(created.rating ?? cleanPayload.rating),
          comment: created.comment ?? cleanPayload.comment ?? '',
          version: Number(created.version ?? 1),
          status: created.status || 'PUBLISHED',
          is_verified_purchase: Boolean(created.is_verified_purchase ?? true),
          created_at: created.created_at || new Date().toISOString(),
          edited_at: null,
          variant_label: reviewData.variant_label || '',
          product_name: reviewData.product_name || 'Sản phẩm đã mua',
          product_image: reviewData.product_image || '',
          shop_name: reviewData.shop_name || 'Gian hàng Taca',
          author: { display_name: 'Tôi (Đã xác thực)', avatar_url: null },
        };
        const stored = getStoredSubmittedReviews();
        saveStoredSubmittedReviews([submittedRecord, ...stored]);
        return response;
      } catch (err) {
        const errCode = String(err?.response?.data?.error?.code || err?.normalizedError?.code || '').toUpperCase();
        if (err?.response?.status === 409 || errCode === 'REVIEW_ALREADY_EXISTS') {
          // Đồng bộ lại local index khi đơn đã được đánh giá ở thiết bị khác (BE chưa có GET /users/me/reviews)
          const stored = getStoredSubmittedReviews();
          const alreadyTracked = stored.some(
            (r) =>
              String(r.order_id) === String(cleanPayload.order_id) &&
              String(r.product_id) === String(productId) &&
              (!cleanPayload.sku_id || String(r.sku_id) === String(cleanPayload.sku_id))
          );
          if (!alreadyTracked) {
            saveStoredSubmittedReviews([
              {
                review_id: `rv-synced-${Date.now()}`,
                user_id: currentUserId,
                product_id: String(productId),
                order_id: cleanPayload.order_id,
                sku_id: String(cleanPayload.sku_id),
                rating: cleanPayload.rating,
                comment: cleanPayload.comment || '',
                version: 1,
                status: 'PUBLISHED',
                is_verified_purchase: true,
                created_at: new Date().toISOString(),
                edited_at: null,
                variant_label: reviewData.variant_label || '',
                product_name: reviewData.product_name || 'Sản phẩm đã mua',
                product_image: reviewData.product_image || '',
                shop_name: reviewData.shop_name || 'Gian hàng Taca',
                author: { display_name: 'Tôi (Đã xác thực)', avatar_url: null },
              },
              ...stored,
            ]);
          }
          err.isAlreadyReviewed = true;
        }
        throw err;
      }
    }

    // Mock Mode
    const newReview = {
      review_id: `rv-${Date.now()}`,
      user_id: currentUserId,
      product_id: String(productId),
      order_id: cleanPayload.order_id,
      sku_id: cleanPayload.sku_id,
      rating: cleanPayload.rating,
      comment: cleanPayload.comment || '',
      version: 1,
      status: 'PUBLISHED',
      variant_label: reviewData.variant_label || '',
      product_name: reviewData.product_name || 'Sản phẩm đã mua',
      product_image: reviewData.product_image || '',
      shop_name: reviewData.shop_name || 'Gian hàng Taca',
      author: { display_name: 'Tôi (Đã xác thực)', avatar_url: null },
      is_verified_purchase: true,
      created_at: new Date().toISOString(),
      edited_at: null
    };

    const stored = getStoredSubmittedReviews();
    saveStoredSubmittedReviews([newReview, ...stored]);
    return { data: newReview, meta: { request_id: `req-${Date.now()}` } };
  },

  /**
   * Cập nhật đánh giá trong cửa sổ 30 ngày: PATCH /api/v1/reviews/{reviewId}
   * Contract: { version, rating?, comment?, media_ids? }
   */
  updateReview: async (reviewId, reviewData) => {
    const cleanPayload = {
      version: Number(reviewData.version || 1),
    };
    if (reviewData.rating !== undefined) {
      cleanPayload.rating = Math.min(5, Math.max(1, Math.round(Number(reviewData.rating))));
    }
    if (reviewData.comment !== undefined) {
      cleanPayload.comment = String(reviewData.comment).trim().slice(0, REVIEW_COMMENT_MAX_LENGTH);
    }
    if (Array.isArray(reviewData.media_ids)) {
      cleanPayload.media_ids = reviewData.media_ids.slice(0, 6).map(String);
    }

    if (!isMockMode()) {
      const response = await apiClient.patch(`/reviews/${reviewId}`, cleanPayload);
      const updated = response?.data || {};
      const stored = getStoredSubmittedReviews().map((r) =>
        r.review_id === reviewId
          ? {
              ...r,
              rating: updated.rating ?? cleanPayload.rating ?? r.rating,
              comment: updated.comment !== undefined ? updated.comment : (cleanPayload.comment ?? r.comment),
              version: Number(updated.version ?? (r.version || 1) + 1),
              edited_at: updated.edited_at || new Date().toISOString(),
            }
          : r
      );
      saveStoredSubmittedReviews(stored);
      return response;
    }

    // Mock Mode
    const editedAt = new Date().toISOString();
    const stored = getStoredSubmittedReviews().map((r) =>
      r.review_id === reviewId
        ? {
            ...r,
            rating: cleanPayload.rating ?? r.rating,
            comment: cleanPayload.comment !== undefined ? cleanPayload.comment : r.comment,
            version: (r.version || 1) + 1,
            edited_at: editedAt,
          }
        : r
    );
    saveStoredSubmittedReviews(stored);
    return { data: { review_id: reviewId, ...cleanPayload, version: cleanPayload.version + 1, edited_at: editedAt }, meta: { request_id: `req-${Date.now()}` } };
  },

  /**
   * Xóa mềm đánh giá: DELETE /api/v1/reviews/{reviewId}
   * Contract: body { version, reason? }
   */
  deleteReview: async (reviewId, { version, reason } = {}) => {
    const cleanPayload = {
      version: Number(version || 1),
      ...(reason ? { reason: String(reason) } : {}),
    };

    if (!isMockMode()) {
      const response = await apiClient.delete(`/reviews/${reviewId}`, { data: cleanPayload });
      const stored = getStoredSubmittedReviews().filter((r) => r.review_id !== reviewId);
      saveStoredSubmittedReviews(stored);
      return response;
    }

    // Mock Mode
    const stored = getStoredSubmittedReviews().filter((r) => r.review_id !== reviewId);
    saveStoredSubmittedReviews(stored);
    return { data: { review_id: reviewId, status: 'DELETED' }, meta: { request_id: `req-${Date.now()}` } };
  },

  /**
   * Lấy danh sách đánh giá của buyer lưu trữ local / client
   */
  getClientSubmittedReviews: () => {
    return getStoredSubmittedReviews();
  }
};

export default reviewApi;
