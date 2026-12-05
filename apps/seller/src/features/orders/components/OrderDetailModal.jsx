import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, MessageSquare, Package, Check, CheckCircle2, Truck, AlertCircle } from 'lucide-react';
import StatusBadge from '../../../components/common/StatusBadge';
import { getSellerOrderShipment } from '../services/seller-order.api';
import {
  getShipmentStatusInfo,
  getCarrierDisplayName,
  extractShipmentErrorMessage,
} from '../../../../../../shared/utils/shipment';

export default function OrderDetailModal({ order, isOpen, onClose, onPrepare, onCancel }) {
  const [copied, setCopied] = useState(false);
  const [actionDone, setActionDone] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [shipmentLoading, setShipmentLoading] = useState(false);
  const [shipmentError, setShipmentError] = useState('');
  const [shipmentReloadTick, setShipmentReloadTick] = useState(0);

  const orderId = order?.id;

  useEffect(() => {
    if (!isOpen || !orderId) return;
    const controller = new AbortController();
    let ignore = false;

    Promise.resolve().then(() => {
      if (ignore) return;
      setShipmentLoading(true);
      setShipmentError('');
      return getSellerOrderShipment(orderId, { signal: controller.signal });
    })
      .then((data) => {
        if (!ignore && data !== undefined) {
          setShipment(data);
        }
      })
      .catch((err) => {
        if (ignore || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        setShipment(null);
        setShipmentError(extractShipmentErrorMessage(err));
      })
      .finally(() => {
        if (!ignore) {
          setShipmentLoading(false);
        }
      });

    return () => {
      ignore = true;
      controller.abort();
    };
  }, [isOpen, orderId, shipmentReloadTick]);

  if (!isOpen || !order) return null;

  const isCancelled = order.status_type === 'cancelled' || order.status === 'Đã hủy' || order.status === 'CANCELLED';
  const isPendingOrPreparing = order.status_type === 'pending' || order.status_type === 'preparing';

  const handleCopy = () => {
    navigator.clipboard.writeText(order.address || '28 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP.HCM');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200">
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[760px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-[18px] font-bold text-slate-900 tracking-tight">
                ĐƠN HÀNG {order.id || '#TACA2408271'}
              </h2>
              <StatusBadge
                status={order.status || 'Chờ xác nhận'}
                type={order.status_type || order.statusType || 'pending'}
              />
            </div>
            <p className="text-[12px] text-slate-500 mt-1">
              Đặt lúc 14:22 · 26/08/2026 · Thanh toán khi nhận hàng (COD)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body - Scrollable */}
        <div className="p-6 overflow-y-auto space-y-6 text-[13px]">
          {/* Section: Buyer */}
          <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                NGƯỜI MUA
              </span>
              <button
                type="button"
                onClick={() => alert(`Mở khung chat với ${order.customer || 'Nguyễn Minh Anh'}`)}
                className="text-[11px] font-semibold text-[#4F46E5] hover:underline flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chat với buyer</span>
              </button>
            </div>
            <p className="text-[13px] font-semibold text-slate-900 mt-1.5">
              {order.customer || 'Nguyễn Minh Anh'} · <span className="text-amber-600 font-bold">Taca Gold</span> · 42 đơn · 0 tranh chấp
            </p>
          </div>

          {/* Section: Products */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-3">
              SẢN PHẨM
            </span>
            <div className="flex items-start gap-4 p-4 rounded-xl border border-slate-200 bg-white">
              <div className="w-16 h-16 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                <Package className="w-7 h-7 text-slate-400" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <div className="flex items-start justify-between">
                  <h4 className="font-bold text-[14px] text-slate-900">
                    {order.product || 'iPhone 16 Pro Max 256GB'}
                  </h4>
                  <span className="font-extrabold text-[14px] text-slate-900">
                    {order.cod_amount || order.amount || '29.490.000 ₫'}
                  </span>
                </div>
                <p className="text-[12px] text-slate-500 mt-1">
                  Titan tự nhiên · {order.sku || 'SKU IP16PM-256-NAT'} · x{order.quantity || 1}
                </p>
                <div className="mt-2 text-[11px] text-emerald-700 font-medium">
                  Kho sau đơn: 37 sản phẩm
                </div>
              </div>
            </div>
          </div>

          {/* Section: Shipping */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                GIAO HÀNG
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="text-[11px] font-semibold text-[#4F46E5] hover:underline"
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
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
              <div>
                <p className="font-semibold text-slate-900">
                  {order.customer || 'Người mua'} {order.phone ? `· ${order.phone}` : ''}
                </p>
                {order.address && <p className="text-slate-600">{order.address}</p>}
              </div>

              <div className="pt-2 border-t border-slate-200/70">
                {shipmentLoading ? (
                  <p className="text-[12px] text-slate-500">Đang tải thông tin vận đơn...</p>
                ) : shipmentError ? (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[12px] flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{shipmentError}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShipmentReloadTick((t) => t + 1)}
                      className="px-2.5 py-1 bg-[#4F46E5] text-white text-[11px] font-semibold rounded cursor-pointer shrink-0"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : shipment ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-[#4F46E5] font-semibold text-[12px] flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5" />
                        <span>{getCarrierDisplayName(shipment.carrier)}</span>
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${getShipmentStatusInfo(shipment.status).badgeClass}`}>
                        {getShipmentStatusInfo(shipment.status).label}
                      </span>
                    </div>
                    {shipment.tracking_code && (
                      <p className="text-[12px] text-slate-600 font-mono">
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

          {/* Section: Financial breakdown */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-3">
              THANH TOÁN & ĐỐI SOÁT
            </span>
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
              <div className="flex justify-between text-slate-600">
                <span>Giá sản phẩm</span>
                <span className="font-semibold text-slate-900">29.490.000 ₫</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Voucher shop</span>
                <span className="text-rose-600 font-semibold">−300.000 ₫</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Phí nền tảng (5%)</span>
                <span className="text-rose-600 font-semibold">−1.459.500 ₫</span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                <span className="font-bold text-slate-900 text-[14px]">Doanh thu dự kiến</span>
                <span className="font-extrabold text-[16px] text-emerald-600">27.730.500 ₫</span>
              </div>
            </div>
          </div>

          {/* Buyer note */}
          <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-lg text-[12px] text-amber-800">
            <strong>Ghi chú người mua:</strong> Gọi trước khi giao.
          </div>

          {actionDone && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 font-semibold text-[13px] text-center flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{actionDone}</span>
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          {!isCancelled && isPendingOrPreparing ? (
            <button
              type="button"
              onClick={() => {
                if (onCancel) {
                  onCancel(order);
                } else {
                  setActionDone('Đã gửi yêu cầu từ chối đơn hàng.');
                }
              }}
              className="px-4 py-2 border border-rose-200 text-rose-600 hover:bg-rose-50 rounded-lg font-semibold text-[12px] transition-colors cursor-pointer"
            >
              Hủy / Từ chối đơn
            </button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg font-semibold text-[12px] transition-colors cursor-pointer"
            >
              In phiếu
            </button>
            {!isCancelled && isPendingOrPreparing && (
              <button
                type="button"
                onClick={() => {
                  if (onPrepare) {
                    onPrepare(order);
                  } else {
                    setActionDone('Đã xác nhận & chuyển sang bước chuẩn bị hàng.');
                  }
                }}
                className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-semibold text-[12px] shadow-sm transition-colors cursor-pointer"
              >
                Xác nhận & chuẩn bị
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
  onPrepare: PropTypes.func,
  onCancel: PropTypes.func,
};
