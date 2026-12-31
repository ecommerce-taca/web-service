import { Search, X, Eye } from 'lucide-react';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';
import { formatSettlementPeriod } from '../utils/adminFinanceState';

const SETTLEMENT_STATUS_META = {
  OPEN: { label: 'Đang mở kỳ', className: 'bg-sky-50 text-sky-700 border border-sky-200' },
  PROCESSING: { label: 'Đang xử lý', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  PENDING_RECONCILIATION: { label: 'Chờ đối soát', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  COMPLETED: { label: 'Đã quyết toán', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  PARTIALLY_COMPLETED: { label: 'Hoàn tất một phần', className: 'bg-amber-50 text-amber-700 border border-amber-200' },
  FAILED: { label: 'Lỗi quyết toán', className: 'bg-rose-50 text-rose-700 border border-rose-200' },
};

const formatBatchMoney = (amount) => {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '—';
  return formatCurrencyVnd(num);
};

export default function SettlementBatchesTable({
  filteredSettlements,
  batchSearch,
  setBatchSearch,
  batchStatusFilter,
  setBatchStatusFilter,
  hasFinanceOpsRole = true,
  onViewDetail,
  onRetry,
}) {
  return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-[14px] font-bold text-slate-900 m-0">
              Đợt quyết toán cho Seller ({filteredSettlements.length})
            </h2>
            <p className="text-[11px] text-slate-500 m-0 mt-0.5">
              Tiến trình tự động T+2; cho phép xem chi tiết và thử lại (2FA) lô bị lỗi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                placeholder="Tìm mã Batch, kỳ..."
                aria-label="Tìm lô quyết toán"
                className="pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] w-44 focus:outline-none focus:border-indigo-500"
              />
              {batchSearch && (
                <button
                  type="button"
                  onClick={() => setBatchSearch('')}
                  aria-label="Xóa tìm kiếm lô"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={batchStatusFilter}
              aria-label="Lọc trạng thái lô quyết toán"
              onChange={(e) => setBatchStatusFilter(e.target.value)}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
            >
              <option value="ALL">Trạng thái: Tất cả</option>
              <option value="OPEN">Đang mở kỳ</option>
              <option value="PROCESSING">Đang xử lý</option>
              <option value="PENDING_RECONCILIATION">Chờ đối soát</option>
              <option value="COMPLETED">Đã quyết toán</option>
              <option value="PARTIALLY_COMPLETED">Hoàn tất một phần</option>
              <option value="FAILED">Lỗi (cần thử lại)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Mã đợt</th>
                <th className="py-3 px-6">Kỳ quyết toán</th>
                <th className="py-3 px-6 text-center">Cửa hàng</th>
                <th className="py-3 px-6 text-right">Tổng doanh thu</th>
                <th className="py-3 px-6 text-right">Phí sàn</th>
                <th className="py-3 px-6 text-right">Thực chi</th>
                <th className="py-3 px-6 text-center">Trạng thái</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredSettlements.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-400 text-[12px]">
                    Không có lô quyết toán nào khớp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredSettlements.map((batch, idx) => {
                  const batchId = batch.id || batch.batch_id || '';
                  const periodLabel = formatSettlementPeriod(batch);
                  const shopCount = Number(batch.shop_count ?? batch.sellers_count ?? 0);
                  const statusUpper = String(batch.status || '').toUpperCase();
                  const isRetryable =
                    statusUpper === 'FAILED' || statusUpper === 'PARTIALLY_COMPLETED';
                  const statusMeta = SETTLEMENT_STATUS_META[statusUpper] || {
                    label: batch.status_label || 'Chờ đối soát',
                    className: 'bg-amber-50 text-amber-700 border border-amber-200',
                  };
                  return (
                    <tr key={batchId || `batch-${idx}`} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-6 font-mono font-bold text-indigo-600">
                        <button
                          type="button"
                          disabled={!batchId || !hasFinanceOpsRole}
                          onClick={() => hasFinanceOpsRole && onViewDetail(batchId)}
                          className="hover:underline font-bold text-indigo-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                          title={batchId}
                        >
                          <Eye className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
                          <span>{batchId ? (batchId.length > 18 ? `${batchId.slice(0, 8)}...${batchId.slice(-4)}` : batchId) : '—'}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-6 font-medium text-slate-700">{periodLabel}</td>
                      <td className="py-3.5 px-6 text-center font-bold text-slate-800">
                        {shopCount.toLocaleString('vi-VN')}
                      </td>
                      <td className="py-3.5 px-6 text-right font-bold text-slate-900">
                        {formatBatchMoney(batch.total_gross)}
                      </td>
                      <td className="py-3.5 px-6 text-right font-bold text-rose-600">
                        {formatBatchMoney(batch.total_commission)}
                      </td>
                      <td className="py-3.5 px-6 text-right font-extrabold text-indigo-600">
                        {formatBatchMoney(batch.total_net)}
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold ${statusMeta.className}`}
                        >
                          {batch.status_label || statusMeta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {isRetryable && batchId && hasFinanceOpsRole && (
                            <button
                              type="button"
                              onClick={() => hasFinanceOpsRole && onRetry(batchId)}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <span>Thử lại (2FA)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!batchId || !hasFinanceOpsRole}
                            onClick={() => hasFinanceOpsRole && onViewDetail(batchId)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 rounded text-[11px] font-semibold cursor-pointer"
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
  );
}
