import { Search, X, Eye } from 'lucide-react';

export default function SettlementBatchesTable({
  filteredSettlements,
  batchSearch,
  setBatchSearch,
  batchStatusFilter,
  setBatchStatusFilter,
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
              <option value="PENDING_RECONCILIATION">Chờ đối soát</option>
              <option value="COMPLETED">Đã quyết toán</option>
              <option value="FAILED">Lỗi (cần thử lại)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Batch</th>
                <th className="py-3 px-6">Kỳ</th>
                <th className="py-3 px-6 text-center">Seller</th>
                <th className="py-3 px-6 text-right">GMV</th>
                <th className="py-3 px-6 text-right">Phí</th>
                <th className="py-3 px-6 text-right">Net Payout</th>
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
                filteredSettlements.map((batch) => {
                  const isFailed = batch.status === 'FAILED';
                  const isCompleted = batch.status === 'COMPLETED';
                  return (
                    <tr key={batch.batch_id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-6 font-mono font-bold text-indigo-600">
                        <button
                          type="button"
                          onClick={() => onViewDetail(batch.batch_id)}
                          className="hover:underline font-bold text-indigo-700 cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                          <span>{batch.batch_id}</span>
                        </button>
                      </td>
                      <td className="py-3.5 px-6 font-medium text-slate-700">{batch.period}</td>
                      <td className="py-3.5 px-6 text-center font-bold text-slate-800">
                        {Number(batch.sellers_count ?? 0).toLocaleString('vi-VN')}
                      </td>
                      <td className="py-3.5 px-6 text-right font-bold text-slate-900">
                        {(Number(batch.total_gross || 0) / 1_000_000_000).toFixed(2)} tỷ
                      </td>
                      <td className="py-3.5 px-6 text-right font-bold text-rose-600">
                        {(Number(batch.total_commission || 0) / 1_000_000_000).toFixed(2)} tỷ
                      </td>
                      <td className="py-3.5 px-6 text-right font-extrabold text-indigo-600">
                        {(Number(batch.total_net || 0) / 1_000_000_000).toFixed(2)} tỷ
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold ${
                            isCompleted
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : isFailed
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {batch.status_label ||
                            (isCompleted
                              ? 'Đã quyết toán'
                              : isFailed
                              ? 'Lỗi'
                              : 'Chờ đối soát')}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {isFailed && (
                            <button
                              type="button"
                              onClick={() => onRetry(batch.batch_id)}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <span>Thử lại (2FA)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onViewDetail(batch.batch_id)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-semibold cursor-pointer"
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
