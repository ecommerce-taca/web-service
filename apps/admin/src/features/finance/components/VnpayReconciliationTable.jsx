import { Search, X, CheckCircle2, AlertTriangle, RotateCw } from 'lucide-react';

export default function VnpayReconciliationTable({
  reconciliation,
  filteredReconciliation,
  reconMatchedCount,
  reconSearch,
  setReconSearch,
  reconMatchFilter,
  setReconMatchFilter,
  loadingSummary,
  onOpenRefund,
}) {
  return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-[14px] font-bold text-slate-900 m-0 flex items-center gap-2">
              <span>Đối soát cổng thanh toán VNPAY</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                Khớp {reconMatchedCount}/{reconciliation.length}
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 m-0 mt-0.5">
              So khớp giao dịch nội bộ và phản hồi cổng thanh toán.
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
                value={reconSearch}
                onChange={(e) => setReconSearch(e.target.value)}
                placeholder="Tìm mã thanh toán, cổng..."
                aria-label="Tìm giao dịch đối soát"
                className="pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] w-44 focus:outline-none focus:border-indigo-500"
              />
              {reconSearch && (
                <button
                  type="button"
                  onClick={() => setReconSearch('')}
                  aria-label="Xóa tìm kiếm giao dịch"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={reconMatchFilter}
              aria-label="Lọc kết quả đối soát"
              onChange={(e) => setReconMatchFilter(e.target.value)}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 focus:outline-none"
            >
              <option value="ALL">Kết quả: Tất cả</option>
              <option value="MATCHED">Khớp dữ liệu</option>
              <option value="MISMATCH">Lệch dữ liệu</option>
            </select>

            <button
              type="button"
              onClick={() => onOpenRefund(null)}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <RotateCw className="w-3 h-3" aria-hidden="true" />
              <span>Tạo hoàn tiền (2FA)</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Mã Payment</th>
                <th className="py-3 px-6">Cổng thanh toán</th>
                <th className="py-3 px-6">Trạng thái Taca</th>
                <th className="py-3 px-6">Trạng thái VNPAY</th>
                <th className="py-3 px-6 text-right">Số tiền</th>
                <th className="py-3 px-6 text-center">Đối soát</th>
                <th className="py-3 px-6 text-right">Thời gian</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loadingSummary && filteredReconciliation.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`recon-skel-${idx}`} className="animate-pulse">
                    <td colSpan="8" className="py-4 px-6">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredReconciliation.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-400 text-[12px]">
                    Không có giao dịch đối soát nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredReconciliation.map((r, i) => {
                  const getStatusBadgeStyle = (st) => {
                    const upper = String(st || '').toUpperCase();
                    if (upper === 'SUCCESS' || upper === 'COMPLETED') {
                      return 'bg-emerald-50 text-emerald-700';
                    }
                    if (upper === 'FAILED' || upper === 'ERROR' || upper === 'EXPIRED') {
                      return 'bg-rose-50 text-rose-700';
                    }
                    return 'bg-amber-50 text-amber-700';
                  };
                  const numericAmt = Number(r.amount);
                  return (
                  <tr key={r.payment_id || i} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6 font-mono font-bold text-slate-900">
                      {r.payment_id}
                    </td>
                    <td className="py-3.5 px-6 font-semibold text-slate-700">{r.provider}</td>
                    <td className="py-3.5 px-6">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${getStatusBadgeStyle(r.local_status)}`}>
                        {r.local_status || '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${getStatusBadgeStyle(r.provider_status)}`}>
                        {r.provider_status || '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right font-extrabold text-slate-900">
                      {Number.isFinite(numericAmt)
                        ? new Intl.NumberFormat('vi-VN', {
                            style: 'currency',
                            currency: 'VND',
                          }).format(numericAmt)
                        : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-center">
                      {r.match ? (
                        <span className="inline-flex items-center gap-1.5 font-bold text-emerald-600 text-[12px]">
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Khớp</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-bold text-rose-600 text-[12px]">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Lệch ({r.mismatch_reason || 'N/A'})</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right text-slate-500 text-[12px]">
                      {r.checked_at ? new Date(r.checked_at).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenRefund(r);
                        }}
                        className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <RotateCw className="w-3 h-3" aria-hidden="true" />
                        <span>Hoàn tiền</span>
                      </button>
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
