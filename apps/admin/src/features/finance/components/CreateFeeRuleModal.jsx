import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, ShieldCheck } from 'lucide-react';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function CreateFeeRuleForm({ onClose, onSuccess, initialRule }) {
  const mockMode = isMockMode();
  const initComm =
    initialRule?.rate_bps != null && Number.isFinite(Number(initialRule.rate_bps))
      ? (Number(initialRule.rate_bps) / 100).toFixed(1)
      : '5.0';
  const initPay =
    initialRule?.payment_rate_bps != null && Number.isFinite(Number(initialRule.payment_rate_bps))
      ? (Number(initialRule.payment_rate_bps) / 100).toFixed(1)
      : '1.5';
  const initVat =
    initialRule?.vat_rate_bps != null && Number.isFinite(Number(initialRule.vat_rate_bps))
      ? String(Math.round(Number(initialRule.vat_rate_bps) / 100))
      : '10';

  const defaultScope =
    initialRule?.scope === 'CATEGORY' || initialRule?.scope === 'PLATFORM'
      ? initialRule.scope
      : mockMode
        ? initialRule?.scope || 'CATEGORY'
        : 'PLATFORM';

  const [name, setName] = useState(initialRule?.name ? `${initialRule.name} (v2)` : '');
  const [scope, setScope] = useState(defaultScope);
  const [categoryId, setCategoryId] = useState(initialRule?.category_id || '');
  const [scopeLabel, setScopeLabel] = useState(initialRule?.scope_label || '');
  const [commissionPercent, setCommissionPercent] = useState(initComm);
  const [paymentPercent, setPaymentPercent] = useState(initPay);
  const [vatPercent, setVatPercent] = useState(initVat);
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [effectiveTo, setEffectiveTo] = useState('2026-12-31');
  const [note, setNote] = useState(initialRule?.note || '');
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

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
    if (mockMode && !name.trim()) {
      setError('Vui lòng nhập tên quy tắc biểu phí');
      return;
    }
    if (!mockMode && scope === 'CATEGORY') {
      const trimmedCategoryId = categoryId.trim();
      if (!trimmedCategoryId) {
        setError('Vui lòng nhập mã danh mục (UUID) khi áp dụng theo danh mục.');
        return;
      }
      if (!UUID_RE.test(trimmedCategoryId)) {
        setError('Mã danh mục (category_id) phải đúng định dạng UUID hợp lệ.');
        return;
      }
    }
    const commNum = parseFloat(commissionPercent);
    if (!Number.isFinite(commNum) || commNum < 0 || commNum > 100) {
      setError('Tỷ lệ hoa hồng phải nằm trong khoảng 0% – 100%.');
      return;
    }
    if (mockMode) {
      const payNum = parseFloat(paymentPercent);
      const vatNum = parseFloat(vatPercent);
      if (!Number.isFinite(payNum) || payNum < 0 || payNum > 100) {
        setError('Tỷ lệ phí thanh toán phải nằm trong khoảng 0% – 100%.');
        return;
      }
      if (!Number.isFinite(vatNum) || vatNum < 0 || vatNum > 100) {
        setError('Thuế suất VAT phải nằm trong khoảng 0% – 100%.');
        return;
      }
    }
    const parsedFrom = Date.parse(effectiveFrom);
    if (!effectiveFrom || !Number.isFinite(parsedFrom)) {
      setError('Vui lòng chọn ngày bắt đầu hiệu lực hợp lệ.');
      return;
    }
    if (mockMode && effectiveTo) {
      const parsedTo = Date.parse(effectiveTo);
      if (!Number.isFinite(parsedTo) || parsedTo < parsedFrom) {
        setError('Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.');
        return;
      }
    }
    setError('');
    setIsMfaOpen(true);
  };

  const handleMfaSuccess = async (verifiedStepUpToken) => {
    try {
      setIsSubmitting(true);
      setError('');

      const rateBps = Math.round(parseFloat(commissionPercent) * 100);
      const paymentRateBps = Math.round(parseFloat(paymentPercent) * 100);
      const vatRateBps = Math.round(parseFloat(vatPercent) * 100);
      const normalizedScope = scope === 'CATEGORY' ? 'CATEGORY' : scope || 'PLATFORM';

      await adminFinanceApi.updateFees(
        {
          name: name.trim(),
          scope: normalizedScope,
          scope_label: scopeLabel.trim() || null,
          category_id: normalizedScope === 'CATEGORY' ? (categoryId.trim() || null) : null,
          rate_bps: rateBps,
          payment_rate_bps: paymentRateBps,
          vat_rate_bps: vatRateBps,
          effective_from: new Date(effectiveFrom).toISOString(),
          ...(effectiveTo ? { effective_to: new Date(effectiveTo).toISOString() } : {}),
          note: note.trim() || `Tạo biểu phí ${name.trim()}`,
        },
        verifiedStepUpToken
      );

      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err) {
      if (!isCancellation(err)) {
        setError(
          getSafeErrorMessage(
            err,
            'Không thể tạo biểu phí. Vui lòng kiểm tra lại thông tin và mã xác thực 2FA.'
          )
        );
      }
    } finally {
      setIsSubmitting(false);
      setIsMfaOpen(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-fee-rule-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header - Khớp Penpot Taca Admin / Fees / Taxes */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div>
            <h2 id="create-fee-rule-title" className="text-[18px] font-bold text-slate-900 tracking-tight">
              Tạo Biểu phí & Thuế Mới
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Cấu hình hoa hồng, phí thanh toán và VAT theo ngày bắt đầu áp dụng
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

        {/* Form Body with internal scrolling */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-[13px]">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-[12px] font-semibold">
              {error}
            </div>
          )}

          {/* Rule Name (Mock mode only - BE AdminFeeConfigRequest uses note) */}
          {mockMode && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Tên quy tắc biểu phí *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ví dụ: Điện thoại Apple chính hãng, Campaign 11.11..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-medium"
              />
            </div>
          )}

          {/* Scope, Category ID & Scope Label */}
          <div className={`grid grid-cols-1 ${mockMode ? 'sm:grid-cols-2' : ''} gap-3`}>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Phạm vi áp dụng *
              </label>
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value);
                  if (e.target.value === 'PLATFORM') setScopeLabel('Toàn bộ gian hàng sàn');
                  if (e.target.value === 'CATEGORY') setScopeLabel('Điện thoại › Apple');
                  if (e.target.value === 'SELLER_TIER') setScopeLabel('Shop KYC < 30 ngày');
                  if (e.target.value === 'CAMPAIGN') setScopeLabel('SPU tham gia chiến dịch');
                }}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-medium bg-white"
              >
                <option value="PLATFORM">Toàn sàn</option>
                <option value="CATEGORY">Danh mục sản phẩm</option>
                {mockMode && <option value="SELLER_TIER">Phân hạng người bán</option>}
                {mockMode && <option value="CAMPAIGN">Chiến dịch Marketing</option>}
              </select>
            </div>
            {mockMode && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Mô tả chi tiết phạm vi
                </label>
                <input
                  type="text"
                  value={scopeLabel}
                  onChange={(e) => setScopeLabel(e.target.value)}
                  placeholder="VD: Điện thoại › Apple"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-medium"
                />
              </div>
            )}
          </div>

          {scope === 'CATEGORY' && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Mã danh mục (UUID) {!mockMode ? '*' : ''}
              </label>
              <input
                type="text"
                required={!mockMode}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                placeholder={
                  mockMode
                    ? 'VD: cat-01912f20 (để trống nếu áp dụng chung)'
                    : 'VD: 01912f20-7a1b-7c12-9c55-8b1c34a6d921'
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-mono text-[12px]"
              />
            </div>
          )}

          {/* Rates breakdown: Commission (+ Payment & VAT in Mock mode only) */}
          <div className={`grid ${mockMode ? 'grid-cols-3' : 'grid-cols-1'} gap-3`}>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Tỷ lệ hoa hồng (%) *
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  required
                  value={commissionPercent}
                  onChange={(e) => setCommissionPercent(e.target.value)}
                  className="w-full px-3 py-2 pr-7 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-bold text-indigo-700"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
              </div>
            </div>
            {mockMode && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Phí thanh toán (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    required
                    value={paymentPercent}
                    onChange={(e) => setPaymentPercent(e.target.value)}
                    className="w-full px-3 py-2 pr-7 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-bold text-slate-800"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
                </div>
              </div>
            )}
            {mockMode && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  VAT (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    required
                    value={vatPercent}
                    onChange={(e) => setVatPercent(e.target.value)}
                    className="w-full px-3 py-2 pr-7 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-bold text-slate-800"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">%</span>
                </div>
              </div>
            )}
          </div>

          {/* Effective Range */}
          <div className={`grid ${mockMode ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Ngày bắt đầu hiệu lực *
              </label>
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-medium"
              />
            </div>
            {mockMode && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Ngày kết thúc (tùy chọn)
                </label>
                <input
                  type="date"
                  value={effectiveTo}
                  onChange={(e) => setEffectiveTo(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-medium"
                />
              </div>
            )}
          </div>

          {/* Note */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              Ghi chú / Lý do điều chỉnh
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Q4 Baseline commission theo quyết định HĐQT..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 font-medium"
            />
          </div>

          {/* 2FA Step-up notice */}
          <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[11px] text-indigo-800 m-0">
              Khi bấm <strong>+ Tạo biểu phí</strong>, hệ thống sẽ mở hộp thoại xác thực <strong>2FA Step-Up</strong> để xác nhận thay đổi biểu phí tài chính.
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
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold text-[13px] shadow-2xs transition-colors cursor-pointer"
            >
              {isSubmitting ? 'Đang tạo...' : '+ Tạo biểu phí'}
            </button>
          </div>
        </form>
      </div>
      <StepUpMfaModal
        isOpen={isMfaOpen}
        onClose={() => setIsMfaOpen(false)}
        onSuccess={handleMfaSuccess}
        title="Xác thực 2FA Tạo Biểu Phí"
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
};

export default function CreateFeeRuleModal({ isOpen, onClose, onSuccess, initialRule = null }) {
  if (!isOpen) return null;
  const formKey = initialRule?.id || initialRule?.version_id || 'new';
  return (
    <CreateFeeRuleForm
      key={formKey}
      onClose={onClose}
      onSuccess={onSuccess}
      initialRule={initialRule}
    />
  );
}

CreateFeeRuleModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
  initialRule: PropTypes.object,
};
