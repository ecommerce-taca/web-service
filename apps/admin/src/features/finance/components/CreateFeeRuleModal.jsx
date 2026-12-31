import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, ShieldCheck } from 'lucide-react';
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

function CreateFeeRuleForm({ onClose, onSuccess, initialRule, categories }) {
  const initComm =
    initialRule?.rate_bps != null && Number.isFinite(Number(initialRule.rate_bps))
      ? (Number(initialRule.rate_bps) / 100).toFixed(2)
      : '5.00';

  const defaultScope = initialRule?.scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM';

  const [scope, setScope] = useState(defaultScope);
  const [categoryId, setCategoryId] = useState(initialRule?.category_id || '');
  const [commissionPercent, setCommissionPercent] = useState(initComm);
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState(initialRule?.note || '');
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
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

  const handleSubmit = (e) => {
    e.preventDefault();
    if (scope === 'CATEGORY') {
      const trimmedCategoryId = categoryId.trim();
      if (!trimmedCategoryId) {
        setError('Vui lòng chọn hoặc nhập mã danh mục sản phẩm áp dụng.');
        return;
      }
      if (!UUID_RE.test(trimmedCategoryId)) {
        setError('Mã danh mục (UUID) chưa đúng định dạng hợp lệ.');
        return;
      }
    }
    const commNum = parseFloat(commissionPercent);
    if (!Number.isFinite(commNum) || commNum < 0 || commNum > 100) {
      setError('Tỷ lệ hoa hồng phải nằm trong khoảng 0% – 100%.');
      return;
    }
    const parsedFrom = Date.parse(effectiveFrom);
    if (!effectiveFrom || !Number.isFinite(parsedFrom)) {
      setError('Vui lòng chọn ngày bắt đầu hiệu lực hợp lệ.');
      return;
    }
    setError('');
    setIsMfaOpen(true);
  };

  const handleMfaSuccess = async (verifiedStepUpToken) => {
    const reqEpoch = sessionEpochRef.current;
    const initialSessionKey = initialSessionKeyRef.current;
    try {
      setIsSubmitting(true);
      setError('');

      const rateBps = Math.round(parseFloat(commissionPercent) * 100);
      const normalizedScope = scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM';

      const outcome = await runFinanceOpsMfaMutation({
        getCurrentUser: getAdminUser,
        initialSessionKey,
        getSessionKey: getAdminSessionKey,
        isStale: () => !isMountedRef.current || reqEpoch !== sessionEpochRef.current,
        execute: () =>
          adminFinanceApi.updateFees(
            {
              scope: normalizedScope,
              category_id: normalizedScope === 'CATEGORY' ? categoryId.trim() : null,
              rate_bps: rateBps,
              effective_from: new Date(`${effectiveFrom}T00:00:00.000Z`).toISOString(),
              note:
                note.trim() ||
                (normalizedScope === 'CATEGORY'
                  ? 'Cập nhật biểu phí theo danh mục sản phẩm'
                  : 'Cập nhật biểu phí hoa hồng toàn sàn'),
            },
            verifiedStepUpToken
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
          getSafeErrorMessage(
            err,
            'Không thể lưu biểu phí mới. Vui lòng kiểm tra lại thông tin và mã xác thực 2FA.'
          )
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

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-fee-rule-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting && !isMfaOpen) onClose();
      }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div>
            <h2 id="create-fee-rule-title" className="text-[17px] font-bold text-slate-900 tracking-tight">
              {initialRule ? 'Tạo phiên bản biểu phí mới' : 'Tạo biểu phí hoa hồng mới'}
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Phiên bản mới sẽ tự động thay thế bản cũ từ ngày bắt đầu hiệu lực.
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-[13px]">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] font-semibold">
              {error}
            </div>
          )}

          {/* Scope */}
          <div>
            <label htmlFor="fee-scope-select" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Phạm vi áp dụng <span className="text-rose-600">*</span>
            </label>
            <select
              id="fee-scope-select"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                if (e.target.value !== 'CATEGORY') setCategoryId('');
              }}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-medium bg-white"
            >
              <option value="PLATFORM">Toàn sàn (mặc định mọi ngành hàng)</option>
              <option value="CATEGORY">Riêng theo danh mục sản phẩm</option>
            </select>
          </div>

          {/* Category Picker */}
          {scope === 'CATEGORY' && (
            <div>
              <label htmlFor="fee-category-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Danh mục sản phẩm <span className="text-rose-600">*</span>
              </label>
              {hasCategoryDropdown ? (
                <select
                  id="fee-category-input"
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
                  id="fee-category-input"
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

          {/* Commission Rate & Effective From */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="fee-rate-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Tỷ lệ hoa hồng (%) <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="fee-rate-input"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  required
                  value={commissionPercent}
                  onChange={(e) => setCommissionPercent(e.target.value)}
                  className="w-full px-3.5 py-2.5 pr-8 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-bold text-indigo-700"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
              </div>
            </div>

            <div>
              <label htmlFor="fee-effective-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Ngày bắt đầu hiệu lực <span className="text-rose-600">*</span>
              </label>
              <input
                id="fee-effective-input"
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-medium"
              />
            </div>
          </div>

          {/* Note */}
          <div>
            <label htmlFor="fee-note-input" className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Ghi chú / Lý do điều chỉnh
            </label>
            <input
              id="fee-note-input"
              type="text"
              maxLength={255}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Điều chỉnh hoa hồng ngành Điện thoại theo chính sách quý mới..."
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-600 font-medium"
            />
          </div>

          {/* 2FA notice */}
          <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[11.5px] text-indigo-800 m-0">
              Thao tác này yêu cầu xác thực <strong>2FA</strong> để ghi nhận phiên bản biểu phí mới vào hệ thống tài chính.
            </p>
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 text-slate-600 hover:text-slate-900 disabled:opacity-40 text-[12px] font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold text-[13px] shadow-2xs transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Đang lưu...' : 'Lưu biểu phí (2FA)'}
            </button>
          </div>
        </form>
      </div>
      <StepUpMfaModal
        isOpen={isMfaOpen}
        onClose={() => setIsMfaOpen(false)}
        onSuccess={handleMfaSuccess}
        title="Xác thực 2FA Biểu phí sàn"
        description="Vui lòng nhập mã xác thực 2FA để áp dụng cấu hình biểu phí mới."
      />
    </div>,
    document.body
  );
}

CreateFeeRuleForm.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  initialRule: PropTypes.object,
  categories: PropTypes.arrayOf(PropTypes.object),
};

export default function CreateFeeRuleModal({
  isOpen,
  onClose,
  onSuccess,
  initialRule = null,
  categories = [],
}) {
  if (!isOpen || !hasFinanceOpsRole(getAdminUser())) return null;
  const formKey = initialRule?.id || initialRule?.version_id || 'new';
  return (
    <CreateFeeRuleForm
      key={formKey}
      onClose={onClose}
      onSuccess={onSuccess}
      initialRule={initialRule}
      categories={categories}
    />
  );
}

CreateFeeRuleModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  initialRule: PropTypes.object,
  categories: PropTypes.arrayOf(PropTypes.object),
};
