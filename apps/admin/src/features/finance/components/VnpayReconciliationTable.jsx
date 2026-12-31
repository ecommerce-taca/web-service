import { Search, X, CheckCircle2, AlertTriangle, RotateCw, ChevronLeft, ChevronRight } from 'lucide-react';

const RECON_STATUS_META = {
  SUCCESS: { label: 'Thành công', className: 'bg-emerald-50 text-emerald-700' },
  PAID: { label: 'Thành công', className: 'bg-emerald-50 text-emerald-700' },
  COMPLETED: { label: 'Thành công', className: 'bg-emerald-50 text-emerald-700' },
  PENDING: { label: 'Đang chờ', className: 'bg-amber-50 text-amber-700' },
  PENDING_COD: { label: 'Chờ thu COD', className: 'bg-sky-50 text-sky-700' },
  FAILED: { label: 'Thất bại', className: 'bg-rose-50 text-rose-700' },
  ERROR: { label: 'Thất bại', className: 'bg-rose-50 text-rose-700' },
  EXPIRED: { label: 'Hết hạn', className: 'bg-rose-50 text-rose-700' },
  CANCELLED: { label: 'Đã hủy', className: 'bg-slate-100 text-slate-600' },
  PARTIALLY_REFUNDED: { label: 'Hoàn một phần', className: 'bg-indigo-50 text-indigo-700' },
  REFUNDED: { label: 'Đã hoàn tiền', className: 'bg-indigo-50 text-indigo-700' },
};

const resolveReconStatusMeta = (rawStatus) => {
  const upper = String(rawStatus || '').trim().toUpperCase();
  if (!upper) {
    return { label: '—', className: 'bg-slate-100 text-slate-500' };
  }
  return (
    RECON_STATUS_META[upper] || {
      label: 'Đang cập nhật',
      className: 'bg-amber-50 text-amber-700',
    }
  );
};

export default function VnpayReconciliationTable({
  reconciliation,
  filteredReconciliation,
  reconMatchedCount,
  reconSearch,
  setReconSearch,
  reconMatchFilter,
  setReconMatchFilter,
  reconPage = 1,
  setReconPage,
  reconMeta,
  loadingSummary,
  hasFinanceOpsRole = true,
  onOpenRefund,
}) {
  const totalPages = Math.max(1, Number(reconMeta?.total_pages) || 1);
  const totalItems = Number(reconMeta?.total ?? reconciliation.length) || 0;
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
              disabled={!hasFinanceOpsRole}
              onClick={() => hasFinanceOpsRole && onOpenRefund(null)}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 disabled:cursor-not-allowed text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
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
                <th className="py-3 px-6">Mã giao dịch</th>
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
                  const localMeta = resolveReconStatusMeta(r.local_status);
                  const providerMeta = resolveReconStatusMeta(r.provider_status);
                  const numericAmt = Number(r.amount);
                  return (
                  <tr key={r.payment_id || i} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6 font-mono font-bold text-slate-900">
                      {r.payment_id}
                    </td>
                    <td className="py-3.5 px-6 font-semibold text-slate-700">{r.provider}</td>
                    <td className="py-3.5 px-6">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${localMeta.className}`}>
                        {localMeta.label}
                      </span>
                    </td>
                    <td className="py-3.5 px-6">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${providerMeta.className}`}>
                        {providerMeta.label}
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
                          <span>{r.mismatch_reason ? `Lệch (${r.mismatch_reason})` : 'Lệch dữ liệu'}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right text-slate-500 text-[12px]">
                      {r.checked_at ? new Date(r.checked_at).toLocaleString('vi-VN') : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-center">
                      <button
                        type="button"
                        disabled={!hasFinanceOpsRole}
                        onClick={() => {
                          if (hasFinanceOpsRole) onOpenRefund(r);
                        }}
                        className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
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

        {setReconPage && totalPages > 1 && (
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-[12px] text-slate-600">
            <span>
              Trang <strong>{reconPage}</strong> / <strong>{totalPages}</strong> · Tổng{' '}
              <strong>{totalItems.toLocaleString('vi-VN')}</strong> giao dịch
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingSummary || reconPage <= 1}
                onClick={() => setReconPage((prev) => Math.max(1, prev - 1))}
                className="px-3 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-40 border border-slate-200 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Trước</span>
              </button>
              <button
                type="button"
                disabled={loadingSummary || reconPage >= totalPages}
                onClick={() => setReconPage((prev) => Math.min(totalPages, prev + 1))}
                className="px-3 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-40 border border-slate-200 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
              >
                <span>Sau</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
  );
}
