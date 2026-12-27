import PropTypes from 'prop-types';
import { useState, useEffect } from 'react';
import { Star, AlertCircle, Package } from 'lucide-react';
import Modal from '../../../../../../shared/ui-components/src/components/Modal';
import Button from '../../../../../../shared/ui-components/src/components/Button';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import {
  reviewApi,
  extractReviewErrorMessage,
  REVIEW_COMMENT_MAX_LENGTH,
} from '../services/review.api';

const ReviewFormModal = ({ isOpen, onClose, reviewItem, mode = 'create', onSuccess }) => {
  const isEdit = mode === 'edit';
  const [rating, setRating] = useState(5);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [failedImgUrl, setFailedImgUrl] = useState(null);

  useEffect(() => {
    if (isOpen && reviewItem) {
      setRating(Number(reviewItem.rating) || 5);
      setContent(reviewItem.content || reviewItem.comment || '');
      setErrorMsg('');
      setFailedImgUrl(null);
    }
  }, [isOpen, reviewItem]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (content.length > REVIEW_COMMENT_MAX_LENGTH) {
      setErrorMsg(`Nhận xét tối đa ${REVIEW_COMMENT_MAX_LENGTH} ký tự.`);
      return;
    }

    setLoading(true);
    try {
      if (isEdit) {
        const reviewId = reviewItem?.review_id || reviewItem?.id;
        await reviewApi.updateReview(reviewId, {
          version: Number(reviewItem?.version || 1),
          rating,
          comment: content,
        });
        onSuccess && onSuccess('Cập nhật đánh giá thành công!');
      } else {
        const productId = reviewItem?.product_id || reviewItem?.productId;
        const orderId = reviewItem?.order_id || reviewItem?.orderId || '';
        const skuId = reviewItem?.sku_id || reviewItem?.skuId || reviewItem?.sku || '';
        if (!productId || !orderId || !skuId) {
          setErrorMsg('Thiếu thông tin sản phẩm, đơn hàng hoặc phân loại (SKU) để gửi đánh giá.');
          setLoading(false);
          return;
        }
        await reviewApi.submitReview(productId, {
          order_id: orderId,
          sku_id: skuId,
          rating,
          comment: content,
          variant_label: reviewItem?.variant || reviewItem?.variant_name || '',
          product_name: reviewItem?.name || reviewItem?.product_name || '',
          product_image: reviewItem?.image || reviewItem?.product_image || '',
          shop_name: reviewItem?.shop_name || reviewItem?.shop?.name || 'Gian hàng Taca',
        });
        onSuccess && onSuccess('Gửi đánh giá thành công!');
      }
      onClose();
    } catch (error) {
      if (error?.isAlreadyReviewed) {
        onSuccess && onSuccess('Sản phẩm trong đơn này đã được đánh giá trước đó. Đã đồng bộ lại danh sách.');
        onClose();
        return;
      }
      setErrorMsg(extractReviewErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen || !reviewItem) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? 'Chỉnh sửa đánh giá' : 'Đánh giá sản phẩm'}
      size="md"
    >
      <div className="flex gap-4 p-4 bg-gray-50 rounded-lg mb-6">
        {(() => {
          const safeImg = sanitizeMediaUrl(reviewItem.image);
          if (safeImg && failedImgUrl !== safeImg) {
            return (
              <img
                src={safeImg}
                alt={reviewItem.name}
                width={60}
                height={60}
                loading="lazy"
                decoding="async"
                onError={() => setFailedImgUrl(safeImg)}
                className="w-[60px] h-[60px] rounded object-cover border border-gray-200 shrink-0"
              />
            );
          }
          return (
            <div className="w-[60px] h-[60px] rounded bg-slate-100 border border-gray-200 flex items-center justify-center text-slate-400 shrink-0">
              <Package className="w-6 h-6" aria-hidden="true" />
            </div>
          );
        })()}
        <div>
          <h4 className="text-[14px] font-semibold text-taca-text-main m-0 mb-1">{reviewItem.name}</h4>
          {reviewItem.variant && (
            <p className="text-[12px] text-gray-500 m-0">Phân loại hàng: {reviewItem.variant}</p>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[13px] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div>
          <p className="text-[14px] font-semibold text-taca-text-main mb-2">Chất lượng sản phẩm</p>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRating(star)}
                className="p-1 transition-transform hover:scale-110 bg-transparent border-none cursor-pointer flex items-center justify-center"
              >
                <Star
                  className={`w-7 h-7 transition-colors ${
                    star <= rating
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-gray-300'
                  }`}
                />
              </button>
            ))}
            <span className="ml-3 text-[14px] text-gray-500 font-medium">
              {rating === 5 ? 'Tuyệt vời' : rating === 4 ? 'Hài lòng' : rating === 3 ? 'Bình thường' : rating === 2 ? 'Tạm được' : 'Rất tệ'}
            </span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[14px] font-semibold text-taca-text-main m-0">Nhận xét chi tiết (không bắt buộc)</p>
            <span className="text-[12px] text-gray-400">
              {content.length}/{REVIEW_COMMENT_MAX_LENGTH}
            </span>
          </div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Hãy chia sẻ cảm nhận của bạn về sản phẩm này nhé..."
            maxLength={REVIEW_COMMENT_MAX_LENGTH}
            className="w-full h-[120px] p-3 border border-gray-200 rounded-lg outline-none focus:border-taca-primary text-[14px] resize-none"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose} className="!px-6">
            Trở lại
          </Button>
          <Button type="submit" disabled={loading} className="!px-8">
            {loading ? 'Đang gửi...' : isEdit ? 'Lưu thay đổi' : 'Hoàn thành'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

ReviewFormModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  reviewItem: PropTypes.object,
  mode: PropTypes.oneOf(['create', 'edit']),
  onSuccess: PropTypes.func,
};

export default ReviewFormModal;
