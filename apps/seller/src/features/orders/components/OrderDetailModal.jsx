import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, Package, Check, CheckCircle2, Truck, AlertCircle } from 'lucide-react';
import StatusBadge from '../../../components/common/StatusBadge';
import { getSellerOrderById, getSellerOrderShipment } from '../services/seller-order.api';
import {
  getShipmentStatusInfo,
  getCarrierDisplayName,
  extractShipmentErrorMessage,
} from '../../../../../../shared/utils/shipment';

function formatMoneyVnd(val) {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'string' && val.includes('₫')) return val;
  const num = Number(val);
  if (Number.isFinite(num)) return `${num.toLocaleString('vi-VN')} ₫`;
  return String(val);
}

export default function OrderDetailModal({ order, isOpen, onClose, onPrepare, onCancel }) {
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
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

  useEffect(() => {
    if (!isOpen || !order?.id) return;
    let ignore = false;
    const timer = setTimeout(() => {
      setLoadingDetail(true);
      getSellerOrderById(order.id)
        .then((res) => {
          if (!ignore && res) setDetail(res);
        })
        .catch(() => {
          // Fallback sang dữ liệu tóm tắt từ bảng
        })
        .finally(() => {
          if (!ignore) setLoadingDetail(false);
        });
    }, 0);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [isOpen, order?.id]);

  if (!isOpen || !order) return null;

  const viewOrder = detail || order;
  const isCancelled =
    viewOrder.status_type === 'cancelled' ||
    viewOrder.status === 'Đã hủy' ||
    viewOrder.status === 'CANCELLED';
  const isPendingOrPreparing =
    viewOrder.status_type === 'pending' || viewOrder.status_type === 'preparing';

  const displayAddress = viewOrder.address || viewOrder.shipping_address || 'Chưa có địa chỉ giao hàng';
  const orderItems = Array.isArray(viewOrder.items) && viewOrder.items.length > 0
    ? viewOrder.items
    : [
        {
          id: viewOrder.sku || 'item-1',
          name: viewOrder.product || 'Sản phẩm đơn hàng',
          sku: viewOrder.sku || '—',
          quantity: viewOrder.quantity || 1,
          amount: viewOrder.cod_amount || viewOrder.amount,
        },
      ];

  const handleCopy = () => {
    if (!viewOrder.address && !viewOrder.shipping_address) return;
    navigator.clipboard.writeText(displayAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[760px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-[18px] font-bold text-slate-900 tracking-tight">
                ĐƠN HÀNG {viewOrder.id}
              </h2>
              <StatusBadge
                status={viewOrder.status || 'Chờ xác nhận'}
                type={viewOrder.status_type || viewOrder.statusType || 'pending'}
              />
            </div>
            <p className="text-[12px] text-slate-500 mt-1">
              {viewOrder.created_at
                ? `Đặt lúc ${new Date(viewOrder.created_at).toLocaleString('vi-VN')}`
                : 'Thông tin chi tiết đơn hàng'}
              {viewOrder.payment_method ? ` · ${viewOrder.payment_method}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body - Scrollable */}
        <div className="p-6 overflow-y-auto space-y-6 text-[13px]">
          {loadingDetail && (
            <div className="text-[12px] text-slate-500 animate-pulse">
              Đang đồng bộ thông tin chi tiết đơn hàng...
            </div>
          )}

          {/* Section: Buyer */}
          <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              NGƯỜI MUA
            </span>
            <p className="text-[13px] font-semibold text-slate-900 mt-1.5">
              {viewOrder.customer || 'Khách hàng'}
              {viewOrder.phone ? ` · ${viewOrder.phone}` : ''}
            </p>
          </div>

          {/* Section: Products */}
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-3">
              SẢN PHẨM ({orderItems.length})
            </span>
            <div className="space-y-2.5">
              {orderItems.map((it, idx) => (
                <div key={it.id || idx} className="flex items-start gap-4 p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="w-14 h-14 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                    <Package className="w-6 h-6 text-slate-400" aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-bold text-[14px] text-slate-900">
                        {it.name || it.title || 'Sản phẩm'}
                      </h4>
                      <span className="font-extrabold text-[14px] text-slate-900 shrink-0">
                        {formatMoneyVnd(it.amount ?? it.price ?? it.subtotal)}
                      </span>
                    </div>
                    <p className="text-[12px] text-slate-500 mt-1">
                      {it.variant ? `${it.variant} · ` : ''}
                      {it.sku || it.seller_sku || '—'} · Số lượng: {it.quantity || 1}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Section: Shipping */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                GIAO HÀNG
              </span>
              {(viewOrder.address || viewOrder.shipping_address) && (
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
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
              <div>
                <p className="font-semibold text-slate-900">
                  {viewOrder.customer || 'Khách hàng'}
                  {viewOrder.phone ? ` · ${viewOrder.phone}` : ''}
                </p>
                <p className="text-slate-600">{displayAddress}</p>
                {viewOrder.carrier && !shipment && (
                  <p className="text-[#4F46E5] font-medium pt-1 text-[12px]">
                    Đơn vị vận chuyển: {viewOrder.carrier}
                  </p>
                )}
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
              THANH TOÁN
            </span>
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
              <div className="flex justify-between text-slate-600">
                <span>Tiền hàng</span>
                <span className="font-semibold text-slate-900">
                  {formatMoneyVnd(viewOrder.subtotal ?? viewOrder.cod_amount ?? viewOrder.amount)}
                </span>
              </div>
              {viewOrder.discount !== undefined && (
                <div className="flex justify-between text-slate-600">
                  <span>Giảm giá / Voucher</span>
                  <span className="text-rose-600 font-semibold">
                    −{formatMoneyVnd(viewOrder.discount)}
                  </span>
                </div>
              )}
              {viewOrder.platform_fee !== undefined && (
                <div className="flex justify-between text-slate-600">
                  <span>Phí nền tảng</span>
                  <span className="text-rose-600 font-semibold">
                    −{formatMoneyVnd(viewOrder.platform_fee)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
                <span className="font-bold text-slate-900 text-[14px]">Tổng thanh toán / thu hộ</span>
                <span className="font-extrabold text-[16px] text-emerald-600">
                  {formatMoneyVnd(viewOrder.net_amount ?? viewOrder.cod_amount ?? viewOrder.amount)}
                </span>
              </div>
            </div>
          </div>

          {viewOrder.buyer_note && (
            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-lg text-[12px] text-amber-800">
              <strong>Ghi chú người mua:</strong> {viewOrder.buyer_note}
            </div>
          )}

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
