import PropTypes from 'prop-types';
import { Star, Check, MessageSquare, Image as ImageIcon } from 'lucide-react';
import { useProductReviews } from '../hooks/useProductReviews';

const ProductReviews = ({ productId, rating, reviewCount }) => {
  const {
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
    refetch,
  } = useProductReviews({
    productId,
    initialRating: rating,
    initialCount: reviewCount,
    pageSize: 10,
  });

  // Compute percentages for distribution
  const totalReviewsForDist = aggregate.count || 1;
  const ratingDistribution = [5, 4, 3, 2, 1].map((stars) => {
    const starCount = aggregate.distribution ? (aggregate.distribution[String(stars)] || 0) : 0;
    const percentage = Math.round((starCount / totalReviewsForDist) * 100);
    return {
      stars,
      count: starCount,
      percentage: Math.min(100, Math.max(0, percentage))
    };
  });

  const displayCount = aggregate.count ?? reviewCount ?? 0;
  const displayAvg = Number(aggregate.avg ?? 0);

  return (
    <div id="product-reviews" className="bg-white p-4 sm:p-6 md:p-8 rounded-card border border-taca-border shadow-brand flex flex-col gap-6 sm:gap-8">
      <div className="flex justify-between items-center border-b border-taca-border pb-4">
        <h2 className="text-[16px] font-bold text-taca-text-main uppercase tracking-wide">
          ĐÁNH GIÁ & NHẬN XÉT ({displayCount})
        </h2>
      </div>

      {/* Overview & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 sm:gap-8 bg-taca-surface p-4 sm:p-6 rounded-card border border-taca-border">
        <div className="flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-8">
          <div className="flex flex-col items-center min-w-[120px] text-center">
            <span className="text-[44px] font-extrabold text-taca-sale leading-none">
              {displayAvg.toFixed(1)}
            </span>
            <div className="flex items-center gap-1 mt-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`w-4 h-4 ${
                    star <= Math.round(displayAvg)
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-300'
                  }`}
                />
              ))}
            </div>
            <span className="text-[12px] text-taca-text-muted mt-2">
              {displayCount > 0 ? `${displayCount} đánh giá đã xác thực` : 'Chưa có đánh giá'}
            </span>
          </div>

          {/* Progress bars */}
          <div className="flex flex-col gap-2 w-full sm:w-[200px]">
            {ratingDistribution.map((item) => (
              <div key={item.stars} className="flex items-center gap-3 text-[12px] font-medium text-taca-text-main">
                <span className="flex items-center gap-1 w-8">
                  <span>{item.stars}</span>
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                </span>
                <div className="flex-1 h-[8px] bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 rounded-full transition-all duration-300"
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
                <span className="w-[36px] text-right text-slate-500">{item.percentage}%</span>
              </div>
            ))}
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col gap-3 lg:items-end">
          <div className="flex items-center justify-between w-full lg:justify-end gap-3">
            <span className="text-[13px] font-bold text-taca-text-main">Lọc đánh giá</span>
            <select
              aria-label="Sắp xếp đánh giá"
              value={sort}
              onChange={(e) => changeSort(e.target.value)}
              className="px-2.5 py-1 border border-slate-200 rounded-lg text-[12px] text-slate-700 bg-white outline-none focus:border-taca-primary cursor-pointer"
            >
              <option value="newest">Mới nhất</option>
              <option value="rating_desc">Đánh giá cao nhất</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button
              type="button"
              onClick={resetFilters}
              aria-pressed={selectedRating === null && !withMediaOnly}
              className={`px-3.5 py-1.5 border text-[13px] rounded-lg transition-colors cursor-pointer ${
                selectedRating === null && !withMediaOnly
                  ? 'border-taca-primary text-taca-primary font-bold bg-taca-primary-light'
                  : 'border-slate-200 text-slate-700 bg-white hover:border-slate-300'
              }`}
            >
              Tất cả
            </button>

            {[5, 4, 3, 2, 1].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => toggleRatingFilter(star)}
                aria-pressed={selectedRating === star}
                className={`px-3 py-1.5 border text-[13px] rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                  selectedRating === star
                    ? 'border-taca-primary text-taca-primary font-bold bg-taca-primary-light'
                    : 'border-slate-200 text-slate-700 bg-white hover:border-slate-300'
                }`}
              >
                <span>{star} sao</span>
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              </button>
            ))}

            <button
              type="button"
              onClick={toggleWithMedia}
              aria-pressed={withMediaOnly}
              className={`px-3 py-1.5 border text-[13px] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
                withMediaOnly
                  ? 'border-taca-primary text-taca-primary font-bold bg-taca-primary-light'
                  : 'border-slate-200 text-slate-700 bg-white hover:border-slate-300'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Có hình ảnh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Review List */}
      <div className="flex flex-col gap-6 pt-2">
        {loading ? (
          <div className="flex flex-col gap-5 py-2 animate-pulse" aria-label="Đang tải đánh giá sản phẩm">
            {[1, 2, 3].map((item) => (
              <div key={item} className="flex flex-col gap-2.5 pb-5 border-b border-slate-100 last:border-0">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-36 bg-slate-200 rounded" />
                  <div className="h-3 w-20 bg-slate-100 rounded" />
                </div>
                <div className="h-3 w-28 bg-slate-100 rounded" />
                <div className="h-4 w-full bg-slate-100 rounded" />
                <div className="h-4 w-2/3 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-8 space-y-2.5 bg-rose-50/50 rounded-xl border border-rose-200">
            <div className="text-[13px] font-semibold text-rose-700">{error}</div>
            <button
              type="button"
              onClick={refetch}
              className="px-4 py-1.5 bg-taca-primary hover:bg-taca-primary-hover text-white text-[12px] font-bold rounded-lg transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : reviews.length > 0 ? (
          reviews.map((review) => (
            <div key={review.review_id || review.id} className="flex flex-col gap-3 pb-6 border-b border-slate-100 last:border-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-[14px] font-bold text-taca-text-main">
                    {review.author?.display_name || 'Khách hàng Taca'}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-3.5 h-3.5 ${
                          star <= review.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {review.created_at && (
                  <span className="text-[12px] text-slate-400">
                    {new Date(review.created_at).toLocaleDateString('vi-VN')}
                  </span>
                )}
              </div>

              <div className="text-[12px] text-taca-text-muted flex items-center gap-2">
                {review.is_verified_purchase && (
                  <span className="text-emerald-600 font-bold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Đã mua hàng
                  </span>
                )}
                {review.variant_label && (
                  <span className="text-slate-500">· Phân loại: {review.variant_label}</span>
                )}
              </div>

              <p className="text-[14px] text-taca-text-main leading-relaxed m-0">
                {review.comment}
              </p>

              {/* Photos */}
              {review.media && review.media.length > 0 && (
                <div className="flex gap-2.5 overflow-x-auto py-1">
                  {review.media.map((item, idx) => {
                    const url = typeof item === 'string' ? item : item.url;
                    return (
                      <div
                        key={idx}
                        className="w-[88px] h-[88px] rounded-lg border border-slate-200 overflow-hidden shrink-0 bg-slate-50"
                      >
                        <img
                          src={url}
                          alt="Review media"
                          width={88}
                          height={88}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-full h-full object-cover hover:scale-105 transition-transform"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Seller reply */}
              {review.seller_reply && (
                <div className="mt-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200/70">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[12px] font-bold text-slate-900 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-taca-primary" />
                      Phản hồi từ người bán
                    </span>
                    {review.seller_reply.replied_at && (
                      <span className="text-[11px] text-slate-400">
                        {new Date(review.seller_reply.replied_at).toLocaleDateString('vi-VN')}
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-slate-600 m-0">
                    {typeof review.seller_reply === 'string' ? review.seller_reply : review.seller_reply.content}
                  </p>
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="text-center py-12 px-4 text-slate-500 bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-3">
            <p className="m-0 text-[14px]">
              {selectedRating || withMediaOnly
                ? 'Chưa có đánh giá nào phù hợp với bộ lọc đã chọn.'
                : 'Sản phẩm này chưa có đánh giá nào.'}
            </p>
            {(selectedRating || withMediaOnly) && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-1.5 rounded-lg border border-taca-border bg-white text-[13px] font-bold text-taca-primary hover:bg-taca-primary-light cursor-pointer transition-colors"
              >
                Xem tất cả đánh giá
              </button>
            )}
          </div>
        )}
      </div>

      {/* Pagination controls if more items */}
      {totalCount > 10 && (
        <div className="flex justify-center items-center gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            className="px-4 py-1.5 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Trang trước
          </button>
          <span className="text-[13px] text-slate-500">Trang {page}</span>
          <button
            type="button"
            disabled={page * 10 >= totalCount}
            onClick={() => setPage(p => p + 1)}
            className="px-4 py-1.5 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Trang sau
          </button>
        </div>
      )}
    </div>
  );
};

ProductReviews.propTypes = {
  productId: PropTypes.string,
  rating: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  reviewCount: PropTypes.oneOfType([PropTypes.string, PropTypes.number])
};

export default ProductReviews;
