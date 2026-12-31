import { useState } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import { X, Lock, CheckCircle2, AlertCircle } from 'lucide-react';
import { updateSellerVoucher } from '../services/seller-voucher.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const toDateInputValue = (isoOrDate) => {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

export default function EditVoucherModal({ voucher, isOpen, onClose, onSuccess }) {
  const [name, setName] = useState(voucher?.title || voucher?.name || '');
  const [code, setCode] = useState(voucher?.code || '');
  const [discountType, setDiscountType] = useState(
    voucher?.discount_type === 'PERCENT' ||
      voucher?.type?.includes('Phần trăm') ||
      voucher?.type?.includes('%')
      ? 'PERCENT'
      : 'FIXED'
  );
  const [discountValue, setDiscountValue] = useState(
    voucher?.value != null ? String(voucher.value) : voucher?.discount || ''
  );
  const [maxDiscountAmount, setMaxDiscountAmount] = useState(
    voucher?.max_discount_amount != null ? String(voucher.max_discount_amount) : ''
  );
  const [minOrder, setMinOrder] = useState(
    voucher?.min_order != null
      ? String(voucher.min_order)
      : voucher?.condition
        ? voucher.condition.replace('Đơn từ ', '')
        : '0'
  );
  const [usageLimit, setUsageLimit] = useState(voucher?.total || voucher?.usage_limit || 1000);
  const [startsAt, setStartsAt] = useState(() => toDateInputValue(voucher?.starts_at || voucher?.start_date));
  const [expiresAt, setExpiresAt] = useState(() => toDateInputValue(voucher?.expires_at || voucher?.end_date));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [notification, setNotification] = useState(null);

  if (!isOpen || !voucher) return null;

  const usedCount = Number(voucher.used || voucher.used_count || 0);
  const isCodeLocked = usedCount > 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    const parsedLimit = Number(usageLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < Math.max(1, usedCount)) {
      setError(`Số lượng phát hành phải lớn hơn hoặc bằng số lượt đã dùng (${usedCount}).`);
      return;
    }
    const rawNumericValue =
      discountType === 'PERCENT'
        ? Number(String(discountValue).replace(/%/g, '').replace(/,/g, '.').trim())
        : Number(String(discountValue).replace(/[^0-9]/g, ''));
    if (!Number.isInteger(rawNumericValue) || rawNumericValue < 1 || (discountType === 'PERCENT' && rawNumericValue > 100)) {
      setError(
        discountType === 'PERCENT'
          ? 'Mức giảm theo phần trăm phải là số nguyên từ 1 đến 100.'
          : 'Mức giảm cố định phải là số nguyên lớn hơn 0.'
      );
      return;
    }
    if (discountType === 'PERCENT' && maxDiscountAmount !== '' && (!Number.isInteger(Number(maxDiscountAmount)) || Number(maxDiscountAmount) < 1)) {
      setError('Mức giảm tối đa phải là số nguyên từ 1 trở lên (hoặc để trống nếu không giới hạn).');
      return;
    }
    if (!startsAt || !expiresAt) {
      setError('Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc áp dụng.');
      return;
    }
    if (new Date(expiresAt) < new Date(startsAt)) {
      setError('Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.');
      return;
    }
    setSubmitting(true);

    try {
      const voucherId = voucher.voucher_id || voucher.id || voucher.code;
      const startsAtIso = new Date(`${startsAt}T00:00:00.000Z`).toISOString();
      const expiresAtIso = new Date(`${expiresAt}T23:59:59.000Z`).toISOString();
      const formattedRange = `${new Date(startsAtIso).toLocaleDateString('vi-VN')} – ${new Date(expiresAtIso).toLocaleDateString('vi-VN')}`;
      const payload = {
        code,
        name: name.trim(),
        title: name.trim(),
        discountType,
        discountValue,
        ...(discountType === 'PERCENT' && Number(maxDiscountAmount) > 0
          ? { max_discount_amount: Number(maxDiscountAmount) }
          : {}),
        minOrder,
        usageLimit: Number(usageLimit) || 1000,
        starts_at: startsAtIso,
        expires_at: expiresAtIso,
        dateRange: formattedRange,
        version: voucher.version ?? 1,
      };

      await updateSellerVoucher(voucherId, payload);
      setNotification('Cập nhật voucher thành công!');
      if (onSuccess) onSuccess({ ...voucher, ...payload });
      onClose();
    } catch (err) {
      if (isCancellation(err)) return;
      console.warn('Lỗi cập nhật voucher:', err);
      setError(getSafeErrorMessage(err, 'Có lỗi xảy ra khi cập nhật voucher. Vui lòng thử lại.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen && Boolean(voucher)}
      onClose={onClose}
      title="Chỉnh sửa voucher"
      width="max-w-[580px]"
      hideHeader
      hideCloseButton
    >
      <div className="-m-4 flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 sm:py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900 tracking-tight uppercase">
              CHỈNH SỬA VOUCHER
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Cập nhật định mức ưu đãi và thời hạn áp dụng voucher
            </p>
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
        <form onSubmit={handleSubmit} className="flex-1 p-6 overflow-y-auto space-y-4 text-[13px] flex flex-col">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-[12px] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {notification && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-[12px] flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>{notification}</span>
            </div>
          )}

          {/* Program name */}
          <div>
            <label htmlFor="edit-voucher-name" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
              Tên chương trình *
            </label>
            <input
              id="edit-voucher-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>

          {/* Voucher code */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="edit-voucher-code" className="block text-[11px] font-bold text-slate-700 uppercase">
                Mã voucher *
              </label>
              {isCodeLocked && (
                <span className="text-[11px] text-amber-600 flex items-center gap-1 font-medium">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  <span>Đã có lượt dùng ({voucher.used || voucher.used_count}) – Khóa mã</span>
                </span>
              )}
            </div>
            <input
              id="edit-voucher-code"
              type="text"
              required
              disabled={isCodeLocked}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className={`w-full px-3 py-2 font-mono font-bold border rounded-lg ${
                isCodeLocked
                  ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                  : 'border-slate-300 text-slate-900 focus:outline-none focus:border-[#4F46E5]'
              }`}
            />
          </div>

          {/* Type & Discount Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label htmlFor="edit-voucher-discount-type" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Loại giảm giá
              </label>
              <select
                id="edit-voucher-discount-type"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-[#4F46E5]"
              >
                <option value="PERCENT">Phần trăm (%)</option>
                <option value="FIXED">Giảm số tiền cố định (₫)</option>
              </select>
            </div>

            <div>
              <label htmlFor="edit-voucher-discount-value" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Mức giảm *
              </label>
              <input
                id="edit-voucher-discount-value"
                type="text"
                required
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === 'PERCENT' ? '10%' : '50.000 ₫'}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          </div>

          {discountType === 'PERCENT' && (
            <div>
              <label htmlFor="edit-voucher-max-discount" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Giảm tối đa (₫)
              </label>
              <input
                id="edit-voucher-max-discount"
                type="number"
                min={0}
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="VD: 100000 (để trống nếu không giới hạn)"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          )}

          {/* Min order & Usage limit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label htmlFor="edit-voucher-min-order" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Đơn hàng tối thiểu
              </label>
              <input
                id="edit-voucher-min-order"
                type="text"
                value={minOrder}
                onChange={(e) => setMinOrder(e.target.value)}
                placeholder="200.000 ₫"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>

            <div>
              <label htmlFor="edit-voucher-usage-limit" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Số lượng phát hành
              </label>
              <input
                id="edit-voucher-usage-limit"
                type="number"
                min={Math.max(1, usedCount)}
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          </div>

          {/* Time range (ISO-8601 UTC starts_at & expires_at) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label htmlFor="edit-voucher-starts-at" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Ngày bắt đầu *
              </label>
              <input
                id="edit-voucher-starts-at"
                type="date"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>

            <div>
              <label htmlFor="edit-voucher-expires-at" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Ngày kết thúc *
              </label>
              <input
                id="edit-voucher-expires-at"
                type="date"
                required
                min={startsAt || undefined}
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5]"
              />
            </div>
          </div>

          {/* Footer actions */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0 mt-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-slate-600 hover:text-slate-800 text-[12px] font-semibold transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 text-white rounded-lg font-bold text-[12px] shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <span>Lưu thay đổi</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

EditVoucherModal.propTypes = {
  voucher: PropTypes.object,
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};
