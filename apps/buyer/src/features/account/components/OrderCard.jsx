import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { 
  Store, 
  Package, 
  ShieldCheck, 
  ChevronRight,
  ArrowRight,
  RotateCcw
} from 'lucide-react';
import { useToast } from '@taca/ui-components';
import { normalizeOrder, hasValidReorderItems } from '../utils/orderAdapter';
import {
  getOrderStatusInfo,
  getPaymentStatusInfo,
  isCancellableOrderStatus,
  isDeliveredStatus,
  isPendingPaymentStatus,
} from '../utils/orderStatus';
import { useCart } from '../../cart/hooks/useCart';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';

function OrderCardThumb({ src, alt }) {
  const safeSrc = sanitizeMediaUrl(src);
  const [failedSrc, setFailedSrc] = useState(null);
  return (
    <div className="w-16 h-16 min-w-[64px] min-h-[64px] max-w-[64px] max-h-[64px] rounded-xl bg-slate-50 border border-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
      {safeSrc && failedSrc !== safeSrc ? (
        <img
          src={safeSrc}
          alt={alt}
          width={64}
          height={64}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(safeSrc)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Package className="w-7 h-7 text-slate-300" aria-hidden="true" />
      )}
    </div>
  );
}

const OrderCard = ({ order }) => {
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { toast } = useToast();
  const [reordering, setReordering] = useState(false);
  const reorderingRef = useRef(false);

  const normalizedOrder = normalizeOrder(order);
  const statusInfo = getOrderStatusInfo(normalizedOrder.status);
  const paymentInfo = getPaymentStatusInfo(normalizedOrder.payment?.status, normalizedOrder.payment?.method);
  const StatusIcon = statusInfo.icon;
  const orderId = normalizedOrder.id;
  const displayOrderNumber = normalizedOrder.orderNumber || orderId;
  const canReorder = hasValidReorderItems(normalizedOrder.items);
  const showSummaryLayout = normalizedOrder.isSummaryOnly || normalizedOrder.items.length === 0;

  const handleCardClick = () => {
    if (!orderId) return;
    navigate(`/account/orders/${orderId}`);
  };

  const handleActionClick = (e, callback) => {
    e.stopPropagation();
    if (callback) callback();
  };

  const handleReorder = async () => {
    if (reorderingRef.current) return;
    if (!canReorder) return;
    reorderingRef.current = true;
    setReordering(true);
    try {
      // Tuần tự để tránh CAS version conflict trên MongoDB Cart document khi thêm nhiều SKU
      for (const item of normalizedOrder.items) {
        const ok = await addToCart(
          {
            id: item.product_id || item.id,
            product_id: item.product_id || item.id,
            sku_id: item.sku_id || item.id,
            name: item.name,
            price: item.unitPrice,
            image: item.image,
            variant: item.variant,
          },
          item.quantity || 1
        );
        if (!ok) {
          toast.error('Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.');
          return;
        }
      }
      navigate('/cart');
    } catch (err) {
      if (isCancellation(err)) return;
      toast.error(getSafeErrorMessage(err, 'Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.'));
    } finally {
      reorderingRef.current = false;
      setReordering(false);
    }
  };

  return (
    <div 
      onClick={handleCardClick}
      className="bg-white p-5 sm:p-6 border border-slate-200/90 rounded-2xl hover:border-taca-primary/50 hover:shadow-sm transition-all cursor-pointer space-y-4"
    >
      {/* Header: Store Name, Order ID, Date & Status Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-taca-primary flex items-center justify-center font-bold shrink-0">
            {normalizedOrder.hasShopName ? <Store className="w-4 h-4" /> : <Package className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-[14px] text-slate-900 break-words">
                {normalizedOrder.hasShopName
                  ? normalizedOrder.storeName
                  : `Đơn hàng #${displayOrderNumber}`}
              </span>
              {normalizedOrder.hasShopName && displayOrderNumber && (
                <span className="text-[12px] font-mono text-slate-400 break-all">
                  #{displayOrderNumber}
                </span>
              )}
            </div>
            {normalizedOrder.createdAt && (
              <p className="text-[11px] text-slate-400 mt-0.5 mb-0">
                Đặt lúc: {new Date(normalizedOrder.createdAt).toLocaleDateString('vi-VN')} {new Date(normalizedOrder.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>
        </div>

        {/* Status Badge & Link indicator */}
        <div className="flex items-center gap-2 self-start sm:self-center">
          <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[12px] font-bold ${statusInfo.colorClass}`}>
            <StatusIcon className="w-3.5 h-3.5" />
            <span>{statusInfo.label}</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-300 hidden sm:block" />
        </div>
      </div>

      {/* Order Body: Tóm tắt chuẩn GET /orders khi BE không trả items[], hoặc danh sách item khi Mock */}
      {showSummaryLayout ? (
        <div className="flex flex-wrap items-center justify-between gap-3 py-3 px-4 rounded-xl bg-slate-50/80 border border-slate-100 text-[13px]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-500">Thanh toán:</span>
            <strong className="text-slate-800">
              {normalizedOrder.payment?.method === 'VNPAY'
                ? 'VNPAY QR'
                : normalizedOrder.payment?.method === 'COD'
                ? 'COD'
                : normalizedOrder.payment?.method || 'Chưa xác định'}
            </strong>
            <span className={paymentInfo.colorClass}>{paymentInfo.label}</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-taca-primary">
            <span>Nhấn để xem chi tiết sản phẩm &amp; vận đơn</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </span>
        </div>
      ) : (
        <div className="space-y-3.5">
          {normalizedOrder.items.map((item, index) => (
            <div key={item.id || index} className="flex items-start sm:items-center gap-3.5">
              <OrderCardThumb src={item.image} alt={item.name} />

              <div className="flex-1 min-w-0 pr-2">
                <h4 className="text-[14px] font-semibold text-slate-900 line-clamp-1 mb-1">
                  {item.name}
                </h4>
                <div className="flex items-center gap-2 flex-wrap text-[12px]">
                  {item.variant && (
                    <span className="text-slate-500 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                      {item.variant}
                    </span>
                  )}
                  <span className="text-slate-400">Số lượng: x{item.quantity}</span>
                </div>
              </div>

              <div className="text-right shrink-0 whitespace-nowrap ml-auto">
                <span className="text-[14px] font-bold text-slate-900">
                  {item.lineTotal.toLocaleString('vi-VN')} ₫
                </span>
                {item.quantity > 1 && (
                  <p className="text-[11px] text-slate-400 mt-0.5 mb-0">
                    {item.unitPrice.toLocaleString('vi-VN')} ₫ / món
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Total Price Row: Dòng riêng biệt, căn phải chuẩn, tuyệt đối không bị gãy hay chèn ép */}
      <div className="pt-3.5 border-t border-slate-100 space-y-1.5 text-right">
        {(normalizedOrder.amounts?.hasSubtotal || normalizedOrder.amounts?.hasShippingFee) && (
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[12px] text-slate-500">
            {normalizedOrder.amounts?.hasSubtotal && (
              <span className="tabular-nums">
                Tiền hàng: <strong className="text-slate-700 font-semibold">{normalizedOrder.amounts.subtotal.toLocaleString('vi-VN')} ₫</strong>
              </span>
            )}
            {normalizedOrder.amounts?.hasShippingFee && (
              <span className="tabular-nums">
                Phí vận chuyển:{' '}
                <strong className={normalizedOrder.amounts.netShippingFee === 0 ? 'text-emerald-600 font-semibold' : 'text-slate-700 font-semibold'}>
                  {normalizedOrder.amounts.netShippingFee === 0
                    ? 'Miễn phí'
                    : `${normalizedOrder.amounts.netShippingFee.toLocaleString('vi-VN')} ₫`}
                </strong>
                {normalizedOrder.amounts.freeshipDiscount > 0 && (
                  <span className="text-slate-400 ml-1">
                    (gốc {normalizedOrder.amounts.shippingFee.toLocaleString('vi-VN')} ₫)
                  </span>
                )}
              </span>
            )}
            {normalizedOrder.amounts?.freeshipDiscount > 0 && (
              <span className="tabular-nums text-emerald-600">
                Freeship: −{normalizedOrder.amounts.freeshipDiscount.toLocaleString('vi-VN')} ₫
              </span>
            )}
          </div>
        )}
        <div className="flex items-baseline justify-end gap-2">
          <span className="text-[13px] text-slate-500 font-medium">Thành tiền:</span>
          <span className="text-[19px] sm:text-[20px] font-black text-taca-sale whitespace-nowrap tracking-tight tabular-nums">
            {normalizedOrder.totalPrice.toLocaleString('vi-VN')} ₫
          </span>
        </div>
      </div>

      {/* Action Bar: Dòng nghiệp vụ bên dưới rõ ràng */}
      <div className="pt-3 border-t border-slate-100/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[12px] text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Bảo vệ quyền lợi người mua · Đổi trả trong 7 ngày</span>
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
          {isDeliveredStatus(normalizedOrder.status) ? (
            <>
              <button
                type="button"
                disabled={reordering || !canReorder}
                onClick={(e) => handleActionClick(e, handleReorder)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:border-taca-primary hover:text-taca-primary disabled:opacity-60 disabled:cursor-not-allowed text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{reordering ? 'Đang thêm...' : 'Mua lại'}</span>
              </button>
              <button
                type="button"
                onClick={(e) => handleActionClick(e, () => navigate(`/account/reviews?orderId=${encodeURIComponent(orderId)}`))}
                className="px-5 py-2 rounded-xl bg-taca-primary hover:bg-indigo-700 text-white text-[12px] font-bold transition-all shadow-xs cursor-pointer whitespace-nowrap"
              >
                Đánh giá
              </button>
            </>
          ) : isPendingPaymentStatus(normalizedOrder.status) ? (
            <>
              <button
                type="button"
                onClick={(e) => handleActionClick(e, () => navigate(`/account/orders/${orderId}`))}
                className="px-4 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap"
              >
                Hủy đơn hàng
              </button>
              <button
                type="button"
                onClick={(e) => handleActionClick(e, () => navigate(`/account/orders/${orderId}`))}
                className="px-5 py-2 rounded-xl bg-taca-primary hover:bg-indigo-700 text-white text-[12px] font-bold transition-all shadow-xs cursor-pointer whitespace-nowrap"
              >
                Thanh toán ngay
              </button>
            </>
          ) : isCancellableOrderStatus(normalizedOrder.status) ? (
            <button
              type="button"
              onClick={(e) => handleActionClick(e, () => navigate(`/account/orders/${orderId}`))}
              className="px-4 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap"
            >
              Hủy đơn hàng
            </button>
          ) : !showSummaryLayout ? (
            <button
              type="button"
              disabled={reordering || !canReorder}
              onClick={(e) => handleActionClick(e, handleReorder)}
              className="px-4 py-2 rounded-xl border border-taca-primary text-taca-primary hover:bg-taca-primary/5 disabled:opacity-60 disabled:cursor-not-allowed text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{reordering ? 'Đang thêm...' : 'Mua lại'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => handleActionClick(e, () => navigate(`/account/orders/${orderId}`))}
              className="px-4 py-2 rounded-xl border border-taca-primary text-taca-primary hover:bg-taca-primary/5 text-[12px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5"
            >
              <span>Xem chi tiết</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

OrderCard.propTypes = {
  order: PropTypes.shape({
    id: PropTypes.string,
    order_id: PropTypes.string,
    orderNumber: PropTypes.string,
    order_number: PropTypes.string,
    storeName: PropTypes.string,
    hasShopName: PropTypes.bool,
    isSummaryOnly: PropTypes.bool,
    status: PropTypes.string.isRequired,
    totalPrice: PropTypes.number,
    createdAt: PropTypes.string,
    payment: PropTypes.shape({
      method: PropTypes.string,
      status: PropTypes.string,
      paymentId: PropTypes.string,
    }),
    amounts: PropTypes.shape({
      grandTotal: PropTypes.number,
    }),
    items: PropTypes.arrayOf(
      PropTypes.shape({
        id: PropTypes.string,
        name: PropTypes.string,
        variant: PropTypes.string,
        unitPrice: PropTypes.number,
        price: PropTypes.number,
        quantity: PropTypes.number,
        image: PropTypes.string,
      })
    ),
  }).isRequired,
};

export default OrderCard;
