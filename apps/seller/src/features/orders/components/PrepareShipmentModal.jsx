import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, Package, Truck, AlertCircle, Clock, RefreshCw } from 'lucide-react';
import {
  getProductCoverMap,
  getSellerOrderById,
  getShipmentCarriers,
} from '../services/seller-order.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const createShipAttemptKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ship-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export default function PrepareShipmentModal({
  order,
  isOpen,
  onClose,
  onConfirm,
  onCheckStatus,
}) {
  const [orderDetail, setOrderDetail] = useState(null);
  const [coverMap, setCoverMap] = useState({});
  const [carriers, setCarriers] = useState([]);
  const [selectedCarrier, setSelectedCarrier] = useState('');
  const [loadingCarriers, setLoadingCarriers] = useState(true);
  const [isPacked, setIsPacked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reconciliationState, setReconciliationState] = useState(null);
  const [carrierLoadError, setCarrierLoadError] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const idempotencyKeyRef = useRef(createShipAttemptKey());

  const orderId = order?.id;

  const loadData = useCallback(async (signal) => {
    if (!orderId) return;
    setLoadingCarriers(true);
    setCarrierLoadError(null);

    try {
      const [carriersRes, detailRes] = await Promise.allSettled([
        getShipmentCarriers(orderId, { signal }),
        getSellerOrderById(orderId, { signal }),
      ]);

      if (signal?.aborted) return;

      if (detailRes.status === 'fulfilled' && detailRes.value) {
        const resolved = detailRes.value;
        setOrderDetail(resolved);
        const ids = (resolved.items || []).map((i) => i.product_id).filter(Boolean);
        if (ids.length > 0) {
          getProductCoverMap(ids, { signal })
            .then((covers) => {
              if (!signal?.aborted) setCoverMap(covers);
            })
            .catch(() => {});
        }
      }

      if (carriersRes.status === 'fulfilled') {
        const carrierList = carriersRes.value?.carriers || [];
        setCarriers(carrierList);
        const firstAvailable = carrierList.find((c) => c.available !== false);
        if (firstAvailable) {
          setSelectedCarrier(firstAvailable.carrier);
        } else if (carrierList.length > 0) {
          setSelectedCarrier(carrierList[0].carrier);
        }
      } else if (!isCancellation(carriersRes.reason)) {
        setCarrierLoadError(
          getSafeErrorMessage(
            carriersRes.reason,
            'Không thể tải biểu phí hãng vận chuyển. Vui lòng thử lại.'
          )
        );
      }
    } catch (err) {
      if (!isCancellation(err) && !signal?.aborted) {
        setCarrierLoadError(
          getSafeErrorMessage(err, 'Không thể tải thông tin bàn giao vận chuyển.')
        );
      }
    } finally {
      if (!signal?.aborted) {
        setLoadingCarriers(false);
      }
    }
  }, [orderId]);

  useEffect(() => {
    if (!isOpen || !orderId) return;
    const controller = new AbortController();
    idempotencyKeyRef.current = createShipAttemptKey();
    Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setReconciliationState(null);
      setSubmitError(null);
      loadData(controller.signal);
    });
    return () => {
      controller.abort();
    };
  }, [isOpen, orderId, loadData]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, submitting, onClose]);

  const handleCarrierChange = (carrierCode) => {
    if (carrierCode !== selectedCarrier && !reconciliationState) {
      idempotencyKeyRef.current = createShipAttemptKey();
    }
    setSubmitError(null);
    setSelectedCarrier(carrierCode);
  };

  if (!isOpen || !order) return null;

  const activeOrder = orderDetail || order;
  const items = Array.isArray(activeOrder.items) ? activeOrder.items : [];

  const handleConfirm = async () => {
    setSubmitError(null);
    if (!selectedCarrier) {
      setSubmitError('Vui lòng chọn đơn vị vận chuyển khả dụng.');
      return;
    }
    if (!isPacked) {
      setSubmitError('Vui lòng xác nhận đã kiểm tra và đóng gói kiện hàng đúng quy cách.');
      return;
    }
    const chosen = carriers.find((c) => c.carrier === selectedCarrier);
    if (chosen && chosen.available === false) {
      setSubmitError(`Đơn vị vận chuyển ${chosen.carrier} hiện không khả dụng cho tuyến này.`);
      return;
    }

    setSubmitting(true);
    try {
      const result = await onConfirm?.({
        ...activeOrder,
        carrier: selectedCarrier,
        carrierName: chosen?.name || selectedCarrier,
        idempotencyKey: idempotencyKeyRef.current,
      });

      if (result?.isPendingReconciliation) {
        setReconciliationState({
          orderId: activeOrder.id,
          carrier: selectedCarrier,
          version: result.version ?? activeOrder.version,
        });
        return;
      }

      onClose();
    } catch (err) {
      if (!isCancellation(err)) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        if (err?.response?.status === 409 || errCode === 'ORDER_VERSION_CONFLICT') {
          idempotencyKeyRef.current = createShipAttemptKey();
          setSubmitError(
            'Trạng thái hoặc phiên bản đơn hàng vừa thay đổi. Hệ thống đã tự đồng bộ phiên bản mới, vui lòng kiểm tra lại và xác nhận.'
          );
          loadData();
          onCheckStatus?.(activeOrder.id);
        } else {
          setSubmitError(
            getSafeErrorMessage(err, 'Không thể bàn giao vận chuyển. Vui lòng thử lại.')
          );
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formatPrice = (val) => {
    if (typeof val !== 'number') return '—';
    return `${val.toLocaleString('vi-VN')} ₫`;
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prepare-shipment-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[640px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div>
            <h2 id="prepare-shipment-title" className="text-[18px] font-bold text-slate-900 tracking-tight uppercase flex items-center gap-2">
              <Truck className="w-5 h-5 text-[#4F46E5]" aria-hidden="true" />
              <span>CHUẨN BỊ HÀNG & BÀN GIAO VẬN CHUYỂN</span>
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Đơn <span className="font-semibold text-slate-800">{activeOrder.orderNumber || activeOrder.id}</span>
              {activeOrder.buyerNameMasked ? ` · Người nhận: ${activeOrder.buyerNameMasked}` : ''}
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

        {/* Content */}
        <div className="p-6 space-y-5 text-[13px] overflow-y-auto">
          {/* Items summary */}
          <div className="space-y-2">
            <span className="block text-[11px] font-bold text-slate-500 uppercase">
              KIỆN HÀNG CẦN ĐÓNG GÓI ({items.length || activeOrder.quantity || 1} sản phẩm)
            </span>
            {items.length > 0 ? (
              <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {items.map((item, idx) => {
                  const thumb = item.image || coverMap[item.product_id];
                  return (
                    <div
                      key={item.id || idx}
                      className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl"
                    >
                      <div className="w-11 h-11 bg-white rounded-lg border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={item.name}
                            width={44}
                            height={44}
                            loading="lazy"
                            decoding="async"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-5 h-5 text-slate-400" aria-hidden="true" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-slate-900 text-[13px] truncate">
                          {item.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {item.variant ? `${item.variant} · ` : ''}
                          SL: x{item.quantity}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="w-11 h-11 bg-white rounded-lg border border-slate-200 flex items-center justify-center shrink-0">
                  <Package className="w-5 h-5 text-slate-500" aria-hidden="true" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-[13px]">
                    {activeOrder.product || `Đơn hàng #${activeOrder.orderNumber || activeOrder.id}`}
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Tổng thu: {(activeOrder.grandTotal || 0).toLocaleString('vi-VN')} ₫
                  </p>
                </div>
              </div>
            )}
          </div>

          {reconciliationState ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
              <div className="flex items-start gap-2.5 text-amber-900">
                <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-[12px] leading-relaxed">
                  <p className="font-bold text-[13px] text-amber-950 m-0">
                    Đang đồng bộ vận đơn (Chờ đối soát)
                  </p>
                  <p className="mt-1 m-0">
                    Hệ thống đã ghi nhận yêu cầu giao cho{' '}
                    <strong>{reconciliationState.carrier}</strong> nhưng đối tác vận chuyển phản hồi chậm (HTTP 202). Không cần gửi lại thao tác để tránh tạo trùng vận đơn.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onCheckStatus?.(activeOrder.id);
                    onClose();
                  }}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[12px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Kiểm tra lại trạng thái đơn</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Carrier selection */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase">
                    CHỌN ĐƠN VỊ VẬN CHUYỂN
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Báo giá theo tuyến thực tế
                  </span>
                </div>

                {loadingCarriers ? (
                  <div className="p-6 text-center text-slate-500 border border-slate-200 rounded-xl bg-slate-50">
                    <div className="inline-block w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mb-1" />
                    <p className="text-[12px]">Đang tra cứu biểu phí vận chuyển khả dụng...</p>
                  </div>
                ) : carrierLoadError ? (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{carrierLoadError}</span>
                    </span>
                    <button
                      type="button"
                      onClick={loadData}
                      className="px-2.5 py-1 bg-rose-600 text-white rounded font-semibold text-[11px] shrink-0 cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : carriers.length === 0 ? (
                  <p className="text-slate-400 text-[12px] italic">Không có hãng vận chuyển khả dụng.</p>
                ) : (
                  <div className="space-y-2.5">
                    {carriers.map((c) => {
                      const isSelected = selectedCarrier === c.carrier;
                      const isAvailable = c.available !== false;
                      return (
                        <div
                          key={c.carrier}
                          role="button"
                          tabIndex={isAvailable ? 0 : -1}
                          onClick={() => isAvailable && handleCarrierChange(c.carrier)}
                          onKeyDown={(e) => {
                            if (isAvailable && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              handleCarrierChange(c.carrier);
                            }
                          }}
                          className={`p-3.5 rounded-xl border transition-all flex items-center justify-between ${
                            !isAvailable
                              ? 'border-slate-200 bg-slate-50/70 opacity-60 cursor-not-allowed'
                              : isSelected
                              ? 'border-[#4F46E5] bg-indigo-50/40 ring-1 ring-[#4F46E5] cursor-pointer'
                              : 'border-slate-200 hover:border-slate-300 bg-white cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="radio"
                              name="carrier_choice"
                              checked={isSelected}
                              disabled={!isAvailable}
                              onChange={() => handleCarrierChange(c.carrier)}
                              className="w-4 h-4 text-[#4F46E5] border-slate-300 focus:ring-[#4F46E5]"
                            />
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 text-[13px]">
                                  {c.name || c.carrier}
                                </span>
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                                  {c.carrier}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                                {c.estimate && (
                                  <span className="flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                                    <span>
                                      Dự kiến {c.estimate.min_days} – {c.estimate.max_days} ngày
                                    </span>
                                  </span>
                                )}
                                {!isAvailable && (
                                  <span className="text-rose-600 font-semibold">
                                    {c.unavailable_reason === 'REGION_NOT_COVERED'
                                      ? 'Chưa phủ sóng tuyến này'
                                      : 'Tạm không khả dụng'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right">
                            {isAvailable ? (
                              <div className="font-extrabold text-[14px] text-[#4F46E5]">
                                {formatPrice(c.fee)}
                              </div>
                            ) : (
                              <div className="text-[12px] text-slate-400 italic">Không hỗ trợ</div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="flex items-start gap-3 p-3.5 bg-amber-50/60 border border-amber-200 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPacked}
                  onChange={(e) => {
                    setIsPacked(e.target.checked);
                    setSubmitError(null);
                  }}
                  className="mt-0.5 w-4 h-4 text-[#4F46E5] rounded border-slate-300 focus:ring-[#4F46E5]"
                />
                <span className="text-[12px] text-amber-900 font-medium">
                  Tôi xác nhận đã kiểm tra đủ sản phẩm và đóng gói đúng quy cách sẵn sàng bàn giao cho hãng vận chuyển.
                </span>
              </label>

              {submitError && (
                <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg font-semibold text-[12px] transition-colors cursor-pointer"
          >
            In phiếu đóng gói
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-slate-500 hover:text-slate-800 text-[12px] font-semibold cursor-pointer"
            >
              Đóng
            </button>
            {!reconciliationState && (
              <button
                type="button"
                disabled={submitting || loadingCarriers || carriers.length === 0}
                onClick={handleConfirm}
                className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 text-white rounded-lg font-bold text-[12px] shadow-sm transition-colors cursor-pointer"
              >
                {submitting ? 'Đang gửi vận đơn...' : 'Xác nhận bàn giao vận chuyển'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

PrepareShipmentModal.propTypes = {
  order: PropTypes.object,
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onConfirm: PropTypes.func,
  onCheckStatus: PropTypes.func,
};
