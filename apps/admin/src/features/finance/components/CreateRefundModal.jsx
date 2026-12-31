import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, RotateCcw, ShieldCheck, AlertCircle } from 'lucide-react';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import {
  getAdminUser,
  getAdminSessionKey,
  hasFinanceOpsRole,
} from '../../../services/admin-auth.api';
import { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  runFinanceOpsMfaMutation,
} from '../utils/adminFinanceState';

const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ref-idem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function CreateRefundForm({ onClose, onSuccess, initialPayment, defaultPaymentId, defaultAmount }) {
  const resolvedInitialPaymentId =
    initialPayment?.payment_id || defaultPaymentId || (isMockMode() ? 'payment-01912fa1' : '');
  const rawDefaultAmt = initialPayment?.amount ?? defaultAmount;
  const maxRefundableAmount =
    rawDefaultAmt != null && rawDefaultAmt !== '' && Number.isFinite(Number(rawDefaultAmt))
      ? Number(rawDefaultAmt)
      : null;
  const resolvedInitialAmount =
    maxRefundableAmount != null
      ? String(maxRefundableAmount)
      : isMockMode()
        ? '1094000'
        : '';

  const [paymentId, setPaymentId] = useState(resolvedInitialPaymentId);
  const [amount, setAmount] = useState(resolvedInitialAmount);
  const [reason, setReason] = useState('Khách hàng hủy đơn / đối soát hoàn hàng');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const idempotencyKeyRef = useRef(newIdempotencyKey());
  const lastFingerprintRef = useRef('');
  const isMountedRef = useRef(true);
  const sessionEpochRef = useRef(0);
  const initialSessionKeyRef = useRef(getAdminSessionKey(getAdminUser()));

  useEffect(() => {
    isMountedRef.current = true;
    const invalidateIfSessionChanged = (force = false) => {
      if (force || getAdminSessionKey(getAdminUser()) !== initialSessionKeyRef.current) {
        sessionEpochRef.current += 1;
      }
    };
    const handleLogin = () => invalidateIfSessionChanged(false);
    const handleLogout = () => invalidateIfSessionChanged(true);
    const handleStorage = (evt) => {
      const key = evt?.key;
      if (!key || key === 'taca_access_token' || key === 'taca_user') {
        invalidateIfSessionChanged(false);
      }
    };
    window.addEventListener('auth:login', handleLogin);
    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('storage', handleStorage);
    return () => {
      isMountedRef.current = false;
      sessionEpochRef.current += 1;
      window.removeEventListener('auth:login', handleLogin);
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isMfaOpen && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, isMfaOpen, isSubmitting]);

  const numericAmount = Number(String(amount).replace(/[^0-9]/g, '')) || 0;
  const formattedDisplayAmount = new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND'
  }).format(numericAmount);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedPaymentId = paymentId.trim();
    if (!trimmedPaymentId) {
      setError('Vui lòng nhập mã giao dịch thanh toán');
      return;
    }
    if (!isMockMode() && !UUID_RE.test(trimmedPaymentId)) {
      setError('Mã giao dịch thanh toán phải đúng định dạng UUID hợp lệ.');
      return;
    }
    if (numericAmount <= 0) {
      setError('Số tiền hoàn trả phải lớn hơn 0 ₫');
      return;
    }
    if (maxRefundableAmount != null && maxRefundableAmount > 0 && numericAmount > maxRefundableAmount) {
      setError(
        `Số tiền hoàn trả không được vượt quá giá trị giao dịch (${maxRefundableAmount.toLocaleString('vi-VN')} ₫).`
      );
      return;
    }
    if (reason.trim().length > 500) {
      setError('Lý do hoàn tiền không được vượt quá 500 ký tự.');
      return;
    }
    const fingerprint = `${trimmedPaymentId}|${numericAmount}|${reason.trim()}`;
    if (lastFingerprintRef.current !== fingerprint) {
      idempotencyKeyRef.current = newIdempotencyKey();
      lastFingerprintRef.current = fingerprint;
    }
    setError('');
    setIsMfaOpen(true);
  };

  const handleMfaSuccess = async (stepUpToken) => {
    const reqEpoch = sessionEpochRef.current;
    const initialSessionKey = initialSessionKeyRef.current;
    try {
      setIsSubmitting(true);
      setError('');

      const outcome = await runFinanceOpsMfaMutation({
        getCurrentUser: getAdminUser,
        initialSessionKey,
        getSessionKey: getAdminSessionKey,
        isStale: () => !isMountedRef.current || reqEpoch !== sessionEpochRef.current,
        execute: () =>
          adminFinanceApi.createRefund(
            paymentId.trim(),
            {
              amount: numericAmount,
              reason: (reason.trim() || 'Hoàn tiền đối soát hoàn đơn hàng').slice(0, 500),
            },
            stepUpToken,
            { idempotencyKey: idempotencyKeyRef.current }
          ),
      });

      if (outcome.status === 'stale' || !isMountedRef.current || reqEpoch !== sessionEpochRef.current) {
        return;
      }
      if (outcome.status === 'forbidden') {
        setError(outcome.errorMessage || FINANCE_OPS_FORBIDDEN_MESSAGE);
        return;
      }

      const resData = unwrapApiResponse(outcome.data);

      idempotencyKeyRef.current = newIdempotencyKey();
      lastFingerprintRef.current = '';

      if (onSuccess) {
        onSuccess({
          refund_id: resData?.refund_id || resData?.id || null,
          paymentId: paymentId.trim(),
          amount: numericAmount,
        });
      }
      onClose();
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        reqEpoch === sessionEpochRef.current &&
        getAdminSessionKey(getAdminUser()) === initialSessionKey
      ) {
        setError(
          getSafeErrorMessage(err, 'Không thể xử lý yêu cầu hoàn tiền. Vui lòng kiểm tra lại mã 2FA.')
        );
      }
    } finally {
      if (isMountedRef.current && reqEpoch === sessionEpochRef.current) {
        setIsSubmitting(false);
        setIsMfaOpen(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-refund-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="create-refund-title" className="text-[17px] font-black text-slate-900 tracking-tight">
                Tạo lệnh hoàn tiền
              </h2>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Hoàn tiền giao dịch cổng thanh toán và hạch toán đảo bút toán sổ cái
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body with internal scrolling */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-[13px]">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Payment ID */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Mã giao dịch thanh toán *
            </label>
            <input
              type="text"
              required
              value={paymentId}
              onChange={(e) => setPaymentId(e.target.value)}
              placeholder={isMockMode() ? 'payment-01912fa1' : 'Nhập UUID giao dịch thanh toán'}
              className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono text-[12px] font-bold text-slate-900 focus:outline-none focus:border-rose-500 bg-slate-50/50"
            />
          </div>

          {/* Amount input */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Số tiền hoàn trả (VND nguyên tệ) *
            </label>
            <div className="relative">
              <input
                type="text"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 pr-10 border border-slate-300 rounded-xl font-bold text-slate-900 text-[15px] focus:outline-none focus:border-rose-500"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-extrabold text-slate-400">
                ₫
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Số tiền hoàn: <strong className="text-rose-600 font-extrabold">{formattedDisplayAmount}</strong>
            </p>
          </div>

          {/* Reason */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Lý do hoàn tiền & căn cứ biên bản
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ghi rõ lý do hoàn hàng, hủy đơn hoặc chênh lệch đối soát..."
              className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-slate-800 text-[13px] focus:outline-none focus:border-rose-500 resize-none"
            />
          </div>

          {/* Security alert */}
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11.5px] flex items-center gap-2 font-medium">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>Thao tác này yêu cầu nhập mã xác thực OTP 2FA để đảm bảo an toàn tài chính.</span>
          </div>

          {/* Footer actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 text-slate-600 hover:text-slate-800 disabled:opacity-40 text-[12px] font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting || numericAmount <= 0}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl font-bold text-[13px] shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>{isSubmitting ? 'Đang gửi...' : `Xác nhận hoàn ${formattedDisplayAmount}`}</span>
            </button>
          </div>
        </form>

        {/* Modal 2FA Step-up */}
        <StepUpMfaModal
          isOpen={isMfaOpen}
          onClose={() => setIsMfaOpen(false)}
          onSuccess={handleMfaSuccess}
          title="Xác thực 2FA Lệnh Hoàn Tiền"
          description={`Hoàn trả số tiền ${formattedDisplayAmount} cho giao dịch #${paymentId} yêu cầu xác thực OTP 2FA để đảo chiều bút toán sổ cái.`}
        />
      </div>
    </div>
  );
}

CreateRefundForm.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  initialPayment: PropTypes.object,
  defaultPaymentId: PropTypes.string,
  defaultAmount: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
};

export default function CreateRefundModal({
  isOpen,
  onClose,
  onSuccess,
  initialPayment = null,
  paymentId = '',
  defaultAmount = '',
}) {
  if (!isOpen || !hasFinanceOpsRole(getAdminUser())) return null;

  const formKey = `${initialPayment?.payment_id || paymentId || 'manual'}-${defaultAmount ?? ''}`;

  return createPortal(
    <CreateRefundForm
      key={formKey}
      onClose={onClose}
      onSuccess={onSuccess}
      initialPayment={initialPayment}
      defaultPaymentId={paymentId}
      defaultAmount={defaultAmount}
    />,
    document.body
  );
}

CreateRefundModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  initialPayment: PropTypes.object,
  paymentId: PropTypes.string,
  defaultAmount: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
};
