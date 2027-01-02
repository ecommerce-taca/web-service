import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardList, Clock } from 'lucide-react';
import StatusBadge from '../../../components/common/StatusBadge';

export default function SellerOrdersTable({
  loading,
  error,
  visibleItems,
  searchQuery,
  ordersData,
  sort,
  acceptableOnPage,
  selectedIds,
  setSelectedIds,
  inFlightAcceptIds,
  reconcilingIds,
  page,
  setPage,
  size,
  setSize,
  onRetry,
  onViewDetail,
  onAcceptSingle,
  onPrepareShipment,
  onCancelOrder,
}) {
  return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
            <p className="text-[14px] font-bold text-slate-900">Không thể tải danh sách đơn hàng</p>
            <p className="text-[12px] text-rose-700 max-w-md mx-auto">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="px-4 py-2 bg-[#4F46E5] hover:bg-indigo-700 text-white rounded-lg text-[12px] font-bold cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-[13px]">
            <ClipboardList className="w-10 h-10 mx-auto mb-2 text-slate-300" aria-hidden="true" />
            <p className="font-semibold text-slate-700">Không có đơn hàng nào phù hợp</p>
            <p className="text-[12px] text-slate-400 mt-1">
              {searchQuery
                ? 'Hãy thử xóa từ khóa tìm nhanh hoặc chuyển sang trang/trạng thái khác.'
                : 'Chưa có đơn hàng nào trong trạng thái này.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 pl-5 pr-2 w-10">
                    {acceptableOnPage.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả đơn chờ xác nhận"
                        checked={
                          acceptableOnPage.length > 0 &&
                          acceptableOnPage.every((o) => selectedIds.includes(o.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(acceptableOnPage.map((o) => o.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
                      />
                    )}
                  </th>
                  <th className="py-3.5 px-4">MÃ ĐƠN & THỜI GIAN</th>
                  <th className="py-3.5 px-4">KHÁCH HÀNG</th>
                  <th className="py-3.5 px-4">THANH TOÁN</th>
                  <th className="py-3.5 px-4">TỔNG TIỀN</th>
                  <th className="py-3.5 px-4">TRẠNG THÁI</th>
                  <th className="py-3.5 px-5 text-right">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((order) => {
                  const isReconciling = Boolean(order.isReconciling || reconcilingIds[order.id]);
                  const canAccept = Boolean(order.canAccept && !isReconciling);
                  const canShip = Boolean(order.canShip && !isReconciling);
                  const canCancel = Boolean(order.canCancel && !isReconciling);
                  const isChecked = selectedIds.includes(order.id);

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-4 pl-5 pr-2">
                        {canAccept && (
                          <input
                            type="checkbox"
                            aria-label={`Chọn đơn ${order.orderNumber || order.id}`}
                            checked={isChecked}
                            onChange={(e) => {
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, order.id]
                                  : prev.filter((id) => id !== order.id)
                              );
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5]"
                          />
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-bold text-slate-900">
                          #{order.orderNumber || order.id}
                        </div>
                        {order.placedAt && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(order.placedAt).toLocaleString('vi-VN')}
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-slate-800">{order.buyerNameMasked}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-[12px] font-semibold text-slate-700">
                            {order.payment?.methodLabel || '—'}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              order.payment?.statusClass || 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {order.payment?.statusLabel || 'Chưa xác định'}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="font-extrabold text-slate-900 tabular-nums">
                          {(order.grandTotal || 0).toLocaleString('vi-VN')} ₫
                        </div>
                        {order.amounts?.hasShippingFee && (
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            Ship:{' '}
                            <span className={order.amounts.netShippingFee === 0 ? 'text-emerald-600 font-semibold' : ''}>
                              {order.amounts.netShippingFee === 0
                                ? 'Miễn phí'
                                : `${order.amounts.netShippingFee.toLocaleString('vi-VN')} ₫`}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <StatusBadge
                          status={isReconciling ? 'Chờ đối soát vận đơn' : order.statusLabel}
                          type={isReconciling ? 'warning' : order.badgeType}
                        />
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {canAccept && (
                            <button
                              type="button"
                              disabled={Boolean(inFlightAcceptIds[order.id])}
                              onClick={() => onAcceptSingle(order)}
                              className="px-3 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {inFlightAcceptIds[order.id] ? 'Đang xác nhận...' : 'Xác nhận đơn'}
                            </button>
                          )}
                          {canShip && (
                            <button
                              type="button"
                              onClick={() => onPrepareShipment(order)}
                              className="px-3 py-1 bg-indigo-50 text-[#4F46E5] hover:bg-[#4F46E5] hover:text-white rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Chuẩn bị & Giao
                            </button>
                          )}
                          {isReconciling && (
                            <button
                              type="button"
                              onClick={onRetry}
                              className="px-3 py-1 bg-amber-50 text-amber-800 hover:bg-amber-100 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              <span>Kiểm tra đồng bộ</span>
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => onCancelOrder(order)}
                              className="px-2.5 py-1 text-rose-600 hover:bg-rose-50 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer"
                            >
                              Hủy
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onViewDetail(order)}
                            className="text-[12px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Chi tiết
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {ordersData.total > 0 && (
              <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
                <div>
                  {searchQuery.trim() || sort !== 'newest' ? (
                    <>
                      Đang lọc <strong>{visibleItems.length}</strong> đơn trên trang hiện tại (Tổng trên máy chủ:{' '}
                      <strong>{Number(ordersData.total).toLocaleString('vi-VN')}</strong>)
                    </>
                  ) : (
                    <>
                      Hiển thị <strong>{visibleItems.length}</strong> / tổng{' '}
                      <strong>{Number(ordersData.total).toLocaleString('vi-VN')}</strong> đơn hàng
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={size}
                    aria-label="Số đơn mỗi trang"
                    onChange={(e) => {
                      setSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700"
                  >
                    <option value={20}>20 / trang</option>
                    <option value={50}>50 / trang</option>
                    <option value={100}>100 / trang</option>
                  </select>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Trang trước"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="font-semibold px-2">
                    Trang {ordersData.page || page} / {Math.max(1, ordersData.total_pages || 1)}
                  </span>
                  <button
                    type="button"
                    disabled={page >= (ordersData.total_pages || 1)}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Trang sau"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
  );
}
