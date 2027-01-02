import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Star, Pencil, Trash2, AlertCircle, CheckCircle2, Package } from 'lucide-react';
import {
  reviewApi,
  extractReviewErrorMessage,
  isWithinEditWindow,
} from '../services/review.api';
import { orderApi } from '../services/order.api';
import { useAuth } from '../../auth/hooks/useAuth';
import { Button, ConfirmDialog, useToast } from '@taca/ui-components';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import ReviewFormModal from '../components/ReviewFormModal';

function ReviewProductThumb({ src, alt }) {
  const safeSrc = sanitizeMediaUrl(src);
  const [failedSrc, setFailedSrc] = useState(null);
  if (safeSrc && failedSrc !== safeSrc) {
    return (
      <img
        src={safeSrc}
        alt={alt}
        width={80}
        height={80}
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(safeSrc)}
        className="w-full h-full object-cover"
      />
    );
  }
  return <Package className="w-7 h-7 text-slate-300" aria-hidden="true" />;
}

function ReviewPhotoThumb({ src }) {
  const safeSrc = sanitizeMediaUrl(src);
  const [failedSrc, setFailedSrc] = useState(null);
  if (safeSrc && failedSrc !== safeSrc) {
    return (
      <img
        src={safeSrc}
        alt="Ảnh đánh giá"
        width={60}
        height={60}
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(safeSrc)}
        className="w-[60px] h-[60px] object-cover rounded border border-gray-200"
      />
    );
  }
  return (
    <div className="w-[60px] h-[60px] rounded border border-gray-200 bg-slate-100 flex items-center justify-center text-slate-400">
      <Package className="w-5 h-5" aria-hidden="true" />
    </div>
  );
}

const ReviewsPage = () => {
  const [searchParams] = useSearchParams();
  const targetOrderId = searchParams.get('orderId');
  const { isAuthenticated, openAuthModal } = useAuth();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('pending');
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [selectedReview, setSelectedReview] = useState(null);
  const [modalMode, setModalMode] = useState('create');
  const [deleteTargetReview, setDeleteTargetReview] = useState(null);
  const [deletingReview, setDeletingReview] = useState(false);
  const deletingRef = useRef(false);
  const fetchAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      fetchAbortRef.current?.abort();
    };
  }, []);

  const fetchReviews = useCallback(async (tab) => {
    fetchAbortRef.current?.abort();
    if (!isAuthenticated) {
      setReviews([]);
      setError('');
      return;
    }

    const controller = new AbortController();
    fetchAbortRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const submittedReviews = await reviewApi.getMyReviews({ signal: controller.signal });
      if (!isMountedRef.current || controller.signal.aborted) return;

      if (tab === 'pending') {
        const ordersRes = await orderApi.getOrders(
          { status: 'DELIVERED', size: 100 },
          { signal: controller.signal }
        );
        if (!isMountedRef.current || controller.signal.aborted) return;
        const allOrders = ordersRes?.data?.data || [];
        const deliveredOrders = allOrders.filter(
          (o) => o.status === 'DELIVERED' || o.status === 'COMPLETED'
        );

        // Live GET /orders trả summary DTO không kèm items[] → nạp chi tiết đơn (ưu tiên targetOrderId)
        const prioritizedOrders = [...deliveredOrders].sort((a, b) => {
          if (!targetOrderId) return 0;
          const aMatch = String(a.id || a.order_id) === String(targetOrderId) ? 0 : 1;
          const bMatch = String(b.id || b.order_id) === String(targetOrderId) ? 0 : 1;
          return aMatch - bMatch;
        });

        const hydratedOrders = [];
        const MAX_DETAIL_ORDERS = 12;
        const CONCURRENCY = 4;
        const toProcess = prioritizedOrders.slice(0, MAX_DETAIL_ORDERS);

        for (let offset = 0; offset < toProcess.length; offset += CONCURRENCY) {
          if (!isMountedRef.current || controller.signal.aborted) return;
          const slice = toProcess.slice(offset, offset + CONCURRENCY);
          const batchResults = await Promise.all(
            slice.map(async (order) => {
              const existingItems = order.order_items || order.items;
              if (Array.isArray(existingItems) && existingItems.length > 0) {
                return order;
              }
              const orderId = order.id || order.order_id;
              if (!orderId) return order;
              try {
                const detailRes = await orderApi.getOrderDetail(orderId, {
                  signal: controller.signal,
                });
                const detail = detailRes?.data?.data || detailRes?.data || null;
                if (!detail) return order;
                return {
                  ...order,
                  ...detail,
                  items: detail.items || detail.order_items || [],
                  order_items: detail.order_items || detail.items || [],
                };
              } catch (detailErr) {
                if (isCancellation(detailErr) || controller.signal.aborted) {
                  throw detailErr;
                }
                return order;
              }
            })
          );
          hydratedOrders.push(...batchResults);
        }
        if (!isMountedRef.current || controller.signal.aborted) return;

        const pendingItems = [];
        hydratedOrders.forEach((order) => {
          const items = order.order_items || order.items || [];
          items.forEach((item, index) => {
            const orderId = order.id || order.order_id || '';
            const productId = item.product_id || item.productId || '';
            const skuId = item.sku_id || item.skuId || item.sku || '';

            const isAlreadyReviewed = submittedReviews.some((r) => {
              if (String(r.order_id) !== String(orderId) || String(r.product_id) !== String(productId)) {
                return false;
              }
              if (skuId && r.sku_id) {
                return String(r.sku_id) === String(skuId);
              }
              return true;
            });

            if (!isAlreadyReviewed) {
              pendingItems.push({
                id: `${orderId}_${skuId || index}_${index}`,
                order_id: orderId,
                order_number: order.order_number,
                product_id: productId,
                sku_id: skuId,
                name: item.product_name || item.title_snapshot || item.name || item.title || 'Sản phẩm đã mua',
                image: item.product_image || item.thumbnail_url || item.image || '',
                variant: item.variant_name || item.variant_snapshot || item.variant || '',
                shop_name: order.shop?.name || order.shop_name || 'Gian hàng Taca',
                order_date: order.created_at || order.placed_at,
                canReview: Boolean(orderId && productId && skuId),
              });
            }
          });
        });
        if (targetOrderId) {
          pendingItems.sort((a, b) => {
            const aMatch = String(a.order_id) === String(targetOrderId) ? 0 : 1;
            const bMatch = String(b.order_id) === String(targetOrderId) ? 0 : 1;
            return aMatch - bMatch;
          });
        }
        setReviews(pendingItems);
      } else {
        const completedList = submittedReviews.map((r) => ({
          id: r.review_id,
          review_id: r.review_id,
          product_id: r.product_id,
          order_id: r.order_id,
          sku_id: r.sku_id,
          version: Number(r.version || 1),
          name: r.product_name || 'Sản phẩm đã đánh giá',
          image: r.product_image || '',
          variant: r.variant_label || '',
          shop_name: r.shop_name || 'Taca Mall',
          rating: r.rating || 5,
          content: r.comment || '',
          images: (r.media || []).map((m) => (typeof m === 'string' ? m : m.url)),
          created_at: r.created_at,
          edited_at: r.edited_at || null,
          canEdit: isWithinEditWindow(r.created_at),
          seller_reply: r.seller_reply
            ? typeof r.seller_reply === 'string'
              ? r.seller_reply
              : r.seller_reply.content
            : null,
        }));
        setReviews(completedList);
      }
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      setReviews([]);
      setError(extractReviewErrorMessage(err));
    } finally {
      if (isMountedRef.current && fetchAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [isAuthenticated, targetOrderId]);

  useEffect(() => {
    fetchReviews(activeTab);
  }, [activeTab, fetchReviews]);

  const handleConfirmDelete = async () => {
    if (!deleteTargetReview || deletingRef.current) return;
    const targetReview = deleteTargetReview;
    deletingRef.current = true;
    setDeletingReview(true);
    try {
      await reviewApi.deleteReview(targetReview.id, { version: targetReview.version });
      if (!isMountedRef.current) return;
      setDeleteTargetReview(null);
      toast.success('Đã xóa đánh giá.');
      await fetchReviews(activeTab);
    } catch (err) {
      if (!isMountedRef.current) return;
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể xóa đánh giá. Vui lòng thử lại.'));
      }
    } finally {
      deletingRef.current = false;
      if (isMountedRef.current) {
        setDeletingReview(false);
      }
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-white p-8 text-center gap-4">
        <p className="text-[15px] font-medium text-taca-text-main m-0">
          Vui lòng đăng nhập để xem và quản lý đánh giá của bạn.
        </p>
        <Button onClick={openAuthModal} className="!px-6">
          Đăng nhập
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="p-4 sm:p-6 md:p-8 flex-1">
        <h1 className="text-[20px] font-bold text-taca-text-main mb-6">Đánh giá của tôi</h1>

        {/* Tabs */}
        <div className="flex gap-6 border-b border-taca-border mb-6">
          {[
            { id: 'pending', label: 'Chưa đánh giá' },
            { id: 'completed', label: 'Đã đánh giá' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setFeedbackMessage('');
                if (!deletingReview) {
                  setDeleteTargetReview(null);
                }
              }}
              className={`pb-3 text-[14px] font-semibold cursor-pointer border-b-2 transition-colors bg-transparent ${
                activeTab === tab.id
                  ? 'border-taca-primary text-taca-primary'
                  : 'border-transparent text-taca-text-muted hover:text-taca-text-main'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {feedbackMessage && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[13px] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackMessage}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[13px] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchReviews(activeTab)}
              className="px-3 py-1 bg-taca-primary text-white text-[12px] font-bold rounded-lg cursor-pointer shrink-0"
            >
              Thử lại
            </button>
          </div>
        )}

        <div className="flex flex-col gap-4">
          {loading ? (
            <div className="flex flex-col gap-4 animate-pulse" aria-label="Đang tải danh sách đánh giá">
              {[1, 2, 3].map((item) => (
                <div key={item} className="bg-white p-6 border border-gray-200 rounded-xl flex gap-4">
                  <div className="w-[80px] h-[80px] bg-slate-200 rounded-lg shrink-0" />
                  <div className="flex-1 space-y-2.5">
                    <div className="h-4 w-2/3 bg-slate-200 rounded" />
                    <div className="h-3 w-1/3 bg-slate-100 rounded" />
                    <div className="h-3 w-1/4 bg-slate-100 rounded" />
                  </div>
                  <div className="w-24 h-9 bg-slate-200 rounded-lg shrink-0" />
                </div>
              ))}
            </div>
          ) : reviews.length > 0 ? (
            reviews.map((review) => {
              const isHighlighted =
                activeTab === 'pending' &&
                targetOrderId &&
                String(review.order_id) === String(targetOrderId);
              return (
              <div
                key={review.id}
                className={`bg-white p-6 border rounded-xl hover:shadow-sm transition-shadow ${
                  isHighlighted ? 'border-taca-primary ring-2 ring-taca-primary/15' : 'border-gray-200'
                }`}
              >
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="w-[80px] h-[80px] bg-gray-50 border border-gray-100 rounded-lg overflow-hidden flex-shrink-0 flex items-center justify-center">
                    <ReviewProductThumb src={review.image} alt={review.name} />
                  </div>

                  <div className="flex-1 flex flex-col justify-center">
                    <h4 className="text-[14px] font-semibold text-taca-text-main m-0 mb-1">{review.name}</h4>
                    {review.variant && (
                      <p className="text-[12px] text-gray-500 m-0 mb-1">Phân loại hàng: {review.variant}</p>
                    )}
                    <p className="text-[12px] text-gray-400 m-0 mb-2">Cung cấp bởi: {review.shop_name}</p>

                    {activeTab === 'completed' && (
                      <div className="mt-2 bg-gray-50 p-4 rounded-lg">
                        <div className="flex items-center gap-1 mb-2">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`w-4 h-4 ${
                                i < review.rating
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-gray-300'
                              }`}
                            />
                          ))}
                        </div>
                        {review.content && (
                          <p className="text-[13px] text-taca-text-main m-0 leading-relaxed mb-2">{review.content}</p>
                        )}

                        {review.images && review.images.length > 0 && (
                          <div className="flex gap-2 mb-3">
                            {review.images.map((img, idx) => (
                              <ReviewPhotoThumb key={`${img}-${idx}`} src={img} />
                            ))}
                          </div>
                        )}
                        {review.created_at && (
                          <span className="text-[11px] text-gray-400">
                            {new Date(review.created_at).toLocaleString('vi-VN')}
                            {review.edited_at ? ' (Đã chỉnh sửa)' : ''}
                          </span>
                        )}

                        {review.seller_reply && (
                          <div className="mt-3 bg-white p-3 border border-gray-200 rounded-lg">
                            <p className="text-[12px] font-bold text-taca-text-main mb-1">Phản hồi của người bán:</p>
                            <p className="text-[12px] text-gray-600 m-0">{review.seller_reply}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-start sm:items-end justify-start mt-4 sm:mt-0 min-w-[140px] gap-2">
                    {activeTab === 'pending' ? (
                      <Button
                        disabled={!review.canReview}
                        onClick={() => {
                          setModalMode('create');
                          setSelectedReview(review);
                        }}
                        className="w-full sm:w-auto !px-6 !rounded-lg text-[13px]"
                      >
                        {review.canReview ? 'Đánh giá' : 'Thiếu mã SKU'}
                      </Button>
                    ) : (
                      <>
                        <span className="text-[12px] font-medium text-emerald-600 bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-100">
                          Đã đánh giá
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                          {review.canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setModalMode('edit');
                                setSelectedReview(review);
                              }}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-taca-primary hover:text-taca-primary text-[12px] font-medium flex items-center gap-1 cursor-pointer bg-white"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Sửa</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={deletingReview}
                            onClick={() => setDeleteTargetReview(review)}
                            className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[12px] font-medium flex items-center gap-1 cursor-pointer bg-white disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Xóa</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
              );
            })
          ) : (
            <div className="text-center py-12 px-4 text-gray-500 bg-gray-50 rounded-xl border border-dashed border-gray-200 space-y-3">
              <p className="m-0 text-sm font-medium">
                {activeTab === 'pending'
                  ? 'Không có đơn hàng nào chờ đánh giá'
                  : 'Bạn chưa có đánh giá nào'}
              </p>
              <Link
                to={activeTab === 'pending' ? '/account/orders' : '/'}
                className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-taca-primary hover:bg-taca-primary-hover text-white text-xs font-bold no-underline transition-colors"
              >
                {activeTab === 'pending' ? 'Xem đơn hàng của tôi' : 'Khám phá sản phẩm'}
              </Link>
            </div>
          )}
        </div>
      </div>

      {selectedReview && (
        <ReviewFormModal
          isOpen={!!selectedReview}
          mode={modalMode}
          onClose={() => setSelectedReview(null)}
          reviewItem={selectedReview}
          onSuccess={(msg) => {
            if (msg) setFeedbackMessage(msg);
            fetchReviews(activeTab);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTargetReview)}
        onClose={() => {
          if (!deletingReview) setDeleteTargetReview(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Xóa đánh giá"
        description={
          deleteTargetReview
            ? `Bạn có chắc chắn muốn xóa đánh giá cho sản phẩm "${deleteTargetReview.name}"${
                deleteTargetReview.variant ? ` (${deleteTargetReview.variant})` : ''
              }? Thao tác này không thể hoàn tác.`
            : ''
        }
        confirmText="Xóa đánh giá"
        cancelText="Hủy"
        tone="danger"
        loading={deletingReview}
      />
    </div>
  );
};

export default ReviewsPage;
