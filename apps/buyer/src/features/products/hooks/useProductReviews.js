import { useState, useEffect, useCallback, useRef } from 'react';
import { reviewApi, extractReviewErrorMessage } from '../../account/services/review.api';

/**
 * Custom hook quản lý tải, lọc, sắp xếp và phân trang danh sách đánh giá sản phẩm.
 */
export const useProductReviews = ({ productId, initialRating = 0, initialCount = 0, pageSize = 10 }) => {
  const [reviews, setReviews] = useState([]);
  const [aggregate, setAggregate] = useState({
    avg: Number(initialRating ?? 0),
    count: Number(initialCount ?? 0),
    distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedRating, setSelectedRating] = useState(null);
  const [withMediaOnly, setWithMediaOnly] = useState(false);
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const activeAbortRef = useRef(null);

  const fetchReviews = useCallback(async (externalSignal) => {
    if (!productId) return;
    let signal = externalSignal;
    if (!signal) {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      signal = controller.signal;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await reviewApi.getProductReviews(
        productId,
        {
          rating: selectedRating,
          with_media: withMediaOnly ? true : undefined,
          sort,
          page,
          size: pageSize,
        },
        { signal }
      );
      if (signal?.aborted) return;

      const resData = res?.data || {};
      const reviewList = resData.reviews || [];
      const agg = resData.aggregate || {
        avg: Number(initialRating ?? 0),
        count: reviewList.length,
        distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': reviewList.length },
      };

      setReviews(reviewList);
      setAggregate(agg);
      setTotalCount(res?.meta?.total ?? reviewList.length);
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
        return;
      }
      console.error('Failed to load reviews for product', productId, err);
      setReviews([]);
      setError(extractReviewErrorMessage(err));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [productId, selectedRating, withMediaOnly, sort, page, pageSize, initialRating]);

  useEffect(() => {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    fetchReviews(controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchReviews]);

  const resetFilters = useCallback(() => {
    setSelectedRating(null);
    setWithMediaOnly(false);
    setPage(1);
  }, []);

  const toggleRatingFilter = useCallback((star) => {
    setSelectedRating((prev) => (prev === star ? null : star));
    setPage(1);
  }, []);

  const toggleWithMedia = useCallback(() => {
    setWithMediaOnly((prev) => !prev);
    setPage(1);
  }, []);

  const changeSort = useCallback((nextSort) => {
    setSort(nextSort);
    setPage(1);
  }, []);

  return {
    reviews,
    aggregate,
    loading,
    error,
    selectedRating,
    withMediaOnly,
    sort,
    page,
    totalCount,
    setPage,
    resetFilters,
    toggleRatingFilter,
    toggleWithMedia,
    changeSort,
    refetch: () => fetchReviews(),
  };
};

export default useProductReviews;
