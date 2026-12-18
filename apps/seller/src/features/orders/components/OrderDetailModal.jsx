import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import {
  X,
  Package,
  Check,
  Truck,
  AlertCircle,
  FileText,
  Printer,
  RefreshCw,
  Tag,
  Clock,
} from 'lucide-react';
import StatusBadge from '../../../components/common/StatusBadge';
import {
  getProductCoverMap,
  getSellerOrderById,
  getSellerOrderInvoice,
  getSellerOrderShipment,
} from '../services/seller-order.api';
import {
  getShipmentStatusInfo,
  getCarrierDisplayName,
  extractShipmentErrorMessage,
} from '../../../../../../shared/utils/shipment';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';

function formatMoneyVnd(val) {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'string' && val.includes('₫')) return val;
  const num = Number(val);
  if (Number.isFinite(num)) return `${num.toLocaleString('vi-VN')} ₫`;
  return String(val);
}

export default function OrderDetailModal({
  order,
  isOpen,
  onClose,
  onAccept,
  onPrepare,
  onCancel,
  isReconcilingExternal = false,
  onRefreshOrder,
}) {
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [coverMap, setCoverMap] = useState({});
  const [copied, setCopied] = useState(false);
  const [shipment, setShipment] = useState(null);
  const [shipmentLoading, setShipmentLoading] = useState(false);
  const [shipmentError, setShipmentError] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceNotice, setInvoiceNotice] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [accepting, setAccepting] = useState(false);
  const acceptingRef = useRef(false);

  const orderId = order?.id;

  const fetchDetailAndShipment = useCallback(
    (signal) => {
      if (!orderId) return;
      setLoadingDetail(true);
      setDetailError('');
      setShipmentLoading(true);
      setShipmentError('');

      getSellerOrderById(orderId, { signal })
        .then((res) => {
          if (signal?.aborted) return;
          if (res) {
            setDetail(res);
            const productIds = (res.items || []).map((i) => i.product_id).filter(Boolean);
            if (productIds.length > 0) {
              getProductCoverMap(productIds, { signal })
                .then((covers) => {
                  if (!signal?.aborted) setCoverMap(covers);
                })
                .catch(() => {});
            }
          }
        })
        .catch((err) => {
          if (signal?.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
          setDetailError(getSafeErrorMessage(err, 'Không thể tải đầy đủ chi tiết đơn hàng.'));
        })
        .finally(() => {
          if (!signal?.aborted) setLoadingDetail(false);
        });

      getSellerOrderShipment(orderId, { signal })
        .then((data) => {
          if (!signal?.aborted) setShipment(data);
        })
        .catch((err) => {
          if (signal?.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
          setShipment(null);
          setShipmentError(extractShipmentErrorMessage(err));
        })
        .finally(() => {
          if (!signal?.aborted) setShipmentLoading(false);
        });
    },
    [orderId]
  );

  useEffect(() => {
    if (!isOpen || !orderId) return;
    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        fetchDetailAndShipment(controller.signal);
      }
    });
    return () => controller.abort();
  }, [isOpen, orderId, reloadTick, fetchDetailAndShipment]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !accepting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, accepting, onClose]);

  const handleLoadInvoice = async () => {
    if (!orderId || invoiceLoading) return;
    setInvoiceLoading(true);
    setInvoiceNotice('');
    try {
      const inv = await getSellerOrderInvoice(orderId);
      setInvoice(inv);
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      if (err?.response?.status === 409 || code === 'ORDER_INVOICE_NOT_READY') {
        setInvoiceNotice(
          'Hóa đơn điện tử chưa phát hành. Hệ thống tự động phát hành sau khi đơn được xác nhận và hoàn tất thanh toán.'
        );
      } else {
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể kiểm tra thông tin hóa đơn lúc này.')
        );
      }
    } finally {
      setInvoiceLoading(false);
    }
  };

  if (!isOpen || !order) return null;

  const viewOrder = detail || order;
  const isReconciling =
    isReconcilingExternal ||
    viewOrder.isReconciling ||
    shipment?.status === 'PENDING_RECONCILIATION';

  const canAccept = Boolean(viewOrder.canAccept && !isReconciling);
  const canShip = Boolean(viewOrder.canShip && !isReconciling);
  const canCancel = Boolean(viewOrder.canCancel && !isReconciling);

  const displayAddress = viewOrder.addressText || 'Chưa có địa chỉ giao hàng';
  const orderItems = Array.isArray(viewOrder.items) ? viewOrder.items : [];
  const vouchers = Array.isArray(viewOrder.appliedVouchers) ? viewOrder.appliedVouchers : [];
  const amounts = viewOrder.amounts || {};

  const handleCopy = () => {
    if (!viewOrder.addressText) return;
    navigator.clipboard?.writeText(displayAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleManualRefresh = () => {
    setReloadTick((t) => t + 1);
    onRefreshOrder?.();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="seller-order-detail-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !accepting) onClose();
      }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200 print:static print:bg-white print:p-0"
    >
      <div
        id="seller-order-print-area"
        className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[780px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200 print:max-h-none print:overflow-visible print:shadow-none print:border-0"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 flex items-start sm:items-center justify-between gap-3 bg-slate-50/50 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 id="seller-order-detail-title" className="text-[16px] sm:text-[18px] font-bold text-slate-900 tracking-tight break-words">
                ĐƠN HÀNG #{viewOrder.orderNumber || viewOrder.id}
              </h2>
              <StatusBadge
                status={isReconciling ? 'Chờ đối soát vận đơn' : viewOrder.statusLabel || viewOrder.status}
                type={isReconciling ? 'warning' : viewOrder.badgeType}
              />
            </div>
            <p className="text-[12px] text-slate-500 mt-1">
              {viewOrder.createdAt || viewOrder.placedAt
                ? `Đặt lúc ${new Date(viewOrder.createdAt || viewOrder.placedAt).toLocaleString('vi-VN')}`
                : 'Chi tiết đơn hàng'}
              {viewOrder.payment?.methodLabel ? ` · ${viewOrder.payment.methodLabel}` : ''}
              {viewOrder.version !== undefined ? ` · Phiên bản #${viewOrder.version}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer print:hidden"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-[13px] print:overflow-visible">
          {loadingDetail && (
            <div className="text-[12px] text-slate-500 animate-pulse">
              Đang đồng bộ chi tiết đơn hàng...
            </div>
          )}

          {detailError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[12px] flex items-center justify-between gap-2">
              <span>{detailError}</span>
              <button
                type="button"
                onClick={handleManualRefresh}
                className="px-2.5 py-1 bg-rose-600 text-white rounded text-[11px] font-semibold cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          )}

          {isReconciling && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[12px]">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span>
                  Đơn đang <strong>chờ đối soát tạo vận đơn</strong> với hãng vận chuyển. Bấm kiểm tra để đồng bộ trạng thái mới nhất.
                </span>
              </div>
              <button
                type="button"
                onClick={handleManualRefresh}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kiểm tra lại</span>
              </button>
            </div>
          )}

          {/* Buyer */}
          <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200 min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              NGƯỜI NHẬN (ĐÃ CHE THÔNG TIN NHẠY CẢM)
            </span>
            <p className="text-[13px] font-semibold text-slate-900 mt-1.5 break-words">
              {viewOrder.buyerNameMasked || 'Khách hàng'}
              {viewOrder.phoneMasked ? ` · ${viewOrder.phoneMasked}` : ''}
            </p>
          </div>

          {/* Products */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-3">
              SẢN PHẨM ({orderItems.length})
            </span>
            {orderItems.length > 0 ? (
              <div className="space-y-2.5">
                {orderItems.map((it, idx) => {
                  const thumb = it.image || coverMap[it.product_id];
                  return (
                    <div
                      key={it.id || idx}
                      className="flex items-start gap-4 p-4 rounded-xl border border-slate-200 bg-white"
                    >
                      <div className="w-14 h-14 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={it.name}
                            width={56}
                            height={56}
                            loading="lazy"
                            decoding="async"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-6 h-6 text-slate-400" aria-hidden="true" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1 sm:gap-2">
                          <h4 className="font-bold text-[14px] text-slate-900 break-words">
                            {it.name}
                          </h4>
                          <span className="font-extrabold text-[14px] text-slate-900 shrink-0">
                            {formatMoneyVnd(it.lineTotal)}
                          </span>
                        </div>
                        <p className="text-[12px] text-slate-500 mt-1 break-words">
                          {it.variant ? `${it.variant} · ` : ''}
                          {it.unitPrice ? `${formatMoneyVnd(it.unitPrice)} × ` : 'Số lượng: '}
                          {it.quantity || 1}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 rounded-xl border border-dashed border-slate-200 text-[12px] text-slate-500">
                {loadingDetail
                  ? 'Đang tải danh sách sản phẩm...'
                  : 'Chưa có thông tin chi tiết dòng sản phẩm.'}
              </div>
            )}
          </div>

          {/* Shipping */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                GIAO HÀNG & VẬN ĐƠN
              </span>
              {viewOrder.addressText && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="text-[11px] font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                >
                  {copied ? (
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                      <span>Đã sao chép</span>
                    </span>
                  ) : (
                    'Sao chép địa chỉ'
                  )}
                </button>
              )}
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 min-w-0">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 break-words">
                  {viewOrder.buyerNameMasked || 'Khách hàng'}
                  {viewOrder.phoneMasked ? ` · ${viewOrder.phoneMasked}` : ''}
                </p>
                <p className="text-slate-600 break-words">{displayAddress}</p>
              </div>

              <div className="pt-2 border-t border-slate-200/70">
                {shipmentLoading ? (
                  <p className="text-[12px] text-slate-500">Đang tải thông tin vận đơn...</p>
                ) : shipmentError ? (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[12px] flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{shipmentError}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleManualRefresh}
                      className="px-2.5 py-1 bg-[#4F46E5] text-white text-[11px] font-semibold rounded cursor-pointer shrink-0"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : shipment ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-[#4F46E5] font-semibold text-[12px] flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{getCarrierDisplayName(shipment.carrier)}</span>
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                          getShipmentStatusInfo(shipment.status).badgeClass
                        }`}
                      >
                        {getShipmentStatusInfo(shipment.status).label}
                      </span>
                    </div>
                    {shipment.tracking_code && (
                      <p className="text-[12px] text-slate-600 font-mono break-all">
                        Mã vận đơn: <span className="font-bold text-slate-900">{shipment.tracking_code}</span>
                      </p>
                    )}
                    {shipment.estimated_delivery && (
                      <p className="text-[11px] text-emerald-700 font-medium">
                        Dự kiến giao: {shipment.estimated_delivery.min_date} — {shipment.estimated_delivery.max_date}
                      </p>
                    )}
                    {shipment.timeline && shipment.timeline.length > 0 && (
                      <div className="pt-1.5 space-y-1.5">
                        {shipment.timeline.map((step, idx) => {
                          const stepInfo = getShipmentStatusInfo(step.status);
                          return (
                            <div key={idx} className="flex items-start gap-2 text-[11px]">
                              <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${stepInfo.dotClass}`} />
                              <div>
                                <span className="font-medium text-slate-800">{step.note || stepInfo.label}</span>
                                {step.occurred_at && (
                                  <span className="text-slate-400 ml-1.5">
                                    ({new Date(step.occurred_at).toLocaleString('vi-VN')})
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[12px] text-slate-500">
                    Đơn hàng chưa tạo vận đơn trên hệ thống vận chuyển.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Financial breakdown */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-3">
              CHI TIẾT THANH TOÁN
            </span>
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 text-[12px]">
                <span className="text-slate-500">
                  Phương thức: <strong className="text-slate-800">{viewOrder.payment?.methodLabel || '—'}</strong>
                </span>
                <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${viewOrder.payment?.statusClass || 'bg-slate-100 text-slate-600'}`}>
                  {viewOrder.payment?.statusLabel || 'Chưa xác định'}
                </span>
              </div>

              <div className="flex justify-between text-slate-600">
                <span>Tiền hàng</span>
                <span className="font-semibold text-slate-900">
                  {formatMoneyVnd(amounts.subtotal ?? viewOrder.grandTotal)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Phí vận chuyển</span>
                <span className="font-semibold text-slate-900">
                  {amounts.shippingFee === 0 ? 'Miễn phí' : formatMoneyVnd(amounts.shippingFee)}
                </span>
              </div>
              {amounts.freeshipDiscount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Hỗ trợ vận chuyển (Freeship)</span>
                  <span className="font-semibold">−{formatMoneyVnd(amounts.freeshipDiscount)}</span>
                </div>
              )}
              {amounts.shopDiscount > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Voucher của Shop</span>
                  <span className="font-semibold">−{formatMoneyVnd(amounts.shopDiscount)}</span>
                </div>
              )}
              {amounts.platformDiscount > 0 && (
                <div className="flex justify-between text-indigo-700">
                  <span>Voucher toàn sàn</span>
                  <span className="font-semibold">−{formatMoneyVnd(amounts.platformDiscount)}</span>
                </div>
              )}
              {vouchers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {vouchers.map((v, idx) => (
                    <span
                      key={`${v.code}-${idx}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-semibold border border-indigo-100"
                    >
                      <Tag className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {v.scope}: {v.code} (−{formatMoneyVnd(v.discountAmount)})
                      </span>
                    </span>
                  ))}
                </div>
              )}
              <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                <span className="font-bold text-slate-900 text-[14px]">Tổng giá trị đơn hàng</span>
                <span className="font-extrabold text-[16px] text-emerald-600">
                  {formatMoneyVnd(amounts.grandTotal ?? viewOrder.grandTotal)}
                </span>
              </div>
              {amounts.tax > 0 && (
                <p className="text-[11px] text-slate-400 text-right m-0">
                  Thuế VAT đã tính: {formatMoneyVnd(amounts.tax)}
                </p>
              )}
            </div>
          </div>

          {/* Invoice metadata (GET /seller/orders/{id}/invoice) */}
          {(invoice || invoiceNotice) && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                  <span>THÔNG TIN HÓA ĐƠN ĐIỆN TỬ</span>
                </span>
                {invoice?.status && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                    {invoice.status === 'ISSUED' ? 'Đã phát hành' : invoice.status}
                  </span>
                )}
              </div>
              {invoiceNotice ? (
                <p className="text-[12px] text-amber-800 m-0">{invoiceNotice}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px] text-slate-700 pt-1">
                  <div className="break-words">
                    Số hóa đơn: <strong className="text-slate-900 break-all">{invoice.invoice_number}</strong>
                  </div>
                  <div>
                    Tổng tiền: <strong className="text-slate-900">{formatMoneyVnd(invoice.total_amount)}</strong>
                  </div>
                  {invoice.issued_at && (
                    <div className="sm:col-span-2 text-slate-500">
                      Ngày phát hành: {new Date(invoice.issued_at).toLocaleString('vi-VN')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div>
            {canCancel && (
              <button
                type="button"
                onClick={() => onCancel?.(viewOrder)}
                className="px-4 py-2 border border-rose-200 text-rose-600 hover:bg-rose-50 rounded-lg font-semibold text-[12px] transition-colors cursor-pointer"
              >
                Hủy đơn hàng
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleLoadInvoice}
              disabled={invoiceLoading}
              className="px-3.5 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg font-semibold text-[12px] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{invoiceLoading ? 'Đang tải...' : 'Xem hóa đơn'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg font-semibold text-[12px] transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>In phiếu</span>
            </button>
            {canAccept && (
              <button
                type="button"
                disabled={accepting}
                onClick={async () => {
                  if (acceptingRef.current) return;
                  acceptingRef.current = true;
                  setAccepting(true);
                  try {
                    await onAccept?.(viewOrder);
                  } finally {
                    acceptingRef.current = false;
                    setAccepting(false);
                  }
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg font-semibold text-[12px] shadow-sm transition-colors cursor-pointer"
              >
                {accepting ? 'Đang xác nhận...' : 'Xác nhận đơn'}
              </button>
            )}
            {canShip && (
              <button
                type="button"
                onClick={() => onPrepare?.(viewOrder)}
                className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-semibold text-[12px] shadow-sm transition-colors cursor-pointer"
              >
                Chuẩn bị & Giao hàng
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

OrderDetailModal.propTypes = {
  order: PropTypes.object,
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onAccept: PropTypes.func,
  onPrepare: PropTypes.func,
  onCancel: PropTypes.func,
  isReconcilingExternal: PropTypes.bool,
  onRefreshOrder: PropTypes.func,
};
