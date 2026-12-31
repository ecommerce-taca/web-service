import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock, Loader2, RefreshCw, ShoppingBag, Smartphone } from 'lucide-react';
import { Button } from '@taca/ui-components';
import { paymentApi } from '../services/payment.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const MAX_POLL_ATTEMPTS = 5;
const POLL_INTERVAL_MS = 3000;

const TERMINAL_STATUSES = new Set([
  'SUCCESS',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'PENDING_COD',
]);

function normalizePaymentId(raw) {
  const value = String(raw || '').trim();
  if (/^[0-9a-fA-F]{32}$/.test(value)) {
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }
  return value;
}

const MOBILE_DEEP_LINK_ALLOWLIST = [
  'vnp_TxnRef',
  'vnp_ResponseCode',
  'payment_id',
  'paymentId',
  'order_id',
  'orderId',
];

function isMobileBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

export default function VnpayReturnPage() {
  const [searchParams] = useSearchParams();
  const paymentId = normalizePaymentId(
    searchParams.get('payment_id') ||
      searchParams.get('paymentId') ||
      searchParams.get('vnp_TxnRef') ||
      ''
  );
  const orderId = searchParams.get('order_id') || searchParams.get('orderId') || '';
  const vnpResponseCode = searchParams.get('vnp_ResponseCode') || '';
  const isMobileUa = isMobileBrowser();
  const mobileAppReturnUrl = useMemo(() => {
    const nextParams = new URLSearchParams();
    for (const key of MOBILE_DEEP_LINK_ALLOWLIST) {
      const val = searchParams.get(key);
      if (val) nextParams.set(key, val);
    }
    if (paymentId && !nextParams.get('payment_id')) {
      nextParams.set('payment_id', paymentId);
    }
    const qs = nextParams.toString();
    return qs ? `taca://payment/vnpay-return?${qs}` : 'taca://payment/vnpay-return';
  }, [searchParams, paymentId]);
  const mobileAutoRedirectedRef = useRef(false);

  const [status, setStatus] = useState(
    vnpResponseCode && vnpResponseCode !== '00' ? 'FAILED' : 'LOADING'
  );
  const [resolvedOrderId, setResolvedOrderId] = useState(orderId);
  const [amount, setAmount] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [retryToken, setRetryToken] = useState(0);
  const pollCountRef = useRef(0);

  useEffect(() => {
    if (!paymentId) {
      // Không tin tham số vnp_ResponseCode=00 trên URL khi thiếu paymentId để xác minh từ máy chủ
      setStatus(vnpResponseCode && vnpResponseCode !== '00' ? 'FAILED' : 'UNKNOWN');
      return undefined;
    }

    let cancelled = false;
    let timerId = null;
    const controller = new AbortController();
    pollCountRef.current = 0;

    const verifyStatus = async () => {
      try {
        const res = await paymentApi.getPaymentStatus(paymentId, { signal: controller.signal });
        if (cancelled) return;
        const data = res?.data || res || {};
        const nextStatus = String(data.status || '').toUpperCase() || 'PENDING';
        if (data.order_id) setResolvedOrderId(data.order_id);
        if (Number.isFinite(Number(data.amount))) setAmount(Number(data.amount));
        setErrorMessage('');
        setStatus(nextStatus);

        if (!TERMINAL_STATUSES.has(nextStatus) && pollCountRef.current < MAX_POLL_ATTEMPTS) {
          pollCountRef.current += 1;
          timerId = setTimeout(verifyStatus, POLL_INTERVAL_MS);
        }
      } catch (err) {
        if (cancelled || isCancellation(err)) return;
        setErrorMessage(
          getSafeErrorMessage(err, 'Không thể xác minh trạng thái thanh toán lúc này.')
        );
        setStatus('ERROR');
      }
    };

    verifyStatus();

    return () => {
      cancelled = true;
      controller.abort();
      if (timerId) clearTimeout(timerId);
    };
  }, [paymentId, vnpResponseCode, retryToken]);

  useEffect(() => {
    if (!isMobileUa || mobileAutoRedirectedRef.current) return undefined;
    if (typeof window === 'undefined') return undefined;
    const isExplicitMobileSource = searchParams.get('source') === 'mobile';
    const isIosWebAuthOrMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
    if (!isExplicitMobileSource && !isIosWebAuthOrMobile) return undefined;
    mobileAutoRedirectedRef.current = true;
    const timer = setTimeout(() => {
      try {
        window.location.href = mobileAppReturnUrl;
      } catch {
        // Fallback: user can tap "Mở lại ứng dụng Taca" button below
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [isMobileUa, mobileAppReturnUrl, searchParams]);

  const isSuccess = status === 'SUCCESS';
  const isPending = status === 'PENDING' || status === 'LOADING';
  const isFailed = status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED' || status === 'ERROR';

  return (
    <div className="max-w-lg mx-auto my-12 px-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
        <div className="flex justify-center">
          {isPending ? (
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-taca-primary flex items-center justify-center">
              <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
            </div>
          ) : isSuccess ? (
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9" aria-hidden="true" />
            </div>
          ) : isFailed ? (
            <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-9 h-9" aria-hidden="true" />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-9 h-9" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-slate-900 m-0">
            {isPending
              ? 'Đang xác nhận thanh toán VNPAY'
              : isSuccess
                ? 'Thanh toán thành công'
                : status === 'EXPIRED'
                  ? 'Phiên thanh toán đã hết hạn'
                  : status === 'CANCELLED'
                    ? 'Giao dịch đã bị hủy'
                    : status === 'REFUNDED' || status === 'PARTIALLY_REFUNDED'
                      ? 'Giao dịch đã được hoàn tiền'
                      : isFailed
                        ? 'Thanh toán chưa hoàn tất'
                        : 'Đang chờ cập nhật giao dịch'}
          </h1>
          <p className="text-[13px] text-slate-600 leading-relaxed m-0">
            {errorMessage
              ? errorMessage
              : isPending
                ? 'Hệ thống đang đối chiếu kết quả giao dịch với cổng VNPAY. Vui lòng giữ nguyên trang trong giây lát.'
                : isSuccess
                  ? 'Đơn hàng của bạn đã được ghi nhận thanh toán và đang được chuẩn bị.'
                  : 'Giao dịch chưa hoàn tất hoặc đã bị hủy. Bạn có thể kiểm tra trạng thái mới nhất trong mục Đơn hàng của tôi.'}
          </p>
        </div>

        {amount !== null && amount > 0 && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-[13px]">
            <span className="text-slate-500 font-medium">Số tiền giao dịch</span>
            <span className="font-extrabold text-taca-sale">
              {amount.toLocaleString('vi-VN')} ₫
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          {isMobileUa && (
            <a
              href={mobileAppReturnUrl}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13px] no-underline flex items-center justify-center gap-1.5 transition-colors"
            >
              <Smartphone className="w-4 h-4" aria-hidden="true" />
              <span>Mở lại ứng dụng Taca</span>
            </a>
          )}
          {paymentId && (isPending || status === 'ERROR') && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setRetryToken((v) => v + 1)}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Kiểm tra lại</span>
            </Button>
          )}
          <Link
            to={resolvedOrderId ? `/account/orders/${encodeURIComponent(resolvedOrderId)}` : '/account/orders'}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-taca-primary hover:bg-taca-primary-hover text-white font-bold text-[13px] no-underline flex items-center justify-center gap-1.5 transition-colors"
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span>{resolvedOrderId ? 'Xem chi tiết đơn hàng' : 'Đơn hàng của tôi'}</span>
          </Link>
          <Link
            to="/"
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[13px] no-underline text-center transition-colors"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </div>
  );
}

