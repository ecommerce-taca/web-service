import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { X, AlertCircle, PackagePlus, PackageMinus, RefreshCw } from 'lucide-react';
import {
  adjustSellerInventory,
  generateInventoryIdempotencyKey,
  INVENTORY_QTY_MAX,
  INVENTORY_REASON_MAX_LENGTH,
} from '../services/seller-inventory.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  formatOptionalNumberVi,
  parseOptionalFiniteNumber,
} from '../../../../../../shared/utils/format';

const REASON_PRESETS = [
  'Nhập thêm hàng mới từ kho',
  'Kiểm kê lại thực tế kho',
  'Hàng hư hỏng / xuất hủy',
  'Thu hồi hàng lỗi từ vận chuyển',
];

const QUICK_ADD_PRESETS = [1, 5, 10, 50, 100];
const QUICK_SUBTRACT_PRESETS = [1, 5, 10, 20];

const shouldRotateIdempotencyKeyOnError = (err) => {
  const code = String(err?.code || '').toUpperCase();
  const status = Number(err?.status ?? err?.response?.status ?? 0);
  if (code === 'INVENTORY_IDEMPOTENCY_CONFLICT') return true;
  if (status >= 400 && status < 500 && status !== 429 && code !== 'INVENTORY_CONCURRENCY_CONFLICT') {
    return true;
  }
  return false;
};

export default function StockAdjustModal({
  isOpen,
  onClose,
  item,
  onSuccess,
  onReloadInventory,
}) {
  const [mode, setMode] = useState('add'); // 'add' | 'subtract' | 'set'
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState(REASON_PRESETS[0]);
  const [customReason, setCustomReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isConcurrencyError, setIsConcurrencyError] = useState(false);

  const idempotencyKeyRef = useRef(generateInventoryIdempotencyKey('seller-adj'));
  const submittingRef = useRef(false);

  const regenerateIdempotencyKey = () => {
    idempotencyKeyRef.current = generateInventoryIdempotencyKey('seller-adj');
  };

  useEffect(() => {
    if (!isOpen || !item) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, item, loading, onClose]);

  if (!isOpen || !item) return null;

  const currentAvailable = Number(item.available_qty ?? 0);
  const currentReserved = parseOptionalFiniteNumber(item.reserved_qty);
  const currentManagedTotal =
    currentReserved !== null ? currentAvailable + currentReserved : null;
  const parsedRaw = amount === '' ? NaN : Number(amount);
  const isValidInt = Number.isInteger(parsedRaw) && parsedRaw >= 0;

  let delta = 0;
  if (isValidInt) {
    if (mode === 'add') delta = parsedRaw;
    else if (mode === 'subtract') delta = -parsedRaw;
    else delta = parsedRaw - currentAvailable;
  }

  const finalAvailable = currentAvailable + delta;
  const finalReason = (reason === 'CUSTOM' ? customReason : reason).trim();

  const inlineAmountHint =
    amount === ''
      ? null
      : !isValidInt
        ? 'Số lượng phải là số nguyên không âm.'
        : delta === 0
          ? mode === 'set'
            ? 'Số lượng mới đang bằng tồn kho khả dụng hiện tại.'
            : 'Số lượng thay đổi phải lớn hơn 0.'
          : finalAvailable < 0
            ? `Không thể giảm vượt quá số lượng khả dụng hiện tại (${currentAvailable.toLocaleString('vi-VN')}).`
            : finalAvailable > INVENTORY_QTY_MAX
              ? `Tồn kho sau điều chỉnh không được vượt quá ${INVENTORY_QTY_MAX.toLocaleString('vi-VN')}.`
              : null;

  const isSubmitBlocked =
    loading ||
    item.status !== 'ACTIVE' ||
    amount === '' ||
    Boolean(inlineAmountHint) ||
    !finalReason;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setErrorMsg(null);
    setIsConcurrencyError(false);

    if (item.status !== 'ACTIVE') {
      setErrorMsg('Chỉ có thể điều chỉnh tồn kho cho phân loại đang ở trạng thái Đang bán.');
      return;
    }

    if (!isValidInt) {
      setErrorMsg('Số lượng phải là số nguyên không âm.');
      return;
    }

    if (delta === 0) {
      setErrorMsg('Số lượng điều chỉnh phải khác 0.');
      return;
    }

    if (finalAvailable < 0) {
      setErrorMsg(`Không thể giảm vượt quá số lượng khả dụng hiện tại (${currentAvailable}).`);
      return;
    }

    if (finalAvailable > INVENTORY_QTY_MAX) {
      setErrorMsg(
        `Tồn kho sau điều chỉnh không được vượt quá ${INVENTORY_QTY_MAX.toLocaleString('vi-VN')}.`
      );
      return;
    }

    if (!finalReason) {
      setErrorMsg('Vui lòng nhập hoặc chọn lý do điều chỉnh tồn kho.');
      return;
    }

    if (finalReason.length > INVENTORY_REASON_MAX_LENGTH) {
      setErrorMsg(`Lý do không được vượt quá ${INVENTORY_REASON_MAX_LENGTH} ký tự.`);
      return;
    }

    const versionNum = Number(item.version);
    if (!Number.isInteger(versionNum) || versionNum < 1) {
      setErrorMsg('Thiếu thông tin đồng bộ dữ liệu. Vui lòng tải lại danh sách tồn kho.');
      return;
    }

    try {
      submittingRef.current = true;
      setLoading(true);
      const res = await adjustSellerInventory(
        item.sku_id,
        {
          delta_available: delta,
          reason: finalReason,
          version: versionNum,
        },
        { idempotencyKey: idempotencyKeyRef.current }
      );
      const updated = res?.data || res;
      if (onSuccess) {
        onSuccess(updated);
      }
      onClose();
    } catch (err) {
      if (isCancellation(err)) return;
      if (shouldRotateIdempotencyKeyOnError(err)) {
        regenerateIdempotencyKey();
      }
      setIsConcurrencyError(Boolean(err?.isConcurrencyConflict));
      setErrorMsg(getSafeErrorMessage(err, 'Điều chỉnh tồn kho thất bại.'));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-adjust-title"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-[500px] overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
          <div>
            <h2 id="stock-adjust-title" className="text-[16px] font-bold text-slate-900">
              Điều chỉnh tồn kho khả dụng
            </h2>
            <p className="text-[12px] font-mono text-slate-500 mt-0.5">
              {item.seller_sku || item.sku_id}
            </p>
          </div>
          <button
            type="button"
            onClick={() => !loading && onClose()}
            disabled={loading}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-[13px]">
          {/* Current Balances Summary */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Tổng đang quản lý</div>
                <div className="text-[18px] font-extrabold text-slate-800 mt-0.5">
                  {formatOptionalNumberVi(currentManagedTotal)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Khả dụng bán</div>
                <div className="text-[18px] font-extrabold text-indigo-700 mt-0.5">
                  {currentAvailable.toLocaleString('vi-VN')}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase">Đang giữ đơn</div>
                <div className="text-[18px] font-extrabold text-slate-500 mt-0.5">
                  {formatOptionalNumberVi(currentReserved)}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 m-0 pt-1.5 border-t border-slate-200/70">
              Tổng đang quản lý = Khả dụng + Đang giữ (không bao gồm hàng đã xuất/commit và không đại diện cho tổng tồn vật lý thực tế). Thao tác này chỉ điều chỉnh phần hàng khả dụng bán.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-[12px] space-y-2">
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
              {isConcurrencyError && onReloadInventory && (
                <button
                  type="button"
                  onClick={onReloadInventory}
                  className="px-3 py-1 bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Tải lại tồn kho mới nhất</span>
                </button>
              )}
            </div>
          )}

          {/* Mode Tabs */}
          <div>
            <span className="block text-[11px] font-bold uppercase text-slate-600 mb-1.5">
              Phương thức điều chỉnh
            </span>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('add');
                  regenerateIdempotencyKey();
                }}
                className={`py-2 px-3 rounded-xl border text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  mode === 'add'
                    ? 'bg-indigo-50 border-[#4F46E5] text-[#4F46E5]'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <PackagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Nhập thêm (+)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('subtract');
                  regenerateIdempotencyKey();
                }}
                className={`py-2 px-3 rounded-xl border text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  mode === 'subtract'
                    ? 'bg-rose-50 border-rose-500 text-rose-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <PackageMinus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Giảm trừ (-)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('set');
                  if (amount === '') {
                    setAmount(String(currentAvailable));
                  }
                  regenerateIdempotencyKey();
                }}
                className={`py-2 px-3 rounded-xl border text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  mode === 'set'
                    ? 'bg-emerald-50 border-emerald-600 text-emerald-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>Đặt số mới (=)</span>
              </button>
            </div>
          </div>

          {/* Quantity Input */}
          <div>
            <label
              htmlFor="adjust-amount-input"
              className="block text-[11px] font-bold uppercase text-slate-600 mb-1"
            >
              {mode === 'set'
                ? 'Số lượng khả dụng mới (0 – 999.999.999) *'
                : 'Số lượng thay đổi *'}
            </label>
            <input
              id="adjust-amount-input"
              type="number"
              min={mode === 'set' ? '0' : '1'}
              max={INVENTORY_QTY_MAX}
              step="1"
              autoFocus
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                regenerateIdempotencyKey();
              }}
              placeholder={mode === 'set' ? `Hiện tại: ${currentAvailable}` : 'Nhập số lượng...'}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-[15px] font-bold text-slate-900 focus:outline-none ${
                inlineAmountHint
                  ? 'border-rose-400 focus:border-rose-500 bg-rose-50/20'
                  : 'border-slate-300 focus:border-[#4F46E5]'
              }`}
              required
            />

            {mode !== 'set' && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 font-medium">Chọn nhanh:</span>
                {(mode === 'add' ? QUICK_ADD_PRESETS : QUICK_SUBTRACT_PRESETS).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={mode === 'subtract' && preset > currentAvailable}
                    onClick={() => {
                      setAmount(String(preset));
                      regenerateIdempotencyKey();
                    }}
                    className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      mode === 'add'
                        ? 'border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-[#4F46E5]'
                        : 'border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700'
                    }`}
                  >
                    {mode === 'add' ? `+${preset}` : `-${preset}`}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-1.5 flex items-center justify-between text-[12px]">
              <span className="text-slate-500">
                Chênh lệch áp dụng:{' '}
                <strong className="font-mono text-slate-800">
                  {delta > 0 ? `+${delta}` : delta}
                </strong>
              </span>
              <span className="text-slate-500">
                Sau điều chỉnh:{' '}
                <strong
                  className={
                    finalAvailable < 0 || finalAvailable > INVENTORY_QTY_MAX
                      ? 'text-rose-600'
                      : 'text-emerald-700'
                  }
                >
                  {Number.isFinite(finalAvailable) ? finalAvailable.toLocaleString('vi-VN') : '—'}
                </strong>
              </span>
            </div>
            {inlineAmountHint && (
              <p className="mt-1 text-[11px] font-semibold text-rose-600 m-0">
                {inlineAmountHint}
              </p>
            )}
          </div>

          {/* Reason Selector */}
          <div>
            <label
              htmlFor="adjust-reason-select"
              className="block text-[11px] font-bold uppercase text-slate-600 mb-1"
            >
              Lý do điều chỉnh *
            </label>
            <select
              id="adjust-reason-select"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                regenerateIdempotencyKey();
              }}
              className="w-full px-3.5 py-2 border border-slate-300 rounded-xl text-[13px] text-slate-900 focus:outline-none focus:border-[#4F46E5] bg-white"
            >
              {REASON_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
              <option value="CUSTOM">Nhập lý do khác...</option>
            </select>

            {reason === 'CUSTOM' && (
              <input
                type="text"
                maxLength={INVENTORY_REASON_MAX_LENGTH}
                value={customReason}
                onChange={(e) => {
                  setCustomReason(e.target.value);
                  regenerateIdempotencyKey();
                }}
                placeholder="Nhập lý do chi tiết (tối đa 255 ký tự)..."
                className="mt-2 w-full px-3.5 py-2 border border-slate-300 rounded-xl text-[13px] text-slate-900 focus:outline-none focus:border-[#4F46E5]"
                required
              />
            )}
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={isSubmitBlocked}
              className="px-5 py-2 text-[13px] font-bold text-white bg-[#4F46E5] hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl cursor-pointer transition-colors"
            >
              {loading ? 'Đang lưu...' : 'Xác nhận điều chỉnh'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

StockAdjustModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  item: PropTypes.shape({
    sku_id: PropTypes.string.isRequired,
    product_id: PropTypes.string,
    seller_sku: PropTypes.string,
    available_qty: PropTypes.number,
    reserved_qty: PropTypes.number,
    status: PropTypes.string,
    version: PropTypes.number,
  }),
  onSuccess: PropTypes.func,
  onReloadInventory: PropTypes.func,
};
