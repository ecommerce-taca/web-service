import { useState, useEffect, useCallback, useRef } from 'react';
import { Search, RefreshCw, AlertCircle, Star, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { Modal } from '@taca/ui-components';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const REVIEW_STATUS_OPTIONS = ['ALL', 'PUBLISHED', 'HIDDEN', 'DELETED'];
const REVIEW_STATUS_LABELS = {
  PUBLISHED: 'Đang hiển thị',
  HIDDEN: 'Đã ẩn',
  DELETED: 'Đã xóa',
};
const formatReviewStatus = (s) => REVIEW_STATUS_LABELS[String(s || '').toUpperCase()] || s || '—';

export default function AdminReviewsPage() {
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('ALL');
  const [rating, setRating] = useState('ALL');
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

  const loadReviews = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    adminOperationsApi
      .getAdminReviews(
        { page, size: 20, status, rating, q: query },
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
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách đánh giá.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [page, status, rating, query, reloadTick]);

  const handleReset = () => {
    setQueryInput('');
    setQuery('');
    setStatus('ALL');
    setRating('ALL');
    setPage(1);
  };
  const hasFilters = Boolean(queryInput.trim()) || status !== 'ALL' || rating !== 'ALL';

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

  const openDetail = async (reviewId) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    setDetailLoading(true);
    setDetailError('');
    setDetail({ review_id: reviewId });
    try {
      const res = await adminOperationsApi.getAdminReviewDetail(reviewId, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setDetail(res?.data ?? res);
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted) return;
      setDetailError(getSafeErrorMessage(err, 'Không thể tải chi tiết đánh giá.'));
    } finally {
      if (!controller.signal.aborted) {
        setDetailLoading(false);
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">Quản lý Đánh giá</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Chế độ tra cứu chỉ đọc đánh giá sản phẩm từ người mua trên toàn sàn.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReviews}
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
            placeholder="Tìm nội dung, product ID, shop ID, order ID..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-[13px]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          {REVIEW_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s === 'ALL' ? 'Mọi trạng thái' : formatReviewStatus(s)}</option>
          ))}
        </select>
        <select
          value={rating}
          onChange={(e) => { setRating(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          <option value="ALL">Mọi số sao</option>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={String(n)}>{n} sao</option>)}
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
          <button type="button" onClick={loadReviews} className="font-bold underline cursor-pointer">Thử lại</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Số sao</th>
                <th className="py-3 px-4">Nội dung</th>
                <th className="py-3 px-4">Người mua</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">Đang tải đánh giá...</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    <Star className="w-7 h-7 mx-auto mb-2 text-slate-300" aria-hidden="true" />
                    <p className="m-0">Không có đánh giá phù hợp.</p>
                    {hasFilters && (
                      <button
                        type="button"
                        onClick={handleReset}
                        className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Đặt lại bộ lọc
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((r) => (
                  <tr key={r.review_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-amber-600">
                      <span className="inline-flex items-center gap-1">
                        <span>{r.rating}</span>
                        <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-md truncate">{r.comment || '—'}</td>
                    <td className="py-3 px-4 text-slate-600">{r.buyer_display_name || '—'}</td>
                    <td className="py-3 px-4"><span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{formatReviewStatus(r.status)}</span></td>
                    <td className="py-3 px-4 text-right">
                      <button type="button" onClick={() => openDetail(r.review_id)} className="text-[12px] font-bold text-[#0A68FF] hover:underline cursor-pointer">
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
          <span>Tổng: <strong>{(meta.total || 0).toLocaleString('vi-VN')}</strong> đánh giá</span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Trang trước" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
            <span>Trang {meta.page || page} / {meta.total_pages || 1}</span>
            <button type="button" aria-label="Trang sau" disabled={page >= (meta.total_pages || 1) || loading} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronRight className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>
      </div>

      <Modal
        isOpen={Boolean(detail)}
        onClose={closeDetail}
        title="Chi tiết đánh giá"
        size="md"
      >
        {detailLoading ? (
          <div className="py-8 text-center text-slate-400">Đang tải chi tiết...</div>
        ) : detailError ? (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-[13px] text-rose-700 flex items-center justify-between gap-3">
            <span>{detailError}</span>
            <button
              type="button"
              onClick={() => openDetail(detail.review_id)}
              className="font-bold underline cursor-pointer shrink-0"
            >
              Thử lại
            </button>
          </div>
        ) : detail ? (
          <div className="space-y-3 text-[13px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Số sao:</span>
                <strong className="inline-flex items-center gap-1 text-amber-600">
                  <span>{detail.rating}</span>
                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                </strong>
              </div>
              <div><span className="text-slate-500">Trạng thái:</span> <strong>{formatReviewStatus(detail.status)}</strong></div>
              <div><span className="text-slate-500">Mã sản phẩm:</span> <strong className="font-mono text-[11px] break-all">{detail.product_id}</strong></div>
              <div><span className="text-slate-500">Mã đơn hàng:</span> <strong className="font-mono text-[11px] break-all">{detail.order_id}</strong></div>
            </div>
            <div className="p-3 rounded-xl border border-slate-100 whitespace-pre-wrap">{detail.comment || '(Không có nội dung)'}</div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
