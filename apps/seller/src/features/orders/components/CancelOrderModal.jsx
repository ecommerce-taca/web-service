import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, AlertTriangle, ShieldAlert } from 'lucide-react';
import { cancelSellerOrder, getSellerOrderById } from '../services/seller-order.api';
import { formatSellerCancelReason } from '../utils/sellerOrderAdapter';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const CANCEL_REASONS = [
  { value: 'OUT_OF_STOCK', label: 'Hết hàng trong kho' },
  { value: 'CUSTOMER_REQUEST', label: 'Khách hàng liên hệ yêu cầu hủy đơn' },
  { value: 'UNDELIVERABLE_AREA', label: 'Địa chỉ giao hàng ngoài vùng hỗ trợ vận chuyển' },
  { value: 'SELLER_REQUEST', label: 'Lý do vận hành khác từ phía người bán' },
];

const createAttemptKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `cancel-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function CancelOrderForm({ order, onClose, onSuccess, onRefreshOrder }) {
  const needsVersionFetch = Boolean(
    order?.id && (order?.isSummaryOnly || order?.version === undefined || order?.version === null)
  );
  const [reason, setReason] = useState('OUT_OF_STOCK');
  const [customNote, setCustomNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [loadingVersion, setLoadingVersion] = useState(needsVersionFetch);
  const [resolvedVersion, setResolvedVersion] = useState(
    needsVersionFetch ? null : (order?.version ?? null)
  );
  const [error, setError] = useState(null);
  const idempotencyKeyRef = useRef(createAttemptKey());

  const effectiveVersion =
    resolvedVersion !== null && resolvedVersion !== undefined
      ? resolvedVersion
      : needsVersionFetch
        ? null
        : (order?.version ?? null);

  useEffect(() => {
    if (!needsVersionFetch || !order?.id) return undefined;
    const controller = new AbortController();
    getSellerOrderById(order.id, { signal: controller.signal })
      .then((detail) => {
        if (controller.signal.aborted) return;
        if (detail && detail.version !== undefined && detail.version !== null) {
          setResolvedVersion(detail.version);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && !isCancellation(err)) {
          setError(
            getSafeErrorMessage(
              err,
              'Không thể đồng bộ phiên bản mới nhất của đơn hàng. Vui lòng thử lại.'
            )
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingVersion(false);
        }
      });
    return () => controller.abort();
  }, [needsVersionFetch, order?.id]);

  useEffect(() => {
    idempotencyKeyRef.current = createAttemptKey();
  }, [order?.id, order?.version, effectiveVersion, reason, customNote]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [submitting, onClose]);

  const selectedReasonLabel =
    CANCEL_REASONS.find((r) => r.value === reason)?.label || reason;
  const formattedReason = formatSellerCancelReason(selectedReasonLabel, customNote);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      let orderVersion = effectiveVersion;
      if (orderVersion === undefined || orderVersion === null) {
        const freshDetail = await getSellerOrderById(order.id);
        orderVersion = freshDetail?.version ?? order.version ?? 1;
        setResolvedVersion(orderVersion);
      }
      const result = await cancelSellerOrder(order.id, {
        reason: formattedReason,
        version: orderVersion,
        idempotencyKey: idempotencyKeyRef.current,
      });

      if (onSuccess) {
        onSuccess(result || { order_id: order.id, reason: formattedReason });
      }
      onClose();
    } catch (err) {
      if (isCancellation(err)) return;
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      const errReason =
        err?.response?.data?.error?.details?.reason || err?.response?.data?.details?.reason;
      if (
        errCode === 'ORDER_VERSION_CONFLICT' ||
        (err?.response?.status === 409 &&
          errReason !== 'SHOP_WAREHOUSE_MISSING' &&
          errCode !== 'ORDER_STATE_INVALID' &&
          errCode !== 'ORDER_CANCEL_NOT_ALLOWED' &&
          errCode !== 'ORDER_IDEMPOTENCY_CONFLICT')
      ) {
        idempotencyKeyRef.current = createAttemptKey();
        try {
          const freshDetail = await getSellerOrderById(order.id);
          if (freshDetail && freshDetail.version !== undefined && freshDetail.version !== null) {
            setResolvedVersion(freshDetail.version);
          }
        } catch {
          // Best-effort refresh inside modal; table refresh still runs below
        }
        setError(
          'Phiên bản đơn hàng vừa thay đổi trên hệ thống. Đã đồng bộ lại dữ liệu mới, vui lòng kiểm tra và xác nhận hủy lại nếu cần.'
        );
        onRefreshOrder?.();
      } else {
        setError(getSafeErrorMessage(err, 'Không thể hủy đơn hàng vào lúc này. Vui lòng thử lại.'));
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="seller-cancel-order-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[520px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-rose-50/60 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-rose-100 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-rose-600" aria-hidden="true" />
            </div>
            <div>
              <h2 id="seller-cancel-order-title" className="text-[17px] font-bold text-slate-900 tracking-tight">
                XÁC NHẬN HỦY ĐƠN HÀNG
              </h2>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Mã đơn: <span className="font-semibold text-slate-800">{order.orderNumber || order.id}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-6 space-y-5 text-[13px]">
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-[12px] text-amber-900 leading-relaxed">
                <strong>Lưu ý vận hành:</strong> Chỉ hủy được đơn ở trạng thái{' '}
                <strong>Chờ xác nhận</strong> hoặc{' '}
                <strong>Đang chuẩn bị</strong> trước khi bàn giao vận chuyển. Tồn kho và khoản thanh toán sẽ được hoàn tự động.
              </div>
            </div>

            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] font-medium">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="cancel-reason-select" className="block text-[11px] font-bold text-slate-700 uppercase mb-2">
                LÝ DO HỦY ĐƠN (BẮT BUỘC)
              </label>
              <select
                id="cancel-reason-select"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-lg text-slate-800 text-[13px] font-medium focus:outline-none focus:border-[#4F46E5]"
              >
                {CANCEL_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="cancel-note-input" className="block text-[11px] font-bold text-slate-700 uppercase">
                  CHI TIẾT LÝ DO (TÙY CHỌN)
                </label>
                <span className="text-[11px] text-slate-400">
                  {formattedReason.length}/500 ký tự
                </span>
              </div>
              <textarea
                id="cancel-note-input"
                rows={3}
                maxLength={420}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="Ghi chú cụ thể sẽ được gộp vào lý do hủy gửi về hệ thống..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 text-[12px] focus:outline-none focus:border-[#4F46E5] focus:bg-white resize-none"
              />
            </div>
          </div>

          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0 mt-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-slate-600 hover:text-slate-800 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Quay lại
            </button>
            <button
              type="submit"
              disabled={submitting || loadingVersion}
              className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg font-bold text-[12px] shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              {submitting || loadingVersion ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{loadingVersion ? 'Đang đồng bộ...' : 'Đang xử lý...'}</span>
                </>
              ) : (
                <span>Xác nhận hủy đơn</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

CancelOrderForm.propTypes = {
  order: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  onRefreshOrder: PropTypes.func,
};

export default function CancelOrderModal({ order, isOpen, onClose, onSuccess, onRefreshOrder }) {
  if (!isOpen || !order) return null;
  return (
    <CancelOrderForm
      key={order.id || 'cancel'}
      order={order}
      onClose={onClose}
      onSuccess={onSuccess}
      onRefreshOrder={onRefreshOrder}
    />
  );
}

CancelOrderModal.propTypes = {
  order: PropTypes.object,
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  onRefreshOrder: PropTypes.func,
};
