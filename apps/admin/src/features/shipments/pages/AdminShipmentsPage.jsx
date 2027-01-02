import { useState, useEffect, useCallback, useRef } from 'react';
import { Search, RefreshCw, AlertCircle, Truck, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { Modal } from '@taca/ui-components';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { getCarrierDisplayName, resolveShipmentFeeInfo, sortShipmentTimelineDesc } from '../../../../../../shared/utils/shipment';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';

// Chỉ gồm 7 trạng thái chính thức BE v1 ShipmentStatus.java
const SHIPMENT_STATUS_OPTIONS = [
  'ALL',
  'CREATED',
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
  'PENDING_RECONCILIATION',
];

const SHIPMENT_STATUS_LABELS = {
  CREATED: 'Đã tạo vận đơn',
  PICKED_UP: 'Đã lấy hàng',
  IN_TRANSIT: 'Đang trung chuyển',
  OUT_FOR_DELIVERY: 'Đang giao đến khách',
  DELIVERED: 'Giao thành công',
  FAILED: 'Giao thất bại',
  FAILED_DELIVERY: 'Giao không thành công',
  RETURNED: 'Đã hoàn trả',
  CANCELLED: 'Đã hủy vận đơn',
  PENDING_RECONCILIATION: 'Chờ đối soát vận đơn',
};

const SHIPMENT_STATUS_BADGE = {
  DELIVERED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  IN_TRANSIT: 'bg-blue-50 text-blue-700 border-blue-200',
  OUT_FOR_DELIVERY: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PICKED_UP: 'bg-sky-50 text-sky-700 border-sky-200',
  CREATED: 'bg-slate-100 text-slate-700 border-slate-200',
  PENDING_RECONCILIATION: 'bg-amber-50 text-amber-800 border-amber-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  FAILED_DELIVERY: 'bg-rose-50 text-rose-700 border-rose-200',
  RETURNED: 'bg-orange-50 text-orange-700 border-orange-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200',
};

const formatShipmentStatus = (s) => SHIPMENT_STATUS_LABELS[String(s || '').toUpperCase()] || s || '—';

export default function AdminShipmentsPage() {
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('ALL');
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const abortRef = useRef(null);
  const detailAbortRef = useRef(null);

  useEffect(() => {
    const trimmed = queryInput.trim();
    const timer = setTimeout(() => {
      setQuery((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const [reloadTick, setReloadTick] = useState(0);

  const loadShipments = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    adminOperationsApi
      .getAdminShipments(
        { page, size: 20, status, q: query },
        { signal: controller.signal }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(Array.isArray(res?.data) ? res.data : []);
        if (res?.meta) setMeta(res.meta);
        setError('');
      })
      .catch((err) => {
        if (!isCancellation(err) && !controller.signal.aborted) {
          setItems([]);
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách vận đơn.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [page, status, query, reloadTick]);

  const handleReset = () => {
    setQueryInput('');
    setQuery('');
    setStatus('ALL');
    setPage(1);
  };
  const hasFilters = Boolean(queryInput.trim()) || status !== 'ALL';

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
    };
  }, []);

  const closeDetail = () => {
    detailAbortRef.current?.abort();
    setDetail(null);
    setDetailError('');
    setDetailLoading(false);
  };

  const openDetail = async (shipmentId) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    setDetailLoading(true);
    setDetailError('');
    setDetail({ shipment_id: shipmentId });
    try {
      const res = await adminOperationsApi.getAdminShipmentDetail(shipmentId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setDetail(res?.data ?? res);
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted) return;
      setDetailError(getSafeErrorMessage(err, 'Không thể tải chi tiết vận đơn.'));
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">Tra cứu vận đơn toàn sàn</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Theo dõi trạng thái giao vận, mã vận đơn và lịch sử hành trình phục vụ hỗ trợ khách hàng (chỉ đọc).
          </p>
        </div>
        <button
          type="button"
          onClick={loadShipments}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Làm mới
        </button>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(queryInput.trim()); }}
        className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Tìm mã vận đơn, mã đơn hàng, mã gian hàng..."
            aria-label="Tìm kiếm vận đơn"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-[13px]"
          />
        </div>
        <select
          value={status}
          aria-label="Lọc theo trạng thái vận đơn"
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          {SHIPMENT_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s === 'ALL' ? 'Mọi trạng thái' : formatShipmentStatus(s)}</option>
          ))}
        </select>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#0A68FF] text-white text-[13px] font-bold hover:bg-blue-700 cursor-pointer">
          Tìm kiếm
        </button>
        {hasFilters && (
          <button type="button" onClick={handleReset} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-semibold cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Đặt lại
          </button>
        )}
      </form>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-[13px] text-rose-700">
          <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}</span>
          <button type="button" onClick={loadShipments} className="font-bold underline cursor-pointer">Thử lại</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Mã vận đơn</th>
                <th className="py-3 px-4">Đơn hàng</th>
                <th className="py-3 px-4">Hãng vận chuyển</th>
                <th className="py-3 px-4 text-right">Phí checkout</th>
                <th className="py-3 px-4 text-right">Hãng báo giá</th>
                <th className="py-3 px-4 text-right">Chênh lệch</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr><td colSpan={8} className="py-10 text-center text-slate-400">Đang tải vận đơn...</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400 space-y-2">
                    <Truck className="w-7 h-7 mx-auto text-slate-300" aria-hidden="true" />
                    <div>Không có vận đơn phù hợp với bộ lọc hiện tại.</div>
                    {hasFilters && (
                      <button
                        type="button"
                        onClick={handleReset}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Đặt lại bộ lọc
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((s) => {
                  const feeInfo = resolveShipmentFeeInfo(s);
                  return (
                  <tr key={s.shipment_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">{s.tracking_code || s.shipment_id}</td>
                    <td className="py-3 px-4 font-mono text-[12px] text-slate-600">{s.order_code || s.order_id}</td>
                    <td className="py-3 px-4 text-slate-700">
                      {s.carrier ? getCarrierDisplayName(s.carrier) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-700">
                      {feeInfo.checkoutShippingFee !== null ? formatCurrencyVnd(feeInfo.checkoutShippingFee) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-700">
                      {feeInfo.carrierQuotedFee !== null ? formatCurrencyVnd(feeInfo.carrierQuotedFee) : '—'}
                    </td>
                    <td className={`py-3 px-4 text-right tabular-nums font-semibold ${
                      feeInfo.carrierQuoteDelta > 0
                        ? 'text-rose-600'
                        : feeInfo.carrierQuoteDelta < 0
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                    }`}>
                      {feeInfo.hasQuoteDelta
                        ? `${feeInfo.carrierQuoteDelta > 0 ? '+' : ''}${formatCurrencyVnd(feeInfo.carrierQuoteDelta)}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                          SHIPMENT_STATUS_BADGE[String(s.status || '').toUpperCase()] ||
                          'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {formatShipmentStatus(s.status)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button type="button" onClick={() => openDetail(s.shipment_id)} className="text-[12px] font-bold text-[#0A68FF] hover:underline cursor-pointer">
                        Xem
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
          <span>Tổng: <strong>{(meta.total || 0).toLocaleString('vi-VN')}</strong> vận đơn</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Trang trước"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span>Trang {meta.page || page} / {meta.total_pages || 1}</span>
            <button
              type="button"
              aria-label="Trang sau"
              disabled={page >= (meta.total_pages || 1) || loading}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <Modal
        isOpen={Boolean(detail)}
        onClose={closeDetail}
        title={`Chi tiết vận đơn ${detail?.tracking_code || detail?.shipment_id || ''}`}
        size="lg"
      >
        {detailLoading ? (
          <div className="py-8 text-center text-slate-400 text-[13px]">Đang tải hành trình vận đơn...</div>
        ) : detailError ? (
          <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-[13px] text-rose-700 flex items-center justify-between gap-3">
            <span>{detailError}</span>
            <button
              type="button"
              onClick={() => detail?.shipment_id && openDetail(detail.shipment_id)}
              className="font-bold underline cursor-pointer shrink-0"
            >
              Thử lại
            </button>
          </div>
        ) : detail ? (
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200/70">
              <div><span className="text-slate-500">Trạng thái:</span> <strong>{formatShipmentStatus(detail.status)}</strong></div>
              <div><span className="text-slate-500">Hãng vận chuyển:</span> <strong>{detail.carrier ? getCarrierDisplayName(detail.carrier) : '—'}</strong></div>
              <div><span className="text-slate-500">Mã đơn hàng:</span> <strong className="font-mono">{detail.order_code || detail.order_id || '—'}</strong></div>
              <div><span className="text-slate-500">Mã vận đơn:</span> <strong className="font-mono">{detail.tracking_code || '—'}</strong></div>
              {detail.checkout_group_id && (
                <div className="sm:col-span-2"><span className="text-slate-500">Checkout Group:</span> <strong className="font-mono text-[12px]">{detail.checkout_group_id}</strong></div>
              )}
            </div>
            {(() => {
              const feeInfo = resolveShipmentFeeInfo(detail);
              if (!feeInfo.hasAnyFee) return null;
              return (
                <div className="p-3.5 rounded-xl border border-slate-200/80 space-y-1.5">
                  <div className="font-bold text-slate-700">Đối soát phí vận chuyển</div>
                  {feeInfo.checkoutShippingFee !== null && (
                    <div className="flex justify-between text-slate-600">
                      <span>Phí vận chuyển xác nhận (checkout)</span>
                      <span className="font-semibold text-slate-900 tabular-nums">{formatCurrencyVnd(feeInfo.checkoutShippingFee)}</span>
                    </div>
                  )}
                  {feeInfo.carrierQuotedFee !== null && (
                    <div className="flex justify-between text-slate-600">
                      <span>Báo giá hãng vận chuyển (tạo vận đơn)</span>
                      <span className="font-semibold text-slate-900 tabular-nums">{formatCurrencyVnd(feeInfo.carrierQuotedFee)}</span>
                    </div>
                  )}
                  {feeInfo.hasQuoteDelta && (
                    <div className="flex justify-between text-slate-600">
                      <span>Chênh lệch (báo giá hãng − checkout)</span>
                      <span className={`font-bold tabular-nums ${
                        feeInfo.carrierQuoteDelta > 0
                          ? 'text-rose-600'
                          : feeInfo.carrierQuoteDelta < 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                      }`}>
                        {feeInfo.carrierQuoteDelta > 0 ? '+' : ''}
                        {formatCurrencyVnd(feeInfo.carrierQuoteDelta)}
                      </span>
                    </div>
                  )}
                  {feeInfo.carrierActualFee !== null && (
                    <div className="flex justify-between text-slate-600">
                      <span>Phí thực tế hãng thu</span>
                      <span className="font-semibold text-slate-900 tabular-nums">{formatCurrencyVnd(feeInfo.carrierActualFee)}</span>
                    </div>
                  )}
                  {feeInfo.shippingFee !== null && feeInfo.checkoutShippingFee === null && (
                    <div className="flex justify-between text-slate-600">
                      <span>Phí vận chuyển (legacy)</span>
                      <span className="font-semibold text-slate-900 tabular-nums">{formatCurrencyVnd(feeInfo.shippingFee)}</span>
                    </div>
                  )}
                </div>
              );
            })()}
            {Array.isArray(detail.timeline) && detail.timeline.length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-slate-700">Lịch sử hành trình</div>
                {sortShipmentTimelineDesc(detail.timeline).map((ev, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg border border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <span>
                      <strong>{formatShipmentStatus(ev.status)}</strong>
                      {ev.note ? ` — ${ev.note}` : ''}
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {ev.occurred_at ? new Date(ev.occurred_at).toLocaleString('vi-VN') : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
