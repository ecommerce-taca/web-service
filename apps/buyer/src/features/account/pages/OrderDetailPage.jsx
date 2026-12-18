import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, 
  Store, 
  MapPin, 
  Truck, 
  CreditCard, 
  AlertCircle, 
  ShieldCheck, 
  MessageSquare, 
  Package, 
  RotateCcw,
  FileText,
  Download,
  Tag
} from 'lucide-react';
import { orderApi } from '../services/order.api';
import { shipmentApi } from '../services/shipment.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  getShipmentStatusInfo,
  getCarrierDisplayName,
} from '../../../../../../shared/utils/shipment';
import { AlertBanner, Button, Modal, useToast } from '@taca/ui-components';
import { hasValidReorderItems } from '../utils/orderAdapter';
import {
  cancelOrderDetailFetch,
  confirmOrderPaidInDetail,
  startOrderDetailFetch,
} from '../utils/orderDetailActions';
import {
  canPayOrderWithVnpay,
  getOrderStatusInfo,
  getPaymentStatusInfo,
  getOrderTimelineSteps,
  isCancellableOrderStatus,
  isDeliveredStatus,
} from '../utils/orderStatus';
import { useCart } from '../../cart/hooks/useCart';
import VnpayQrModal from '../../checkout/components/VnpayQrModal';

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'hotro@taca.vn';

function OrderItemThumb({ src, alt }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return (
    <div className="w-20 h-20 min-w-[80px] min-h-[80px] max-w-[80px] max-h-[80px] rounded-xl bg-slate-50 border border-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
      {showImage ? (
        <img
          src={src}
          alt={alt}
          width={80}
          height={80}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Package className="w-8 h-8 text-slate-300" aria-hidden="true" />
      )}
    </div>
  );
}

const createCancelAttemptKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `cancel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const OrderDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { toast } = useToast();
  const [order, setOrder] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [shipmentError, setShipmentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paymentSyncError, setPaymentSyncError] = useState('');
  const [reordering, setReordering] = useState(false);
  const reorderingRef = useRef(false);
  const [isVnpayModalOpen, setIsVnpayModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('Thay đổi nhu cầu mua hàng');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const cancelIdempotencyKeyRef = useRef('');
  const activeDetailControllerRef = useRef(null);

  const openCancelModal = () => {
    cancelIdempotencyKeyRef.current = createCancelAttemptKey();
    setCancelError('');
    setIsCancelModalOpen(true);
  };

  const handleConfirmCancelOrder = async (e) => {
    e.preventDefault();
    if (!order) return;
    if (!cancelReason.trim()) {
      setCancelError('Vui lòng nhập lý do hủy đơn hàng.');
      return;
    }
    setCancelling(true);
    setCancelError('');
    try {
      await orderApi.cancelOrder(
        order.order_id || order.id,
        order.version ?? 1,
        cancelReason.trim(),
        { idempotencyKey: cancelIdempotencyKeyRef.current }
      );
      toast.success('Đã hủy đơn hàng thành công.');
      setIsCancelModalOpen(false);
      fetchOrderDetail();
    } catch (err) {
      if (!isCancellation(err)) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        if (err?.response?.status === 409 || errCode === 'ORDER_VERSION_CONFLICT') {
          cancelIdempotencyKeyRef.current = createCancelAttemptKey();
          setCancelError(
            'Trạng thái đơn hàng vừa được cập nhật. Hệ thống đang đồng bộ lại phiên bản mới nhất, vui lòng kiểm tra và xác nhận lại.'
          );
          fetchOrderDetail();
        } else {
          setCancelError(getSafeErrorMessage(err, 'Không thể hủy đơn hàng vào lúc này. Vui lòng thử lại.'));
        }
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleLoadInvoice = async () => {
    if (!order || invoiceLoading) return;
    setInvoiceLoading(true);
    setInvoiceError('');
    try {
      const inv = await orderApi.getOrderInvoice(order.order_id || order.id);
      setInvoice(inv);
    } catch (err) {
      if (!isCancellation(err)) {
        const code = err?.response?.data?.error?.code;
        if (err?.response?.status === 409 || code === 'ORDER_INVOICE_NOT_READY') {
          setInvoiceError(
            'Hóa đơn điện tử chưa phát hành. Hệ thống sẽ phát hành sau khi đơn xác nhận và hoàn tất thanh toán.'
          );
        } else {
          setInvoiceError(
            getSafeErrorMessage(err, 'Không thể tải thông tin hóa đơn lúc này. Vui lòng thử lại.')
          );
        }
      }
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handleDownloadInvoicePdf = async () => {
    if (!order || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await orderApi.downloadOrderInvoicePdf(order.order_id || order.id);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename || `invoice-${order.id}.pdf`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(
          getSafeErrorMessage(
            err,
            'Hóa đơn PDF chưa sẵn sàng hoặc tạm thời không tải được.'
          )
        );
      }
    } finally {
      setDownloadingPdf(false);
    }
  };

  const fetchOrderDetail = useCallback(
    () =>
      startOrderDetailFetch({
        controllerRef: activeDetailControllerRef,
        id,
        orderApi,
        shipmentApi,
        setLoading,
        setError,
        setShipmentError,
        setPaymentSyncError,
        setOrder,
        setShipment,
      }),
    [id]
  );

  useEffect(() => {
    setInvoice(null);
    setInvoiceError('');
    setCancelError('');
    setIsCancelModalOpen(false);
    setIsVnpayModalOpen(false);
    fetchOrderDetail();
    return () => {
      cancelOrderDetailFetch(activeDetailControllerRef);
    };
  }, [fetchOrderDetail]);

  const handleVnpayPaymentSuccess = useCallback(() => {
    if (!order) return;
    confirmOrderPaidInDetail({
      orderId: order.id,
      paymentId: order.payment?.paymentId,
      orderApi,
      setIsVnpayModalOpen,
      setPaymentSyncError,
      toast,
      onConfirmed: () => fetchOrderDetail(),
    });
  }, [order, toast, fetchOrderDetail]);

  const handleReorder = async () => {
    if (reorderingRef.current) return;
    if (!order || !hasValidReorderItems(order.items)) return;
    reorderingRef.current = true;
    setReordering(true);
    try {
      for (const item of order.items) {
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
    } catch (e) {
      if (isCancellation(e)) return;
      toast.error(getSafeErrorMessage(e, 'Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.'));
    } finally {
      reorderingRef.current = false;
      setReordering(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-500 space-y-3">
        <div className="w-8 h-8 border-3 border-taca-primary border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-[14px]">Đang tải chi tiết đơn hàng #{id}...</p>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="p-8 text-center space-y-4">
        <div className="w-16 h-16 bg-rose-50 text-rose-500 rounded-2xl flex items-center justify-center mx-auto">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h3 className="text-[16px] font-bold text-slate-800">
          {error || 'Không tìm thấy thông tin đơn hàng'}
        </h3>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => fetchOrderDetail()}
          >
            Thử lại
          </Button>
          <Link
            to="/account/orders"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-taca-primary text-white rounded-xl text-[13px] font-bold hover:bg-indigo-700 transition-colors no-underline"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại danh sách đơn hàng</span>
          </Link>
        </div>
      </div>
    );
  }

  const statusInfo = getOrderStatusInfo(order.status);
  const StatusIcon = statusInfo.icon;
  const isCancelled = order.status === 'CANCELLED';
  const timelineSteps = getOrderTimelineSteps(order);

  const orderItems = order.items || [];
  const totalItemCount = orderItems.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const subtotal = order.amounts?.subtotal ?? 0;
  const shippingFee = order.amounts?.shippingFee ?? 0;
  const freeshipDiscount = order.amounts?.freeshipDiscount ?? 0;
  const discountAmount = order.amounts?.discount ?? 0;
  const taxAmount = order.amounts?.tax ?? 0;
  const finalTotal = order.amounts?.grandTotal ?? 0;
  const displayOrderNumber = order.orderNumber || order.id || id;
  const paymentStatusInfo = getPaymentStatusInfo(order.payment?.status, order.payment?.method);
  const hasPayablePaymentId = Boolean(order.payment?.paymentId);
  const showPendingPaymentAction = canPayOrderWithVnpay(order);
  const canReorder = hasValidReorderItems(orderItems);

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="p-4 sm:p-6 md:p-8 flex-1 w-full mx-auto space-y-6">
        {paymentSyncError && (
          <AlertBanner
            variant="warning"
            title="Chưa thể xác nhận trạng thái thanh toán"
            message={paymentSyncError}
            action={(
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchOrderDetail()}
              >
                Tải lại đơn hàng
              </Button>
            )}
          />
        )}
        
        {/* Top Navigation & Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1">
            <Link 
              to="/account/orders" 
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-taca-primary text-[13px] font-medium transition-colors no-underline"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Tất cả đơn mua</span>
            </Link>
            <div className="flex items-center gap-3 pt-1 min-w-0">
              <h1 className="text-[18px] sm:text-[20px] font-extrabold text-slate-900 m-0 uppercase break-words">
                ĐƠN HÀNG {displayOrderNumber ? `#${displayOrderNumber}` : ''}
              </h1>
            </div>
            {order.createdAt && (
              <p className="text-[12px] text-slate-400 m-0">
                Thời gian đặt: {new Date(order.createdAt).toLocaleString('vi-VN')}
              </p>
            )}
          </div>

          <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl border text-[13px] font-bold ${statusInfo.colorClass}`}>
            <StatusIcon className="w-4 h-4" />
            <span>{statusInfo.label}</span>
          </div>
        </div>

        {/* Stepper Timeline */}
        <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 relative">
            {timelineSteps.map((step, idx) => {
              const StepIcon = step.icon;
              return (
                <div key={idx} className="flex flex-col items-center text-center relative z-10">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-2.5 transition-all shadow-xs ${
                    step.isPassed 
                      ? isCancelled && idx === 3
                        ? 'bg-rose-500 text-white'
                        : 'bg-indigo-600 text-white' 
                      : 'bg-white text-slate-300 border border-slate-200'
                  }`}>
                    <StepIcon className="w-5 h-5" />
                  </div>
                  <p className={`text-[13px] font-bold m-0 ${step.isPassed ? 'text-slate-900' : 'text-slate-400'}`}>
                    {step.title}
                  </p>
                  {step.time && (
                    <p className="text-[11px] text-slate-400 mt-0.5 m-0 font-medium">
                      {step.time}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Main Content Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          
          {/* Left Column (8 Cols) */}
          <div className="xl:col-span-8 space-y-6">
            
            {/* 1. Danh sách sản phẩm */}
            <div className="border border-slate-200/90 rounded-2xl p-4 sm:p-6 space-y-5 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <Store className="w-4 h-4 text-taca-primary shrink-0" />
                  <span className="font-bold text-[14px] text-slate-900 break-words">
                    {order.storeName}
                  </span>
                  <span className="text-slate-400 text-[12px] shrink-0">({totalItemCount} sản phẩm)</span>
                </div>
                <button 
                  type="button"
                  disabled
                  title="Tính năng chat với shop đang được phát triển"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-400 bg-slate-50 text-[12px] font-medium flex items-center gap-1.5 cursor-not-allowed"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Chat với shop (Sắp ra mắt)</span>
                </button>
              </div>

              <div className="space-y-4">
                {orderItems.map((item, index) => (
                  <div key={item.id || index} className="flex items-start sm:items-center gap-3 sm:gap-4">
                    <OrderItemThumb src={item.image} alt={item.name} />

                    <div className="flex-1 min-w-0 pr-2">
                      <h4 className="text-[14px] font-bold text-slate-900 mb-1 leading-snug line-clamp-2">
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

                    <div className="text-right shrink-0 whitespace-nowrap">
                      <span className="text-[15px] font-bold text-slate-900">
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
            </div>

            {/* 2. Địa chỉ nhận hàng & Vận chuyển */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Địa chỉ nhận hàng */}
              <div className="border border-slate-200/90 rounded-2xl p-5 bg-white space-y-3">
                <div className="flex items-center gap-2 text-slate-900 font-bold text-[13px] uppercase">
                  <MapPin className="w-4 h-4 text-rose-500" />
                  <span>Địa chỉ nhận hàng</span>
                </div>
                {order.address?.hasAddress ? (
                  <div className="text-[13px] text-slate-600 leading-relaxed">
                    <p className="font-bold text-slate-900 m-0">
                      {order.address.recipientName || 'Chưa có thông tin người nhận'}
                    </p>
                    {order.address.phoneDisplay && (
                      <p className="text-slate-500 mt-0.5 mb-1">
                        {order.address.phoneDisplay}
                      </p>
                    )}
                    <p className="text-slate-700 m-0">
                      {order.address.fullAddress || 'Chưa cập nhật địa chỉ giao hàng'}
                    </p>
                  </div>
                ) : (
                  <p className="text-[13px] text-slate-400 m-0">
                    Chưa có thông tin địa chỉ giao hàng
                  </p>
                )}
              </div>

              {/* Thông tin vận chuyển & Tracking timeline */}
              <div className="border border-slate-200/90 rounded-2xl p-5 bg-white space-y-4">
                <div className="flex items-center justify-between text-slate-900 font-bold text-[13px] uppercase pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Truck className="w-4 h-4 text-blue-600" />
                    <span>Thông tin vận chuyển</span>
                  </div>
                  {shipment?.status && (
                    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getShipmentStatusInfo(shipment.status).badgeClass}`}>
                      {getShipmentStatusInfo(shipment.status).label}
                    </span>
                  )}
                </div>

                {shipmentError ? (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[12px] flex items-center justify-between gap-2">
                    <span>{shipmentError}</span>
                    <button
                      type="button"
                      onClick={() => fetchOrderDetail()}
                      className="px-2.5 py-1 bg-taca-primary text-white text-[11px] font-bold rounded-lg cursor-pointer shrink-0"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : shipment ? (
                  <div className="text-[13px] text-slate-600 space-y-3">
                    <div>
                      <p className="font-bold text-slate-900 m-0">
                        {getCarrierDisplayName(shipment.carrier)}
                      </p>
                      {shipment.tracking_code && (
                        <p className="text-slate-500 mt-0.5 mb-1 font-mono text-[12px]">
                          Mã vận đơn: <span className="text-indigo-600 font-bold">{shipment.tracking_code}</span>
                        </p>
                      )}
                      {shipment.estimated_delivery && (
                        <p className="text-emerald-700 text-[12px] bg-emerald-50 px-2 py-1 rounded-md font-medium mt-1">
                          Dự kiến giao: {shipment.estimated_delivery.min_date} — {shipment.estimated_delivery.max_date}
                        </p>
                      )}
                    </div>

                    {/* Timeline các mốc vận chuyển */}
                    {shipment.timeline && shipment.timeline.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-2.5">
                        <p className="text-[12px] font-bold text-slate-800 m-0">Tiến trình giao hàng:</p>
                        <div className="space-y-2">
                          {shipment.timeline.map((step, idx) => {
                            const stepInfo = getShipmentStatusInfo(step.status);
                            return (
                              <div key={idx} className="flex items-start gap-2.5 text-[12px]">
                                <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${stepInfo.dotClass}`} />
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium text-slate-800 m-0">
                                    {step.note || stepInfo.label}
                                  </p>
                                  {step.occurred_at && (
                                    <p className="text-[11px] text-slate-400 m-0">
                                      {new Date(step.occurred_at).toLocaleString('vi-VN')}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[13px] text-slate-500 py-2">
                    <p className="m-0 font-medium text-slate-700">Người bán đang chuẩn bị hàng</p>
                    <p className="m-0 text-[12px] text-slate-400 mt-0.5">Mã vận đơn sẽ được cập nhật ngay khi bàn giao cho đơn vị vận chuyển.</p>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Chính sách hỗ trợ */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="flex items-start sm:items-center gap-2.5 text-[13px] text-slate-600 min-w-0">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
                <span className="break-words">Bảo vệ toàn diện bởi Taca Guarantee · Hỗ trợ đổi trả miễn phí trong 7 ngày</span>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Hỗ trợ đơn hàng #${order.id}`)}`}
                className="text-[12px] font-bold text-taca-primary hover:underline whitespace-nowrap no-underline self-start sm:self-center shrink-0"
              >
                Gửi yêu cầu hỗ trợ
              </a>
            </div>

          </div>

          {/* Right Column (4 Cols) */}
          <div className="xl:col-span-4 space-y-6">
            
            {/* Tóm tắt thanh toán */}
            <div className="border border-slate-200/90 rounded-2xl p-6 bg-white space-y-5">
              <h3 className="text-[14px] font-bold text-slate-900 uppercase m-0 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-taca-primary" />
                <span>Chi tiết thanh toán</span>
              </h3>

              <div className="space-y-3 text-[13px] text-slate-600 pt-1">
                <div className="flex justify-between items-center">
                  <span>Tổng tiền hàng</span>
                  <span className="font-semibold text-slate-900 whitespace-nowrap">{subtotal.toLocaleString('vi-VN')} ₫</span>
                </div>
                <div className="flex justify-between items-center">
                  <span>Phí vận chuyển</span>
                  <span className="font-semibold text-slate-900 whitespace-nowrap">
                    {shippingFee === 0 ? 'Miễn phí' : `${shippingFee.toLocaleString('vi-VN')} ₫`}
                  </span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between items-center text-emerald-600 font-medium">
                    <span>Voucher giảm giá</span>
                    <span className="whitespace-nowrap">-{discountAmount.toLocaleString('vi-VN')} ₫</span>
                  </div>
                )}
                {freeshipDiscount > 0 && (
                  <div className="flex justify-between items-center text-emerald-600 font-medium">
                    <span>Ưu đãi phí vận chuyển</span>
                    <span className="whitespace-nowrap">-{freeshipDiscount.toLocaleString('vi-VN')} ₫</span>
                  </div>
                )}
                {Array.isArray(order.appliedVouchers) && order.appliedVouchers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {order.appliedVouchers.map((v, idx) => (
                      <span
                        key={`${v.code}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-semibold border border-indigo-100"
                      >
                        <Tag className="w-3 h-3" aria-hidden="true" />
                        <span>
                          {v.code} (−{Number(v.discountAmount || 0).toLocaleString('vi-VN')} ₫)
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-1">
                <div className="flex flex-col sm:flex-row xl:flex-col 2xl:flex-row justify-between items-start sm:items-center xl:items-start 2xl:items-center gap-1.5">
                  <span className="text-[13px] font-bold uppercase text-slate-800 whitespace-nowrap">Tổng thanh toán</span>
                  <span className="text-[20px] font-black text-taca-sale whitespace-nowrap tracking-tight">
                    {finalTotal.toLocaleString('vi-VN')} ₫
                  </span>
                </div>
                {taxAmount > 0 && (
                  <p className="text-[11px] text-slate-400 text-right m-0">
                    Đã bao gồm VAT {taxAmount.toLocaleString('vi-VN')} ₫
                  </p>
                )}
              </div>

              <div className="p-3 bg-slate-50 rounded-xl text-[12px] text-slate-600 flex flex-col gap-1.5 border border-slate-100">
                <div className="flex items-center justify-between">
                  <span>Phương thức:</span>
                  <strong className="text-slate-900">
                    {order.payment?.method === 'VNPAY'
                      ? 'VNPAY QR'
                      : order.payment?.method === 'COD'
                        ? 'Thanh toán khi nhận hàng (COD)'
                        : order.payment?.method || 'Chưa xác định'}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span>Trạng thái thanh toán:</span>
                  <span className={paymentStatusInfo.colorClass}>
                    {paymentStatusInfo.label}
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="pt-2 space-y-2.5">
                {showPendingPaymentAction && hasPayablePaymentId && (
                  <Button 
                    variant="primary" 
                    className="w-full !py-2.5 font-bold text-[13px] rounded-xl cursor-pointer bg-[#4F46E5] hover:bg-[#4338CA] flex items-center justify-center gap-2 shadow-xs"
                    onClick={() => setIsVnpayModalOpen(true)}
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Thanh toán ngay bằng VNPAY QR</span>
                  </Button>
                )}

                {showPendingPaymentAction && !hasPayablePaymentId && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[12px] leading-relaxed">
                    Giao dịch thanh toán đang chờ khởi tạo từ hệ thống thanh toán. Vui lòng thử tải lại trang sau ít phút.
                  </div>
                )}

                {isDeliveredStatus(order.status) && (
                  <Button 
                    variant="primary" 
                    className="w-full !py-2.5 font-bold text-[13px] rounded-xl cursor-pointer"
                    onClick={() => navigate(`/account/reviews?orderId=${encodeURIComponent(order.id)}`)}
                  >
                    Đánh giá sản phẩm
                  </Button>
                )}
                
                {isCancellableOrderStatus(order.status) && (
                  <button
                    type="button"
                    onClick={openCancelModal}
                    className="w-full py-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 font-bold text-[13px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <AlertCircle className="w-4 h-4" aria-hidden="true" />
                    <span>Hủy đơn hàng</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={reordering || !canReorder}
                  onClick={handleReorder}
                  className="w-full py-2.5 rounded-xl border border-taca-primary text-taca-primary hover:bg-taca-primary/5 disabled:opacity-50 disabled:cursor-not-allowed font-bold text-[13px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{reordering ? 'Đang thêm giỏ hàng...' : 'Mua lại đơn hàng này'}</span>
                </button>
              </div>
            </div>

            {/* Hóa đơn điện tử VAT */}
            <div className="border border-slate-200/90 rounded-2xl p-6 bg-white space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-bold text-slate-900 uppercase m-0 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-taca-primary" />
                  <span>Hóa đơn điện tử</span>
                </h3>
                {invoice?.status === 'ISSUED' && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">
                    Đã phát hành
                  </span>
                )}
              </div>

              {invoiceError ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[12px] space-y-2">
                  <p className="m-0 leading-relaxed">{invoiceError}</p>
                  <button
                    type="button"
                    onClick={handleLoadInvoice}
                    className="text-[11px] font-bold text-amber-800 underline cursor-pointer bg-transparent border-0 p-0"
                  >
                    Kiểm tra lại
                  </button>
                </div>
              ) : invoice ? (
                <div className="space-y-2.5 text-[12px] text-slate-600">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>Số hóa đơn:</span>
                    <strong className="text-slate-900 font-mono break-all text-right">{invoice.invoice_number}</strong>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>Tổng hóa đơn:</span>
                    <strong className="text-slate-900">
                      {Number(invoice.total_amount || finalTotal).toLocaleString('vi-VN')} ₫
                    </strong>
                  </div>
                  {invoice.issued_at && (
                    <div className="flex flex-wrap justify-between gap-2">
                      <span>Ngày phát hành:</span>
                      <span className="text-right">{new Date(invoice.issued_at).toLocaleString('vi-VN')}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={handleDownloadInvoicePdf}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-[12px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>{downloadingPdf ? 'Đang tải PDF...' : 'Tải hóa đơn PDF'}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[12px] text-slate-500 m-0 leading-relaxed">
                    Kiểm tra và tải bản PDF hóa đơn VAT sau khi đơn hàng được xác nhận thanh toán.
                  </p>
                  <button
                    type="button"
                    disabled={invoiceLoading}
                    onClick={handleLoadInvoice}
                    className="w-full py-2.5 rounded-xl border border-slate-200 hover:border-taca-primary hover:text-taca-primary text-slate-700 font-bold text-[12px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <FileText className="w-4 h-4" />
                    <span>{invoiceLoading ? 'Đang kiểm tra...' : 'Xem thông tin hóa đơn'}</span>
                  </button>
                </div>
              )}
            </div>

          </div>
        </div>

      </div>

      {/* Modal xác nhận hủy đơn hàng */}
      <Modal
        isOpen={isCancelModalOpen}
        onClose={() => !cancelling && setIsCancelModalOpen(false)}
        title="Hủy đơn hàng"
        width="max-w-md"
      >
        <form onSubmit={handleConfirmCancelOrder} className="space-y-4">
          <p className="text-[13px] text-slate-600 m-0">
            Bạn có chắc chắn muốn hủy đơn hàng <strong>#{displayOrderNumber}</strong>? Thao tác này không thể hoàn tác.
          </p>
          {cancelError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[12px] font-semibold text-rose-700">
              {cancelError}
            </div>
          )}
          <div>
            <label htmlFor="buyer-cancel-reason" className="block text-[12px] font-bold text-slate-700 mb-1.5">
              Lý do hủy đơn *
            </label>
            <textarea
              id="buyer-cancel-reason"
              rows={3}
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Nhập lý do hủy đơn..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-[13px] text-slate-900 focus:outline-none focus:border-taca-primary"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={cancelling}
              onClick={() => setIsCancelModalOpen(false)}
            >
              Đóng
            </Button>
            <Button type="submit" variant="danger" disabled={cancelling}>
              {cancelling ? 'Đang hủy...' : 'Xác nhận hủy đơn'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal thanh toán lại VNPAY QR */}
      {hasPayablePaymentId && (
        <VnpayQrModal
          isOpen={isVnpayModalOpen}
          onClose={() => setIsVnpayModalOpen(false)}
          paymentId={order.payment.paymentId}
          orderId={order.id}
          amount={finalTotal}
          expiresAt={order.expiresAt}
          qrPayload={order.payment?.qrPayload}
          paymentUrl={order.payment?.paymentUrl}
          onPaymentSuccess={handleVnpayPaymentSuccess}
        />
      )}
    </div>
  );
};

export default OrderDetailPage;
