import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, ShieldCheck, Percent, Calendar, FileText } from 'lucide-react';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import {
  getAdminUser,
  getAdminSessionKey,
  hasFinanceOpsRole,
} from '../../../services/admin-auth.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  runFinanceOpsMfaMutation,
} from '../utils/adminFinanceState';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function EditTaxRuleForm({ onClose, onSuccess, currentTax, categories }) {
  const existingRateBps = currentTax?.rate_bps ?? currentTax?.tax_rate_bps;
  const initialPercent = existingRateBps != null ? (Number(existingRateBps) / 100).toFixed(1) : '1.0';
  const initialEffective = currentTax?.effective_from
    ? currentTax.effective_from.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const initialNote =
    currentTax?.note || 'Thuế suất GTGT khấu trừ tại nguồn theo Thông tư 40/2021/TT-BTC';

  const [scope, setScope] = useState(currentTax?.scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM');
  const [categoryId, setCategoryId] = useState(currentTax?.category_id || '');
  const [taxPercent, setTaxPercent] = useState(initialPercent);
  const [effectiveFrom, setEffectiveFrom] = useState(initialEffective);
  const [note, setNote] = useState(initialNote);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [isMfaOpen, setIsMfaOpen] = useState(false);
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
      if (e.key === 'Escape' && !isSubmitting && !isMfaOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, isSubmitting, isMfaOpen]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (scope === 'CATEGORY') {
      const trimmedCategoryId = categoryId.trim();
      if (!trimmedCategoryId) {
        setError('Vui lòng chọn hoặc nhập mã danh mục áp dụng.');
        return;
      }
      if (!UUID_RE.test(trimmedCategoryId)) {
        setError('Mã danh mục (UUID) chưa đúng định dạng hợp lệ.');
        return;
      }
    }
    const rateNum = parseFloat(taxPercent);
    if (Number.isNaN(rateNum) || rateNum < 0 || rateNum > 50) {
      setError('Vui lòng nhập thuế suất hợp lệ (từ 0% đến 50%).');
      return;
    }
    if (!effectiveFrom) {
      setError('Vui lòng chọn ngày bắt đầu hiệu lực.');
      return;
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
      const rateBps = Math.round(parseFloat(taxPercent) * 100);
      const normalizedScope = scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM';

      const outcome = await runFinanceOpsMfaMutation({
        getCurrentUser: getAdminUser,
        initialSessionKey,
        getSessionKey: getAdminSessionKey,
        isStale: () => !isMountedRef.current || reqEpoch !== sessionEpochRef.current,
        execute: () =>
          adminFinanceApi.updateTaxes(
            {
              scope: normalizedScope,
              category_id: normalizedScope === 'CATEGORY' ? categoryId.trim() : null,
              rate_bps: rateBps,
              effective_from: new Date(`${effectiveFrom}T00:00:00.000Z`).toISOString(),
              note: note.trim() || 'Thuế suất GTGT khấu trừ tại nguồn theo Thông tư 40/2021/TT-BTC',
            },
            stepUpToken
          ),
      });

      if (outcome.status === 'stale' || !isMountedRef.current || reqEpoch !== sessionEpochRef.current) {
        return;
      }
      if (outcome.status === 'forbidden') {
        setError(outcome.errorMessage || FINANCE_OPS_FORBIDDEN_MESSAGE);
        return;
      }

      if (onSuccess) {
        onSuccess();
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
          getSafeErrorMessage(err, 'Không thể cập nhật cấu hình thuế. Vui lòng kiểm tra lại mã 2FA.')
        );
      }
    } finally {
      if (isMountedRef.current && reqEpoch === sessionEpochRef.current) {
        setIsSubmitting(false);
        setIsMfaOpen(false);
      }
    }
  };

  const hasCategoryDropdown = Array.isArray(categories) && categories.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-tax-rule-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting && !isMfaOpen) onClose();
      }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
              <Percent className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="edit-tax-rule-title" className="text-[17px] font-black text-slate-900 tracking-tight">
                Cập nhật Thuế GTGT khấu trừ
              </h2>
              <p className="text-[12px] text-slate-500 mt-0.5">
                Tạo phiên bản thuế suất mới theo phạm vi toàn sàn hoặc từng danh mục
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-[13px]">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] font-semibold">
              {error}
            </div>
          )}

          {/* Scope */}
          <div>
            <label htmlFor="tax-scope-select" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Phạm vi áp dụng <span className="text-rose-600">*</span>
            </label>
            <select
              id="tax-scope-select"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                if (e.target.value !== 'CATEGORY') setCategoryId('');
              }}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-medium bg-white"
            >
              <option value="PLATFORM">Toàn sàn (mặc định)</option>
              <option value="CATEGORY">Riêng theo danh mục sản phẩm</option>
            </select>
          </div>

          {/* Category Picker */}
          {scope === 'CATEGORY' && (
            <div>
              <label htmlFor="tax-category-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Danh mục sản phẩm <span className="text-rose-600">*</span>
              </label>
              {hasCategoryDropdown ? (
                <select
                  id="tax-category-input"
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-medium bg-white"
                >
                  <option value="">-- Chọn danh mục sản phẩm --</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  {categoryId && !categories.some((c) => c.id === categoryId) && (
                    <option value={categoryId}>Danh mục hiện tại ({categoryId.slice(0, 8)}...)</option>
                  )}
                </select>
              ) : (
                <input
                  id="tax-category-input"
                  type="text"
                  required
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  placeholder="Nhập mã UUID danh mục sản phẩm..."
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-mono text-[12px]"
                />
              )}
            </div>
          )}

          {/* Tax Rate & Effective From */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="tax-rate-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Thuế suất GTGT (%) <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="tax-rate-input"
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  required
                  value={taxPercent}
                  onChange={(e) => setTaxPercent(e.target.value)}
                  placeholder="1.0"
                  className="w-full px-3.5 py-2.5 pr-9 border border-slate-300 rounded-xl font-bold text-slate-900 text-[15px] focus:outline-none focus:border-indigo-600"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 font-extrabold text-slate-400">
                  %
                </span>
              </div>
            </div>

            <div>
              <label htmlFor="tax-effective-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Ngày bắt đầu hiệu lực</span>
              </label>
              <input
                id="tax-effective-input"
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 text-[13px] font-medium focus:outline-none focus:border-indigo-600 bg-slate-50/50"
              />
            </div>
          </div>

          {/* Note / Legal Basis */}
          <div>
            <label htmlFor="tax-note-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Căn cứ pháp lý &amp; Ghi chú</span>
            </label>
            <textarea
              id="tax-note-input"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Căn cứ Thông tư 40/2021/TT-BTC hướng dẫn thuế GTGT sàn TMĐT..."
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 text-[13px] focus:outline-none focus:border-indigo-600 resize-none"
            />
          </div>

          {/* Security notice */}
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11.5px] flex items-center gap-2 font-medium">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>Thao tác này yêu cầu nhập mã xác thực OTP 2FA để bảo vệ cấu hình thuế.</span>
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
              disabled={isSubmitting}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold text-[13px] shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>{isSubmitting ? 'Đang lưu...' : 'Lưu thuế suất (2FA)'}</span>
            </button>
          </div>
        </form>

        {/* Modal 2FA Step-up */}
        <StepUpMfaModal
          isOpen={isMfaOpen}
          onClose={() => setIsMfaOpen(false)}
          onSuccess={handleMfaSuccess}
          title="Xác thực 2FA Cập nhật Thuế"
          description={`Thay đổi thuế suất khấu trừ tại nguồn thành ${taxPercent}% yêu cầu xác thực mã OTP 2FA.`}
        />
      </div>
    </div>
  );
}

EditTaxRuleForm.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  currentTax: PropTypes.object,
  categories: PropTypes.arrayOf(PropTypes.object),
};

export default function EditTaxRuleModal({ isOpen, onClose, onSuccess, currentTax, categories = [] }) {
  if (!isOpen || !hasFinanceOpsRole(getAdminUser())) return null;
  const formKey = currentTax?.id || currentTax?.version_id || 'new-tax';

  return createPortal(
    <EditTaxRuleForm
      key={formKey}
      onClose={onClose}
      onSuccess={onSuccess}
      currentTax={currentTax}
      categories={categories}
    />,
    document.body
  );
}

EditTaxRuleModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  currentTax: PropTypes.object,
  categories: PropTypes.arrayOf(PropTypes.object),
};
