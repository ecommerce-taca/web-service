import { useState, useMemo } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import { X, Loader2, Percent, Coins, Shuffle, AlertCircle } from 'lucide-react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

// Gợi ý chương trình nhanh
const PROGRAM_SUGGESTIONS = [
  { name: 'Ưu đãi khách mới', code: 'WELCOME50K', type: 'FIXED', value: '50000', minOrder: '200000', limit: 500, days: 15 },
  { name: 'Flash Sale cuối tuần', code: 'WEEKEND15', type: 'PERCENT', value: '15', minOrder: '250000', limit: 200, days: 3 },
  { name: 'Tri ân khách quen', code: 'VIP100K', type: 'FIXED', value: '100000', minOrder: '499000', limit: 100, days: 30 },
];

const DISCOUNT_BOXES = {
  FIXED: [
    { label: '20.000 ₫', val: '20000' },
    { label: '50.000 ₫', val: '50000' },
    { label: '100.000 ₫', val: '100000' },
    { label: '200.000 ₫', val: '200000' },
  ],
  PERCENT: [
    { label: '5%', val: '5' },
    { label: '10%', val: '10' },
    { label: '15%', val: '15' },
    { label: '20%', val: '20' },
    { label: '30%', val: '30' },
  ],
};

const MIN_ORDER_BOXES = [
  { label: '0 ₫', val: '0' },
  { label: '99.000 ₫', val: '99000' },
  { label: '199.000 ₫', val: '199000' },
  { label: '499.000 ₫', val: '499000' },
];

const USAGE_LIMIT_BOXES = [50, 100, 200, 500, 1000];

const DURATION_BOXES = [
  { label: '3 ngày', days: 3 },
  { label: '7 ngày', days: 7 },
  { label: '15 ngày', days: 15 },
  { label: '30 ngày', days: 30 },
  { label: 'Đến cuối tháng', days: 'END_OF_MONTH' },
];

function addDaysToIso(days) {
  const start = new Date();
  let end = new Date(start);
  if (days === 'END_OF_MONTH') {
    end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  } else {
    end.setDate(start.getDate() + (Number(days) || 7));
  }
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

function formatViDate(iso) {
  if (!iso || !iso.includes('-')) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function generateRandomCode(prefix = 'TACA') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${prefix}${rand}`;
}

export default function CreateVoucherModal({ isOpen, onClose, onCreate }) {
  const defaultRange = useMemo(() => addDaysToIso(7), []);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState('FIXED');
  const [discountValue, setDiscountValue] = useState('');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [minOrder, setMinOrder] = useState('0');
  const [usageLimit, setUsageLimit] = useState('500');
  const [startDate, setStartDate] = useState(defaultRange.startDate);
  const [endDate, setEndDate] = useState(defaultRange.endDate);
  const [formError, setFormError] = useState(null);
  const [notification, setNotification] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const estimatedBudget = useMemo(() => {
    const limitNum = Number(usageLimit) || 0;
    const valNum = Number(discountValue) || 0;
    if (!limitNum || !valNum) return '—';
    if (discountType === 'PERCENT') {
      return `Giảm ${valNum}% tối đa cho ${limitNum.toLocaleString('vi-VN')} lượt`;
    }
    const total = valNum * limitNum;
    return `Tối đa ${total.toLocaleString('vi-VN')} ₫ (${limitNum.toLocaleString('vi-VN')} lượt)`;
  }, [discountValue, usageLimit, discountType]);

  if (!isOpen) return null;

  const handleSelectProgram = (sug) => {
    const range = addDaysToIso(sug.days);
    setName(sug.name);
    setCode(sug.code);
    setDiscountType(sug.type);
    setDiscountValue(sug.value);
    setMaxDiscountAmount('');
    setMinOrder(sug.minOrder);
    setUsageLimit(String(sug.limit));
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setFormError(null);
  };

  const handleSelectType = (type) => {
    setDiscountType(type);
    setDiscountValue(type === 'PERCENT' ? '15' : '50000');
    if (type !== 'PERCENT') {
      setMaxDiscountAmount('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!name.trim()) {
      setFormError('Vui lòng nhập tên chương trình khuyến mãi.');
      return;
    }
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode.length < 3) {
      setFormError('Mã voucher phải có ít nhất 3 ký tự.');
      return;
    }
    const numericDiscount = Number(discountValue);
    if (!Number.isInteger(numericDiscount) || numericDiscount <= 0) {
      setFormError('Mức giảm phải là số nguyên lớn hơn 0.');
      return;
    }
    if (discountType === 'PERCENT' && numericDiscount > 100) {
      setFormError('Mức giảm theo phần trăm không được vượt quá 100%.');
      return;
    }
    if (discountType === 'PERCENT' && maxDiscountAmount !== '' && (!Number.isInteger(Number(maxDiscountAmount)) || Number(maxDiscountAmount) < 1)) {
      setFormError('Mức giảm tối đa phải là số nguyên từ 1 trở lên (hoặc để trống nếu không giới hạn).');
      return;
    }
    const numericLimit = Number(usageLimit);
    if (!Number.isInteger(numericLimit) || numericLimit < 1) {
      setFormError('Tổng lượt sử dụng phải là số nguyên từ 1 trở lên.');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setFormError('Ngày kết thúc phải sau hoặc cùng ngày bắt đầu.');
      return;
    }

    const formattedValue =
      discountType === 'PERCENT'
        ? `${numericDiscount}%`
        : `${numericDiscount.toLocaleString('vi-VN')} ₫`;
    const formattedMinOrder = `${(Number(minOrder) || 0).toLocaleString('vi-VN')} ₫`;
    const formattedDateRange = `${formatViDate(startDate)} – ${formatViDate(endDate)}`;

    setSubmitting(true);
    setNotification('Đang tạo voucher cho cửa hàng...');
    try {
      if (onCreate) {
        await onCreate({
          name: name.trim(),
          title: name.trim(),
          code: cleanCode,
          discountType,
          discountValue: formattedValue,
          ...(discountType === 'PERCENT' && Number(maxDiscountAmount) > 0
            ? { max_discount_amount: Number(maxDiscountAmount) }
            : {}),
          minOrder: formattedMinOrder,
          budget: estimatedBudget,
          usageLimit: numericLimit,
          dateRange: formattedDateRange,
          start_date: startDate,
          end_date: endDate,
          scope: 'ALL',
          targetAudience: 'ALL',
        });
      }
      setNotification(null);
      onClose();
    } catch (err) {
      setNotification(null);
      if (!isCancellation(err)) {
        setFormError(getSafeErrorMessage(err, 'Không thể tạo voucher mới. Vui lòng thử lại.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Tạo voucher mới"
      width="max-w-[620px]"
      hideHeader
      hideCloseButton
    >
      <div className="-m-4 flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <h2 className="text-[17px] font-bold text-slate-900 tracking-tight uppercase">
              TẠO VOUCHER CỬA HÀNG
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Thiết lập mã giảm giá áp dụng cho toàn gian hàng
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4 text-[13px]">
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[12px] flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {/* 1. TÊN CHƯƠNG TRÌNH */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold text-slate-700 uppercase">
                Tên chương trình *
              </label>
              <span className="text-[11px] text-slate-400 font-normal">Chọn gợi ý hoặc tự nhập</span>
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Ưu đãi khách mới..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5] text-xs font-medium"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {PROGRAM_SUGGESTIONS.map((sug) => {
                const isSelected = name === sug.name;
                return (
                  <button
                    key={sug.name}
                    type="button"
                    onClick={() => handleSelectProgram(sug)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-all cursor-pointer flex items-center gap-1 ${
                      isSelected
                        ? 'border-[#4F46E5] bg-indigo-50 text-[#4F46E5] font-bold shadow-sm'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span>{sug.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. MÃ VOUCHER */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold text-slate-700 uppercase">
                Mã voucher *
              </label>
              <button
                type="button"
                onClick={() => setCode(generateRandomCode('TACA'))}
                className="text-[11px] font-bold text-[#4F46E5] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Shuffle className="w-3 h-3" aria-hidden="true" />
                <span>Tạo mã ngẫu nhiên</span>
              </button>
            </div>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
              placeholder="VD: WELCOME50K"
              className="w-full px-3 py-2 font-mono font-bold border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#4F46E5] text-xs uppercase tracking-wider"
            />
          </div>

          {/* 3. LOẠI GIẢM GIÁ */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
              Loại giảm giá *
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'FIXED', label: 'Giảm số tiền', icon: Coins },
                { id: 'PERCENT', label: 'Giảm theo %', icon: Percent },
              ].map((item) => {
                const Icon = item.icon;
                const isSelected = discountType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectType(item.id)}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                      isSelected
                        ? 'border-[#4F46E5] bg-indigo-50/70 text-[#4F46E5] ring-2 ring-[#4F46E5]/20 font-bold'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isSelected ? 'text-[#4F46E5]' : 'text-slate-500'}`} aria-hidden="true" />
                    <span className="text-[12px]">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. MỨC GIẢM & ĐƠN TỐI THIỂU */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                {discountType === 'PERCENT' ? 'Mức giảm (%) *' : 'Mức giảm (₫) *'}
              </label>
              <input
                type="number"
                min="1"
                max={discountType === 'PERCENT' ? '100' : undefined}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === 'PERCENT' ? 'VD: 15' : 'VD: 50000'}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:outline-none focus:border-[#4F46E5] text-xs bg-white mb-1.5"
              />
              <div className="flex flex-wrap gap-1">
                {(DISCOUNT_BOXES[discountType] || DISCOUNT_BOXES.FIXED).map((preset) => {
                  const isSelected = discountValue === preset.val;
                  return (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => setDiscountValue(preset.val)}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#4F46E5] bg-[#4F46E5] text-white font-bold'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Đơn tối thiểu (₫) *
              </label>
              <input
                type="number"
                min="0"
                value={minOrder}
                onChange={(e) => setMinOrder(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:outline-none focus:border-[#4F46E5] text-xs bg-white mb-1.5"
              />
              <div className="flex flex-wrap gap-1">
                {MIN_ORDER_BOXES.map((preset) => {
                  const isSelected = minOrder === preset.val;
                  return (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => setMinOrder(preset.val)}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#4F46E5] bg-[#4F46E5] text-white font-bold'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {discountType === 'PERCENT' && (
            <div>
              <label htmlFor="create-voucher-max-discount" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Giảm tối đa (₫) (tùy chọn)
              </label>
              <input
                id="create-voucher-max-discount"
                type="number"
                min="0"
                step="10000"
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="VD: 100000 (để trống nếu không giới hạn)"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:outline-none focus:border-[#4F46E5] text-xs bg-white"
              />
            </div>
          )}

          {/* 5. LƯỢT DÙNG & THỜI GIAN ÁP DỤNG */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Tổng lượt dùng tối đa *
              </label>
              <input
                type="number"
                min="1"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:outline-none focus:border-[#4F46E5] text-xs bg-white mb-1.5"
              />
              <div className="flex flex-wrap gap-1">
                {USAGE_LIMIT_BOXES.map((cnt) => {
                  const isSelected = Number(usageLimit) === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setUsageLimit(String(cnt))}
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#4F46E5] bg-[#4F46E5] text-white font-bold'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600'
                      }`}
                    >
                      {cnt.toLocaleString('vi-VN')} lượt
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">
                Ngân sách ước tính: <strong className="text-slate-700">{estimatedBudget}</strong>
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Thời gian áp dụng *
              </label>
              <div className="grid grid-cols-2 gap-2 mb-1.5">
                <input
                  type="date"
                  aria-label="Ngày bắt đầu"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:border-[#4F46E5] text-xs bg-white"
                />
                <input
                  type="date"
                  aria-label="Ngày kết thúc"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:border-[#4F46E5] text-xs bg-white"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {DURATION_BOXES.map((dur) => (
                  <button
                    key={dur.label}
                    type="button"
                    onClick={() => {
                      const range = addDaysToIso(dur.days);
                      setStartDate(range.startDate);
                      setEndDate(range.endDate);
                    }}
                    className="px-2 py-0.5 rounded-md border text-[11px] font-medium transition-all cursor-pointer border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:border-slate-300"
                  >
                    {dur.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {notification && (
            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-[#4F46E5] font-semibold text-center text-[12px] animate-in fade-in flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 shrink-0 text-[#4F46E5] animate-spin" aria-hidden="true" />
              <span>{notification}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 text-slate-500 hover:text-slate-800 disabled:opacity-50 text-[12px] font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-50 text-white rounded-lg font-bold text-[12px] shadow-sm transition-colors cursor-pointer"
            >
              {submitting ? 'Đang tạo...' : 'Tạo voucher'}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

CreateVoucherModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onCreate: PropTypes.func,
};
