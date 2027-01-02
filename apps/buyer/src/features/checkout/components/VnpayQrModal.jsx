import { useState, useEffect, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { Modal, Button } from '@taca/ui-components';
import { paymentApi } from '../../payment/services/payment.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { CheckCircle2, AlertCircle, Clock, Loader2, ExternalLink, QrCode, Copy, Check } from 'lucide-react';

export default function VnpayQrModal({
  isOpen,
  onClose,
  paymentId,
  orderId,
  orders = [],
  amount = null,
  expiresAt,
  qrPayload = '',
  paymentUrl = '',
  onPaymentSuccess
}) {
  const [timeLeft, setTimeLeft] = useState(15 * 60);
  const [paymentStatus, setPaymentStatus] = useState('PENDING'); // PENDING | SUCCESS | EXPIRED | FAILED | CANCELLED | REFUNDED | PENDING_COD
  const [isVerifying, setIsVerifying] = useState(false);
  const [isAmountLoading, setIsAmountLoading] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState('');
  const [liveQrPayload, setLiveQrPayload] = useState(qrPayload || '');
  const [livePaymentUrl, setLivePaymentUrl] = useState(paymentUrl || '');
  const [serverAmount, setServerAmount] = useState(null);
  const [serverOrders, setServerOrders] = useState([]);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const pollingRef = useRef(null);
  const successTimeoutRef = useRef(null);
  const copyTimeoutRef = useRef(null);
  const abortControllerRef = useRef(null);
  const isMountedRef = useRef(true);
  const hasNotifiedSuccessRef = useRef(false);
  const hasInitialQrRef = useRef(Boolean(qrPayload || paymentUrl));
  const onPaymentSuccessRef = useRef(onPaymentSuccess);

  useEffect(() => {
    onPaymentSuccessRef.current = onPaymentSuccess;
  }, [onPaymentSuccess]);

  useEffect(() => {
    hasInitialQrRef.current = Boolean(qrPayload || paymentUrl);
  }, [qrPayload, paymentUrl]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pollingRef.current) clearTimeout(pollingRef.current);
      if (successTimeoutRef.current) clearTimeout(successTimeoutRef.current);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  // Khởi tạo / reset trạng thái khi mở modal hoặc đổi giao dịch
  useEffect(() => {
    if (!isOpen) {
      if (pollingRef.current) clearTimeout(pollingRef.current);
      if (successTimeoutRef.current) clearTimeout(successTimeoutRef.current);
      abortControllerRef.current?.abort();
      return;
    }

    hasNotifiedSuccessRef.current = false;
    setLiveQrPayload(qrPayload || '');
    setLivePaymentUrl(paymentUrl || '');
    setServerAmount(null);
    setServerOrders([]);
    setIsAmountLoading(Boolean(isOpen && paymentId && (amount === null || amount === undefined || amount === '')));
    setCopiedPayload(false);

    if (expiresAt) {
      const expireTime = new Date(expiresAt).getTime();
      if (Number.isFinite(expireTime)) {
        const remainingSeconds = Math.max(0, Math.floor((expireTime - Date.now()) / 1000));
        setTimeLeft(remainingSeconds);
        setPaymentStatus(remainingSeconds <= 0 ? 'EXPIRED' : 'PENDING');
      } else {
        setTimeLeft(15 * 60);
        setPaymentStatus('PENDING');
      }
    } else {
      setTimeLeft(15 * 60);
      setPaymentStatus('PENDING');
    }

    setIsVerifying(false);
    setVerifyMessage('');
  }, [isOpen, expiresAt, paymentId, qrPayload, paymentUrl, amount]);

  // Bộ đếm ngược thời gian hiệu lực
  useEffect(() => {
    if (!isOpen || paymentStatus !== 'PENDING') return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setPaymentStatus('EXPIRED');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isOpen, paymentStatus]);

  // Kiểm tra trạng thái thanh toán từ backend
  const checkStatus = useCallback(async (manual = false) => {
    if (!paymentId || hasNotifiedSuccessRef.current || paymentStatus !== 'PENDING') return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (manual) {
      setIsVerifying(true);
      setVerifyMessage('Đang kiểm tra kết quả giao dịch với cổng VNPAY...');
    }
    if (serverAmount === null) {
      setIsAmountLoading(true);
    }

    try {
      if (manual && isMockMode()) {
        await paymentApi.confirmMockPaymentSuccess(paymentId);
      }

      const res = await paymentApi.getPaymentStatus(paymentId, { signal: controller.signal });
      if (!isMountedRef.current || controller.signal.aborted) return;

      const data = res?.data?.data || res?.data || {};
      if (data.qr_payload) setLiveQrPayload(data.qr_payload);
      if (data.payment_url) setLivePaymentUrl(data.payment_url);
      if (data.amount !== undefined && data.amount !== null && data.amount !== '' && Number.isFinite(Number(data.amount))) {
        setServerAmount(Number(data.amount));
      }
      if (Array.isArray(data.orders) && data.orders.length > 0) {
        setServerOrders(data.orders);
      }

      const currentStatus = String(data?.status || '').toUpperCase();

      if (currentStatus === 'SUCCESS') {
        setPaymentStatus('SUCCESS');
        setVerifyMessage('Xác nhận thanh toán thành công!');
        if (pollingRef.current) clearTimeout(pollingRef.current);

        if (!hasNotifiedSuccessRef.current) {
          hasNotifiedSuccessRef.current = true;
          successTimeoutRef.current = setTimeout(() => {
            if (!isMountedRef.current) return;
            onPaymentSuccessRef.current?.({ paymentId, orderId, data });
          }, 1200);
        }
      } else if (currentStatus === 'EXPIRED') {
        setPaymentStatus('EXPIRED');
        setVerifyMessage('Mã QR đã hết hạn hiệu lực.');
        if (pollingRef.current) clearTimeout(pollingRef.current);
      } else if (currentStatus === 'FAILED') {
        setPaymentStatus('FAILED');
        setVerifyMessage('Giao dịch thanh toán không thành công.');
      } else if (currentStatus === 'CANCELLED') {
        setPaymentStatus('CANCELLED');
        setVerifyMessage('Giao dịch thanh toán đã bị hủy.');
      } else if (currentStatus === 'REFUNDED' || currentStatus === 'PARTIALLY_REFUNDED') {
        setPaymentStatus(currentStatus);
        setVerifyMessage(
          currentStatus === 'PARTIALLY_REFUNDED'
            ? 'Giao dịch này đã được hoàn tiền một phần.'
            : 'Giao dịch này đã được hoàn tiền.'
        );
        if (pollingRef.current) clearTimeout(pollingRef.current);
      } else if (currentStatus === 'PENDING_COD') {
        setPaymentStatus('PENDING_COD');
        setVerifyMessage('Đơn hàng sử dụng phương thức thanh toán khi nhận hàng (COD).');
        if (pollingRef.current) clearTimeout(pollingRef.current);
      } else if (manual) {
        setVerifyMessage('Chưa nhận được giao dịch từ ngân hàng. Vui lòng hoàn tất thanh toán trên ứng dụng ngân hàng.');
      }
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      if (manual) {
        setVerifyMessage(
          getSafeErrorMessage(err, 'Không thể kết nối đến máy chủ thanh toán. Vui lòng thử lại.')
        );
      }
    } finally {
      if (isMountedRef.current && abortControllerRef.current === controller) {
        setIsAmountLoading(false);
        if (manual) {
          setIsVerifying(false);
        }
      }
    }
  }, [paymentId, orderId, paymentStatus, serverAmount]);

  // Tự động Polling có Exponential Backoff: 2.5s (2 phút đầu), 5s (phút 2-5), 10s (sau 5 phút)
  useEffect(() => {
    if (!isOpen || !paymentId || paymentStatus !== 'PENDING') return;

    let cancelled = false;
    const startedAt = Date.now();

    const scheduleNext = () => {
      if (cancelled) return;
      const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000);
      const intervalMs = elapsedSeconds < 120 ? 2500 : elapsedSeconds < 300 ? 5000 : 10000;

      pollingRef.current = setTimeout(async () => {
        if (cancelled) return;
        await checkStatus(false);
        if (!cancelled) scheduleNext();
      }, intervalMs);
    };

    // Lấy qr_payload / payment_url / amount authoritative ngay nếu chưa có sẵn
    if (!hasInitialQrRef.current || serverAmount === null) {
      checkStatus(false);
    }
    scheduleNext();

    return () => {
      cancelled = true;
      if (pollingRef.current) {
        clearTimeout(pollingRef.current);
      }
    };
  }, [isOpen, paymentId, paymentStatus, serverAmount, checkStatus]);

  // Hỗ trợ phím tắt Enter để kiểm tra thanh toán (tránh cướp Enter khi focus nằm trên button/link/input)
  useEffect(() => {
    if (!isOpen || paymentStatus !== 'PENDING') return;

    const handleKeyDown = (e) => {
      if (e.key !== 'Enter') return;
      const tag = e.target?.tagName;
      if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }
      e.preventDefault();
      checkStatus(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, paymentStatus, checkStatus]);

  if (!isOpen) return null;

  const safeTimeLeft = Number.isFinite(timeLeft) && timeLeft >= 0 ? timeLeft : 0;
  const minutes = Math.floor(safeTimeLeft / 60);
  const seconds = safeTimeLeft % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const parsedPropAmount =
    amount !== null && amount !== undefined && amount !== '' && Number.isFinite(Number(amount)) && Number(amount) > 0
      ? Number(amount)
      : null;
  const authoritativeAmount = serverAmount !== null && serverAmount > 0 ? serverAmount : parsedPropAmount;
  const rawOrders = serverOrders.length > 0 ? serverOrders : Array.isArray(orders) ? orders : [];
  const seenOrderKeys = new Set();
  const displayOrders = [];
  for (const item of rawOrders) {
    const id = item?.order_id ?? item?.orderId ?? item?.id;
    const key = id ? String(id) : '';
    if (!key || seenOrderKeys.has(key)) continue;
    seenOrderKeys.add(key);
    displayOrders.push({
      id: key,
      label: item?.order_number || item?.orderNumber || key.slice(0, 8),
      amount:
        item?.amount !== undefined && item?.amount !== null && item?.amount !== '' && Number.isFinite(Number(item.amount))
          ? Number(item.amount)
          : null,
    });
  }
  const activeUrl = livePaymentUrl || (liveQrPayload && /^https?:\/\//i.test(liveQrPayload) ? liveQrPayload : '');
  const isImageQr = Boolean(
    liveQrPayload && /^data:image\/|^https?:\/\/.+\.(png|jpg|jpeg|svg|webp)(\?|$)/i.test(liveQrPayload)
  );

  const handleCopyPayload = async () => {
    if (!liveQrPayload || typeof navigator?.clipboard?.writeText !== 'function') return;
    try {
      await navigator.clipboard.writeText(liveQrPayload);
      setCopiedPayload(true);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => {
        if (isMountedRef.current) setCopiedPayload(false);
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="THANH TOÁN VNPAY QR">
      <div className="p-5 sm:p-6 flex flex-col items-center max-w-sm mx-auto text-center">
        <p className="text-[11px] text-[#475569] mb-4 w-full font-medium">
          Quét mã bằng ứng dụng ngân hàng hoặc mở cổng VNPAY để thanh toán
        </p>

        {/* Khung QR Code */}
        <div className="w-[240px] sm:w-[270px] h-[240px] sm:h-[270px] bg-slate-900 p-3.5 rounded-2xl flex items-center justify-center mb-4 shadow-md relative overflow-hidden">
          {paymentStatus === 'SUCCESS' ? (
            <div className="w-full h-full bg-emerald-50 rounded-xl flex flex-col items-center justify-center p-4 animate-in zoom-in-95">
              <CheckCircle2 className="w-16 h-16 text-emerald-600 mb-2 animate-bounce" />
              <span className="text-emerald-800 font-extrabold text-[14px]">Thanh toán thành công!</span>
              <span className="text-emerald-600 text-[11px] mt-1 font-medium">Đang chuyển đến đơn hàng...</span>
            </div>
          ) : paymentStatus === 'EXPIRED' ? (
            <div className="w-full h-full bg-amber-50 rounded-xl flex flex-col items-center justify-center p-4">
              <AlertCircle className="w-14 h-14 text-amber-500 mb-2" />
              <span className="text-amber-800 font-extrabold text-[13px]">Mã QR đã hết hạn</span>
              <span className="text-amber-700 text-[11px] mt-1">Vui lòng đóng modal và thanh toán lại trong Chi tiết đơn hàng</span>
            </div>
          ) : paymentStatus === 'FAILED' || paymentStatus === 'CANCELLED' ? (
            <div className="w-full h-full bg-rose-50 rounded-xl flex flex-col items-center justify-center p-4">
              <AlertCircle className="w-14 h-14 text-rose-500 mb-2" />
              <span className="text-rose-800 font-extrabold text-[13px]">
                {paymentStatus === 'CANCELLED' ? 'Giao dịch đã hủy' : 'Thanh toán thất bại'}
              </span>
              <span className="text-rose-700 text-[11px] mt-1">
                {paymentStatus === 'CANCELLED'
                  ? 'Giao dịch thanh toán đã bị hủy. Bạn có thể kiểm tra lại trong Chi tiết đơn hàng.'
                  : 'Giao dịch bị từ chối hoặc gián đoạn. Vui lòng thử thanh toán lại từ Chi tiết đơn hàng.'}
              </span>
            </div>
          ) : paymentStatus === 'REFUNDED' || paymentStatus === 'PARTIALLY_REFUNDED' || paymentStatus === 'PENDING_COD' ? (
            <div className="w-full h-full bg-slate-50 rounded-xl flex flex-col items-center justify-center p-4">
              <CheckCircle2 className="w-14 h-14 text-slate-500 mb-2" />
              <span className="text-slate-800 font-extrabold text-[13px]">
                {paymentStatus === 'REFUNDED'
                  ? 'Giao dịch đã hoàn tiền'
                  : paymentStatus === 'PARTIALLY_REFUNDED'
                    ? 'Đã hoàn tiền một phần'
                    : 'Thanh toán khi nhận hàng'}
              </span>
              <span className="text-slate-600 text-[11px] mt-1">
                {paymentStatus === 'PENDING_COD'
                  ? 'Đơn hàng thanh toán COD không cần quét mã VNPAY.'
                  : 'Khoản thanh toán này đã được hoàn lại. Vui lòng kiểm tra trong Chi tiết đơn hàng.'}
              </span>
            </div>
          ) : (
            <div className="w-full h-full bg-white rounded-xl flex flex-col items-center justify-center p-3 relative text-center">
              {isImageQr ? (
                <img
                  src={liveQrPayload}
                  alt="Mã QR thanh toán VNPAY"
                  width={240}
                  height={240}
                  decoding="async"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-full h-full object-contain"
                />
              ) : !isMockMode() && !activeUrl && !liveQrPayload ? (
                <div className="flex flex-col items-center justify-center gap-2 p-2.5 w-full">
                  <AlertCircle className="w-12 h-12 text-amber-500" aria-hidden="true" />
                  <span className="text-[12px] font-bold text-slate-800">
                    Không thể mở lại liên kết VNPAY cũ
                  </span>
                  <span className="text-[11px] text-slate-600 leading-relaxed">
                    Liên kết thanh toán chỉ hiển thị ngay lúc đặt hàng. Nếu bạn đã chuyển khoản, bấm &quot;Kiểm tra thanh toán&quot;; nếu chưa, vui lòng hủy đơn và đặt lại.
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 p-2 w-full">
                  <QrCode className="w-16 h-16 text-[#0A68FF]" aria-hidden="true" />
                  <span className="text-[11px] font-bold text-slate-800">
                    {isMockMode() ? 'VNPAY QR (Chế độ Mock)' : 'Cổng thanh toán VNPAY'}
                  </span>
                  {liveQrPayload && !/^https?:\/\//i.test(liveQrPayload) && (
                    <button
                      type="button"
                      onClick={handleCopyPayload}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#0A68FF] bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded border border-blue-200 cursor-pointer"
                    >
                      {copiedPayload ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedPayload ? 'Đã sao chép mã QR' : 'Sao chép chuỗi QR'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {activeUrl && authoritativeAmount !== null && paymentStatus === 'PENDING' && (
          <a
            href={activeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full mb-3 py-2.5 px-4 rounded-lg bg-[#0A68FF] hover:bg-[#0855D2] text-white font-bold text-[12px] flex items-center justify-center gap-1.5 no-underline transition-colors"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            <span>Mở cổng thanh toán VNPAY</span>
          </a>
        )}

        {/* Số tiền thanh toán chuẩn Penpot 18px #e11d48 — ưu tiên data.amount từ GET /payments/{id} */}
        <div className="flex flex-col gap-1.5 w-full mb-3 px-3 py-2.5 bg-slate-50 rounded-lg text-sm border border-taca-border">
          <div className="flex justify-between items-center w-full">
            <span className="text-taca-text-muted font-medium text-[12px]">
              {displayOrders.length > 1
                ? `Tổng thanh toán (${displayOrders.length} đơn con):`
                : 'Số tiền thanh toán:'}
            </span>
            <span className="font-extrabold text-[#e11d48] text-[18px]">
              {authoritativeAmount !== null
                ? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(authoritativeAmount)
                : isAmountLoading
                  ? 'Đang cập nhật...'
                  : 'Chưa xác định'}
            </span>
          </div>
          {displayOrders.length > 1 && (
            <div className="pt-1.5 border-t border-slate-200/80 text-left space-y-1">
              <p className="text-[10px] font-semibold text-slate-500 m-0">
                Giao dịch này gộp thanh toán cho các đơn hàng:
              </p>
              <div className="max-h-20 overflow-y-auto space-y-0.5">
                {displayOrders.map((ord) => (
                  <div key={ord.id} className="flex items-center justify-between text-[11px] text-slate-700">
                    <span className="font-mono truncate">{ord.label}</span>
                    {ord.amount !== null && (
                      <span className="tabular-nums font-medium">
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(ord.amount)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Thanh đếm ngược chỉ hiển thị khi giao dịch đang chờ */}
        {paymentStatus === 'PENDING' && (
          <div className="w-full bg-[#eef2ff] text-[#4f46e5] font-semibold text-[12px] py-2.5 px-3 rounded-lg mb-4 flex items-center justify-center gap-1.5 border border-indigo-100">
            <Clock className="w-4 h-4 text-[#4f46e5]" />
            <span>Mã còn hiệu lực trong <strong className="font-extrabold">{timeFormatted}</strong></span>
          </div>
        )}

        {/* Thông báo tiến trình xác thực */}
        {verifyMessage && (
          <div className="text-[11px] font-medium text-slate-600 mb-3 animate-in fade-in">
            {verifyMessage}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col gap-2 w-full">
          <div className="flex gap-3 w-full">
            <Button
              variant="secondary"
              onClick={onClose}
              className="flex-1 h-11 text-xs font-semibold"
            >
              Đóng
            </Button>
            <Button
              variant="primary"
              disabled={isVerifying || paymentStatus !== 'PENDING'}
              onClick={() => checkStatus(true)}
              className="flex-1 h-11 text-xs font-bold bg-[#4F46E5] hover:bg-[#4338CA] flex items-center justify-center gap-1.5"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang kiểm tra...</span>
                </>
              ) : isMockMode() ? (
                'Tôi đã thanh toán (Test)'
              ) : (
                'Kiểm tra thanh toán'
              )}
            </Button>
          </div>
          {isMockMode() && (
            <span className="text-[10px] text-amber-600 font-medium">
              Chế độ Mock: Bấm nút trên để giả lập thanh toán thành công
            </span>
          )}
        </div>
      </div>
    </Modal>
  );
}

VnpayQrModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  paymentId: PropTypes.string,
  orderId: PropTypes.string,
  orders: PropTypes.array,
  amount: PropTypes.number,
  expiresAt: PropTypes.string,
  qrPayload: PropTypes.string,
  paymentUrl: PropTypes.string,
  onPaymentSuccess: PropTypes.func
};
