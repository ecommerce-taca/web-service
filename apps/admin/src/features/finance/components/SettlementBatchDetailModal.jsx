import { useEffect } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { X, AlertTriangle, Building2 } from 'lucide-react';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';
import {
  canRenderSettlementBatchDetailModal,
  formatSettlementPeriod,
} from '../utils/adminFinanceState';

const ITEM_STATUS_META = {
  COMPLETED: { label: 'Đã chi trả', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  RELEASED: { label: 'Đã chi trả', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  FAILED: { label: 'Thất bại', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
  PENDING: { label: 'Chờ giải ngân', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  PARTIALLY_HELD: { label: 'Giữ một phần', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
};

export default function SettlementBatchDetailModal({
  isOpen,
  onClose,
  batchDetail,
  onRetry,
  hasFinanceOpsRole = false,
}) {
  const canRender = canRenderSettlementBatchDetailModal({
    isOpen,
    batchDetail,
    hasFinanceOpsRole,
  });

  useEffect(() => {
    if (!canRender) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [canRender, onClose]);

  if (!canRender) return null;

  const resolvedBatchId = batchDetail.id || batchDetail.batch_id || '—';
  const resolvedPeriod = formatSettlementPeriod(batchDetail);
  const status = String(batchDetail.status || '').toUpperCase();
  const isRetryable = status === 'FAILED' || status === 'PARTIALLY_COMPLETED';
  const {
    total_gross,
    total_commission,
    total_net,
    total_released,
    total_held,
    last_error,
  } = batchDetail;
  const rows = Array.isArray(batchDetail.items)
    ? batchDetail.items
    : Array.isArray(batchDetail.shops)
      ? batchDetail.shops
      : [];

  const formatVnd = formatCurrencyVnd;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settlement-detail-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 py-6 sm:py-10 bg-slate-900/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative my-auto bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 id="settlement-detail-title" className="text-[18px] font-bold text-slate-900 tracking-tight">
                Chi tiết Đợt quyết toán #{resolvedBatchId}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  status === 'COMPLETED'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : status === 'FAILED'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {status === 'COMPLETED'
                  ? 'Đã quyết toán'
                  : status === 'FAILED'
                    ? 'Thất bại'
                    : status === 'PARTIALLY_COMPLETED'
                      ? 'Hoàn tất một phần'
                      : 'Đang xử lý'}
              </span>
            </div>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Kỳ quyết toán: <strong className="text-slate-800">{resolvedPeriod}</strong> · Danh sách phân bổ doanh thu chi tiết theo từng nhà bán hàng
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Batch Overview Summary */}
        <div className="p-6 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 shrink-0">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Tổng doanh thu</span>
            <div className="text-[17px] font-black text-slate-900 mt-1">
              {formatVnd(total_gross)}
            </div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Phí sàn thu về</span>
            <div className="text-[17px] font-black text-rose-600 mt-1">
              {formatVnd(total_commission)}
            </div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Thực chi cửa hàng</span>
            <div className="text-[17px] font-black text-indigo-600 mt-1">
              {formatVnd(total_net)}
            </div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Đã giải ngân</span>
            <div className="text-[17px] font-black text-emerald-600 mt-1">
              {formatVnd(total_released)}
            </div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Đang tạm giữ</span>
            <div className="text-[17px] font-black text-amber-600 mt-1">
              {formatVnd(total_held)}
            </div>
          </div>
        </div>

        {/* Shops breakdown table */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {last_error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[12px] text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong>Lỗi quyết toán gần nhất:</strong> {last_error}
              </span>
            </div>
          )}
          <h3 className="text-[13px] font-bold text-slate-800 uppercase tracking-wider mb-3">
            DANH SÁCH GIAN HÀNG THUỘC ĐỢT ({rows.length})
          </h3>
          <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-100/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4">Gian hàng</th>
                  <th className="py-3 px-4">Ví / Tài khoản nhận</th>
                  <th className="py-3 px-4 text-right">Doanh thu gộp</th>
                  <th className="py-3 px-4 text-right">Phí sàn</th>
                  <th className="py-3 px-4 text-right">Thực nhận</th>
                  <th className="py-3 px-4 text-center">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-slate-400 text-[12px]">
                      Chưa có gian hàng nào trong đợt quyết toán này.
                    </td>
                  </tr>
                ) : (
                  rows.map((s, idx) => {
                    const itemStatus = String(s.status || '').toUpperCase();
                    const itemMeta = ITEM_STATUS_META[itemStatus] || {
                      label: 'Đang chờ duyệt',
                      className: 'bg-amber-50 text-amber-700 border border-amber-200',
                    };
                    return (
                      <tr key={s.id || s.shop_id || `item-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-slate-900">
                          <div className="flex items-center gap-2">
                            <Building2 className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
                            <div>
                              <div>{s.shop_name || s.shop_id}</div>
                              <div className="text-[11px] text-slate-400 font-normal font-mono">{s.shop_id}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 text-[12px] font-mono">
                          {s.bank_masked || (s.wallet_id ? `Ví ${String(s.wallet_id).slice(0, 8)}...` : 'Chưa cập nhật')}
                        </td>
                        <td className="py-3.5 px-4 text-right font-medium text-slate-800">
                          {formatVnd(s.gross)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-semibold text-rose-600">
                          -{formatVnd(s.commission)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-bold text-slate-900">
                          <div>{formatVnd(s.net)}</div>
                          {Number(s.held_amount) > 0 && (
                            <div className="text-[11px] font-semibold text-amber-600">
                              Tạm giữ: {formatVnd(s.held_amount)}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold ${itemMeta.className}`}
                          >
                            {itemMeta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <div className="text-[12px] text-slate-500">
            Số liệu được hạch toán tự động từ ví người bán và lịch sử giao dịch thanh toán.
          </div>
          <div className="flex items-center gap-3">
            {isRetryable && onRetry && resolvedBatchId !== '—' && hasFinanceOpsRole === true && (
              <button
                type="button"
                onClick={() => hasFinanceOpsRole === true && onRetry(resolvedBatchId)}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-[12px] shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Thử lại đợt quyết toán</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl font-bold text-[12px] shadow-2xs transition-colors cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

SettlementBatchDetailModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  batchDetail: PropTypes.shape({
    id: PropTypes.string,
    batch_id: PropTypes.string,
    period: PropTypes.string,
    period_start: PropTypes.string,
    period_end: PropTypes.string,
    status: PropTypes.string,
    total_gross: PropTypes.number,
    total_commission: PropTypes.number,
    total_net: PropTypes.number,
    total_released: PropTypes.number,
    total_held: PropTypes.number,
    last_error: PropTypes.string,
    items: PropTypes.array,
    shops: PropTypes.array,
  }),
  onRetry: PropTypes.func,
  hasFinanceOpsRole: PropTypes.bool,
};
