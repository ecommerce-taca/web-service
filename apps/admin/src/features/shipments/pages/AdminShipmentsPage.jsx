import { useState, useEffect, useCallback, useRef } from 'react';
import { Search, RefreshCw, AlertCircle, Truck, ChevronLeft, ChevronRight, X, RotateCcw } from 'lucide-react';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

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
  const abortRef = useRef(null);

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

  const openDetail = async (shipmentId) => {
    setDetailLoading(true);
    setDetail({ shipment_id: shipmentId });
    try {
      const res = await adminOperationsApi.getAdminShipmentDetail(shipmentId);
      setDetail(res?.data ?? res);
    } catch (err) {
      setError(getSafeErrorMessage(err, 'Không thể tải chi tiết vận đơn.'));
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">Quản lý Vận đơn</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Chế độ chỉ đọc từ <code className="font-mono">GET /api/v1/admin/shipments</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={loadShipments}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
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
            placeholder="Tìm mã vận đơn, mã đơn hàng, shop ID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-[13px]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          {SHIPMENT_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s === 'ALL' ? 'Mọi trạng thái' : s}</option>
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
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">Đang tải vận đơn...</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    <Truck className="w-7 h-7 mx-auto mb-2 text-slate-300" aria-hidden="true" />
                    Không có vận đơn phù hợp.
                  </td>
                </tr>
              ) : (
                items.map((s) => (
                  <tr key={s.shipment_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">{s.tracking_code || s.shipment_id}</td>
                    <td className="py-3 px-4 font-mono text-[12px] text-slate-600">{s.order_code || s.order_id}</td>
                    <td className="py-3 px-4 text-slate-700">{s.carrier || '—'}</td>
                    <td className="py-3 px-4"><span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{s.status}</span></td>
                    <td className="py-3 px-4 text-right">
                      <button type="button" onClick={() => openDetail(s.shipment_id)} className="text-[12px] font-bold text-[#0A68FF] hover:underline cursor-pointer">
                        Xem
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
          <span>Tổng: <strong>{(meta.total || 0).toLocaleString('vi-VN')}</strong> vận đơn</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
            <span>Trang {meta.page || page} / {meta.total_pages || 1}</span>
            <button type="button" disabled={page >= (meta.total_pages || 1) || loading} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronRight className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-black text-slate-900">Vận đơn {detail.tracking_code || detail.shipment_id}</h2>
              <button type="button" onClick={() => setDetail(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" aria-hidden="true" /></button>
            </div>
            {detailLoading ? (
              <div className="py-8 text-center text-slate-400">Đang tải hành trình...</div>
            ) : (
              <div className="space-y-3 text-[13px]">
                <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl">
                  <div><span className="text-slate-500">Trạng thái:</span> <strong>{detail.status}</strong></div>
                  <div><span className="text-slate-500">Hãng VC:</span> <strong>{detail.carrier || '—'}</strong></div>
                  <div><span className="text-slate-500">Mã đơn:</span> <strong className="font-mono">{detail.order_code || detail.order_id}</strong></div>
                  <div><span className="text-slate-500">Mã vận đơn:</span> <strong className="font-mono">{detail.tracking_code || '—'}</strong></div>
                </div>
                {Array.isArray(detail.timeline) && detail.timeline.length > 0 && (
                  <div className="space-y-2">
                    <div className="font-bold text-slate-700">Lịch sử hành trình</div>
                    {detail.timeline.map((ev, idx) => (
                      <div key={idx} className="p-2 rounded-lg border border-slate-100 flex justify-between gap-2">
                        <span><strong>{ev.status}</strong> — {ev.note || ev.source}</span>
                        <span className="text-[11px] text-slate-400">{ev.occurred_at ? new Date(ev.occurred_at).toLocaleString('vi-VN') : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
