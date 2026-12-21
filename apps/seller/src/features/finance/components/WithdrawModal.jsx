import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, CheckCircle2, Calendar, Info, Building2, AlertCircle, Check } from 'lucide-react';
import { sellerFinanceApi } from '../services/seller-finance.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const newPayoutIdempotencyKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `payout-idem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function WithdrawModalForm({
  onClose,
  onConfirm,
  balance = '0 ₫',
  availableBalance = 0,
  bankAccount = null,
}) {
  const [amount, setAmount] = useState('');
  const [stepUpToken, setStepUpToken] = useState('');
  const [notification, setNotification] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const confirmTimerRef = useRef(null);
  const isMountedRef = useRef(true);
  const idempotencyKeyRef = useRef(newPayoutIdempotencyKey());
  const lastFingerprintRef = useRef('');

  useEffect(() => {
    isMountedRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      isMountedRef.current = false;
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, [onClose, isSubmitting]);

  const numericAmount = Number(String(amount).replace(/[^0-9]/g, '')) || 0;
  const formattedDisplayAmount = new Intl.NumberFormat('vi-VN').format(numericAmount);
  const resolvedMax = Number.isFinite(Number(availableBalance))
    ? Number(availableBalance)
    : Number(String(balance).replace(/[^0-9]/g, '')) || 0;

  const resolvedBankId = bankAccount?.id || bankAccount?.bank_code || null;

  const handleConfirm = async () => {
    if (isSubmitting) return;
    setErrorMsg(null);

    if (numericAmount <= 0) {
      setErrorMsg('Vui lòng nhập số tiền rút hợp lệ lớn hơn 0 ₫.');
      return;
    }

    if (numericAmount > resolvedMax) {
      setErrorMsg(`Số tiền rút không được vượt quá số dư khả dụng (${resolvedMax.toLocaleString('vi-VN')} ₫).`);
      return;
    }

    if (!isMockMode() && !resolvedBankId) {
      setErrorMsg('Vui lòng liên kết tài khoản ngân hàng thụ hưởng trước khi gửi yêu cầu rút tiền.');
      return;
    }

    if (stepUpToken.trim() && stepUpToken.trim().length < 6) {
      setErrorMsg('Mã xác thực gồm ít nhất 6 ký tự.');
      return;
    }

    const fingerprint = `${numericAmount}|${resolvedBankId || ''}`;
    if (lastFingerprintRef.current !== fingerprint) {
      idempotencyKeyRef.current = newPayoutIdempotencyKey();
      lastFingerprintRef.current = fingerprint;
    }

    try {
      setIsSubmitting(true);
      const res = await sellerFinanceApi.requestPayout(
        {
          amount: numericAmount,
          bank_account_id: resolvedBankId || 'mock-bank-default',
          reason: 'Rút doanh thu bán hàng về tài khoản ngân hàng',
        },
        stepUpToken.trim(),
        { idempotencyKey: idempotencyKeyRef.current }
      );

      if (!isMountedRef.current) return;
      idempotencyKeyRef.current = newPayoutIdempotencyKey();
      lastFingerprintRef.current = '';

      const resMsg =
        res?.data?.message ||
        `Yêu cầu rút ${formattedDisplayAmount} ₫ đã được tiếp nhận. Tiền sẽ về tài khoản theo chu kỳ quyết toán T+2.`;
      setNotification(resMsg);
      confirmTimerRef.current = setTimeout(() => {
        if (!isMountedRef.current) return;
        if (onConfirm) onConfirm(numericAmount);
        onClose();
      }, 1500);
    } catch (err) {
      if (isCancellation(err) || !isMountedRef.current) return;
      setErrorMsg(getSafeErrorMessage(err, 'Không thể gửi yêu cầu rút tiền, vui lòng thử lại.'));
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="withdraw-modal-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[540px] max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div>
            <h2 id="withdraw-modal-title" className="text-[18px] font-bold text-slate-900 tracking-tight uppercase">
              QUYẾT TOÁN & RÚT TIỀN VÍ
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Giải ngân doanh thu về tài khoản ngân hàng đã xác minh
            </p>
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

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-[13px]">
          <div className="p-3.5 bg-indigo-50/80 border border-indigo-200 rounded-xl text-indigo-900 text-[12px] flex items-start gap-2.5">
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-bold text-indigo-950">Chính sách giải ngân tự động T+2</p>
              <p className="text-indigo-800 leading-relaxed text-[11.5px]">
                Doanh thu khả dụng được đối soát và chuyển về tài khoản ngân hàng đã liên kết theo chu kỳ T+2 (02:00 sáng Thứ Hai hàng tuần).
                {isMockMode() && ' Biểu mẫu rút tiền thủ công hiện chỉ dùng mô phỏng ở chế độ Mock cho đến khi hệ thống mở cổng rút tiền tự phục vụ.'}
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-[12px] font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Balance overview */}
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-bold text-slate-500 uppercase block">
                Số dư khả dụng hiện tại
              </span>
              <span className="text-[22px] font-black text-slate-900">
                {balance}
              </span>
            </div>
            <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded border border-emerald-200 inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sẵn sàng giải ngân</span>
            </span>
          </div>

          {/* Bank account confirmation */}
          <div>
            <label className="text-[11px] font-bold text-slate-700 uppercase mb-1.5 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Tài khoản ngân hàng thụ hưởng</span>
            </label>
            <div className="p-4 rounded-xl border-2 border-indigo-100 bg-indigo-50/40 flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-900 text-[14px]">
                  {bankAccount?.bank_name
                    ? `${bankAccount.bank_name} · ${bankAccount.account_number || ''}`
                    : 'Chưa liên kết tài khoản ngân hàng'}
                </div>
                {(bankAccount?.account_holder || bankAccount?.account_name) && (
                  <div className="text-[12px] font-semibold text-slate-500 mt-0.5">
                    {bankAccount.account_holder || bankAccount.account_name}
                  </div>
                )}
              </div>
              {bankAccount?.bank_name && (
                <span className="text-[11px] font-bold text-[#4F46E5] bg-white px-2 py-0.5 rounded border border-indigo-200">
                  Mặc định
                </span>
              )}
            </div>
          </div>

          {/* Amount input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="withdraw-amount-input" className="text-[11px] font-bold text-slate-700 uppercase">
                Số tiền yêu cầu rút *
              </label>
              <button
                type="button"
                disabled={resolvedMax <= 0}
                onClick={() => {
                  setAmount(resolvedMax.toLocaleString('vi-VN'));
                  setErrorMsg(null);
                }}
                className="text-[11px] font-semibold text-[#4F46E5] hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Toàn bộ số dư
              </button>
            </div>
            <div className="relative">
              <input
                id="withdraw-amount-input"
                type="text"
                placeholder="Nhập số tiền (VD: 5.000.000)"
                value={amount}
                onChange={(e) => {
                  const clean = e.target.value.replace(/\D/g, '');
                  setAmount(clean ? Number(clean).toLocaleString('vi-VN') : '');
                  setErrorMsg(null);
                }}
                className="w-full px-3 py-2.5 pr-10 border border-slate-300 rounded-xl text-[15px] font-bold text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400">
                ₫
              </span>
            </div>
          </div>

          {/* OTP verification */}
          <div>
            <label htmlFor="withdraw-otp-input" className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
              Mã xác thực 2 lớp (OTP 6 chữ số nếu được yêu cầu)
            </label>
            <input
              id="withdraw-otp-input"
              type="text"
              maxLength={6}
              value={stepUpToken}
              onChange={(e) => {
                setStepUpToken(e.target.value.replace(/\D/g, ''));
                setErrorMsg(null);
              }}
              placeholder="Nhập mã OTP 6 chữ số"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-[13px] font-semibold tracking-widest text-slate-900 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>

          {/* SLA info */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-[12px] text-slate-600 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Lịch chuyển tiền: <strong>Thứ Hai hàng tuần (T+2)</strong></span>
            </span>
            <span>Phí xử lý: <strong className="text-emerald-600 font-bold">0 ₫ Miễn phí</strong></span>
          </div>

          {notification && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 font-semibold text-center text-[12px] animate-in fade-in flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{notification}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 text-slate-600 hover:text-slate-800 disabled:opacity-40 text-[12px] font-semibold cursor-pointer"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={isSubmitting || numericAmount <= 0 || numericAmount > resolvedMax}
            onClick={handleConfirm}
            className="px-6 py-2.5 bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-bold text-[13px] shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            {isSubmitting
              ? 'Đang xử lý...'
              : numericAmount > 0
              ? `Xác nhận rút ${formattedDisplayAmount} ₫`
              : 'Xác nhận rút tiền'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

WithdrawModalForm.propTypes = {
  onClose: PropTypes.func.isRequired,
  onConfirm: PropTypes.func,
  balance: PropTypes.string,
  availableBalance: PropTypes.number,
  bankAccount: PropTypes.object,
};

export default function WithdrawModal(props) {
  if (!props.isOpen) return null;
  return (
    <WithdrawModalForm
      key={`withdraw-${props.bankAccount?.id || 'none'}`}
      onClose={props.onClose}
      onConfirm={props.onConfirm}
      balance={props.balance}
      availableBalance={props.availableBalance}
      bankAccount={props.bankAccount}
    />
  );
}

WithdrawModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onConfirm: PropTypes.func,
  balance: PropTypes.string,
  availableBalance: PropTypes.number,
  bankAccount: PropTypes.shape({
    id: PropTypes.string,
    bank_code: PropTypes.string,
    bank_name: PropTypes.string,
    account_number: PropTypes.string,
    account_name: PropTypes.string,
    account_holder: PropTypes.string,
  }),
};
