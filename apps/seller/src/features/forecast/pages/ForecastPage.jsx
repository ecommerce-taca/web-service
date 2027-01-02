import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Button, Input, Modal } from '@taca/ui-components';
import MetricCard from '../../../components/common/MetricCard';
import { forecastApi } from '../services/seller-forecast.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const risks = {
  STOCKOUT_CRITICAL: 'Nguy cơ hết hàng', REORDER_SOON: 'Sắp cần nhập',
  HEALTHY: 'Ổn định', OVERSTOCK_SLOW_MOVING: 'Tồn lâu',
};
const labels = {
  lead_time_days: 'Thời gian giao hàng (ngày)', review_period_days: 'Chu kỳ nhập (ngày)',
  moq: 'Số lượng đặt tối thiểu', on_order_qty: 'Hàng đang về', planned_discount_pct: 'Giảm giá dự kiến (%)',
};
const panel = 'rounded-xl border border-slate-200 bg-white p-5';

function ForecastChart({ history, forecast }) {
  const points = useMemo(() => [
    ...history.map((r) => ({ date: r.date, actual: Number(r.actual_qty) })),
    ...forecast.map((r) => ({ date: r.date, p50: Number(r.pred_p50), p90: Number(r.pred_p90) })),
  ], [history, forecast]);
  const max = Math.max(1, ...points.map((r) => r.actual ?? r.p90 ?? 0));
  const x = (i) => 40 + i * 540 / Math.max(points.length - 1, 1);
  const y = (v) => 155 - v * 130 / max;
  const line = (key) => points.flatMap((r, i) => r[key] == null ? [] : [x(i) + ',' + y(r[key])]).join(' ');
  const upper = points.flatMap((r, i) => r.p90 == null ? [] : [[x(i), y(r.p90)]]);
  const lower = points.flatMap((r, i) => r.p50 == null ? [] : [[x(i), y(r.p50)]]).reverse();
  return <div>
    <svg viewBox="0 0 600 190" role="img" aria-label="Lịch sử bán và dự báo P50, P90" className="w-full">
      {[0, 0.5, 1].map((n) => <g key={n}>
        <line x1="40" x2="580" y1={y(max*n)} y2={y(max*n)} stroke="#e2e8f0" />
        <text x="32" y={y(max*n)+4} textAnchor="end" fontSize="10" fill="#64748b">{Math.round(max*n)}</text>
      </g>)}
      <polygon points={[...upper, ...lower].map((p) => p.join(',')).join(' ')} fill="#c7d2fe" opacity=".7" />
      <polyline points={line('actual')} fill="none" stroke="#64748b" strokeWidth="2" />
      <polyline points={line('p50')} fill="none" stroke="#4f46e5" strokeWidth="2.5" />
      <polyline points={line('p90')} fill="none" stroke="#818cf8" strokeDasharray="4 3" strokeWidth="2" />
      {points.length > 0 && <><text x="40" y="179" fontSize="10">{points[0].date}</text>
        <text x="580" y="179" textAnchor="end" fontSize="10">{points[points.length-1].date}</text></>}
    </svg>
    <p className="text-xs text-slate-500">Xám là lịch sử · Tím là P50 · Nét đứt là P90</p>
  </div>;
}
ForecastChart.propTypes = { history: PropTypes.array.isRequired, forecast: PropTypes.array.isRequired };

export default function ForecastPage() {
  const [dashboard, setDashboard] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [meta, setMeta] = useState({ total_pages: 0 });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState('');
  const [horizon, setHorizon] = useState(14);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({});
  const [order, setOrder] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => {
    setLoading(true); setError(''); setDetail(null); setRevision((v) => v + 1);
  }, []);

  function selectSku(sku) {
    if (sku === selected) { reload(); return; }
    setDetail(null); setError(''); setSelected(sku);
  }

  function changeHorizon(days) {
    if (days === horizon) return;
    setDetail(null); setError(''); setHorizon(days);
  }

  function changePage(nextPage) {
    setLoading(true); setError(''); setPage(nextPage);
  }

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([forecastApi.dashboard(controller.signal), forecastApi.alerts(page, controller.signal)])
      .then(([d, a]) => {
        if (!controller.signal.aborted) { setDashboard(d); setAlerts(a.data || []); setMeta(a.meta || {}); }
      })
      .catch((e) => {
        if (!controller.signal.aborted && !isCancellation(e)) {
          setError(getSafeErrorMessage(e, 'Không thể tải dữ liệu dự báo tồn kho.'));
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, revision]);

  useEffect(() => {
    if (!selected) return undefined;
    const controller = new AbortController();
    forecastApi.sku(selected, horizon, controller.signal).then((d) => {
      if (controller.signal.aborted) return;
      setDetail(d);
      const rawDates = d.config?.planned_promo_dates_json;
      const dates = typeof rawDates === 'string' ? JSON.parse(rawDates) : rawDates;
      setForm({ ...d.config, on_order_qty: d.on_order_qty,
        planned_promo_dates: (dates || []).join(', '),
        planned_discount_pct: d.config?.planned_discount_pct ?? 0 });
    }).catch((e) => {
      if (!controller.signal.aborted && !isCancellation(e)) {
        setError(getSafeErrorMessage(e, 'Không thể tải chi tiết dự báo cho SKU này.'));
      }
    });
    return () => controller.abort();
  }, [selected, horizon, revision]);

  async function saveConfig(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const dates = String(form.planned_promo_dates || '').split(',').map((v) => v.trim()).filter(Boolean);
      const body = Object.fromEntries(Object.keys(labels).map((k) => [k, Number(form[k])]));
      await forecastApi.update(selected, { ...body, planned_promo_dates: dates });
      reload();
    } catch (err) {
      if (!isCancellation(err)) {
        setError(getSafeErrorMessage(err, 'Không thể lưu cấu hình dự báo. Vui lòng thử lại.'));
      }
    } finally { setBusy(false); }
  }
  async function confirmOrder(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { await forecastApi.acknowledge(order.alert_id, Number(quantity)); setOrder(null); reload(); }
    catch (err) {
      if (!isCancellation(err)) {
        setError(getSafeErrorMessage(err, 'Không thể xác nhận đã đặt hàng. Vui lòng thử lại.'));
      }
    } finally { setBusy(false); }
  }
  const summary = dashboard?.summary || {};
  return <main className="space-y-5 p-4 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-slate-900">Dự báo tồn kho</h1>
        <p className="text-sm text-slate-600">Theo dõi nhu cầu và kế hoạch nhập hàng của gian hàng.</p></div>
      <Button variant="secondary" onClick={reload} disabled={loading || busy}>Làm mới</Button>
    </header>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
    {loading && <p role="status">Đang tải dữ liệu...</p>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Object.entries(risks).map(([key, label]) => <MetricCard key={key} label={label}
        value={summary[{ STOCKOUT_CRITICAL: 'stockout_critical_count', REORDER_SOON: 'reorder_soon_count',
          HEALTHY: 'healthy_count', OVERSTOCK_SLOW_MOVING: 'overstock_slow_moving_count' }[key]] ?? '—'}
        isWarning={key === 'STOCKOUT_CRITICAL'} />)}
    </section>
    <p className="text-sm text-slate-600">Độ chính xác 30 ngày {dashboard?.accuracy_30d?.accuracy_pct == null
      ? 'chưa có dữ liệu' : dashboard.accuracy_30d.accuracy_pct + '%'}</p>
    <section className={panel}>
      <h2 className="mb-3 text-lg font-bold">Gợi ý nhập hàng</h2>
      {!loading && alerts.length === 0 && <p className="text-slate-500">Chưa có cảnh báo.</p>}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr className="border-b text-slate-500">{['SKU', 'Mức rủi ro', 'Tồn', 'Đề xuất', 'Thao tác'].map((v) => <th className="p-2" key={v}>{v}</th>)}</tr></thead>
        <tbody>{alerts.map((a) => <tr key={a.alert_id} className="border-b">
          <td className="p-2">{a.sku_id}</td><td className="p-2">{risks[a.risk_level] || a.risk_level}</td>
          <td className="p-2">{a.current_available}</td><td className="p-2">{a.suggested_order_qty}</td>
          <td className="space-x-2 p-2"><Button size="sm" variant="secondary" onClick={() => selectSku(a.sku_id)}>Chi tiết</Button>
            {a.status === 'OPEN' && a.suggested_order_qty > 0 && <Button size="sm" onClick={() => {
              setOrder(a); setQuantity(a.suggested_order_qty);
            }}>Xác nhận đã đặt</Button>}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="mt-3 flex items-center gap-3"><Button size="sm" variant="secondary" disabled={page <= 1}
        onClick={() => changePage(page-1)}>Trước</Button><span>Trang {page} / {meta.total_pages || 1}</span>
        <Button size="sm" variant="secondary" disabled={page >= meta.total_pages} onClick={() => changePage(page+1)}>Sau</Button></div>
    </section>
    <section className={panel}>
      <form onSubmit={(e) => { e.preventDefault(); selectSku(String(new FormData(e.currentTarget).get('sku')).trim()); }}
        className="flex flex-wrap items-end gap-3">
        <Input label="Mã SKU" name="sku" required /><Button type="submit">Xem dự báo</Button>
      </form>
      {selected && !detail && <p role="status" className="mt-3">Đang tải chi tiết hoặc chưa có dự báo.</p>}
      {detail && <div className="mt-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Dự báo {selected}</h2>
          <div className="flex gap-2">{[7,14,30].map((n) => <Button key={n} size="sm"
            variant={horizon === n ? 'primary' : 'secondary'} onClick={() => changeHorizon(n)}>{n} ngày</Button>)}</div></div>
        <ForecastChart history={detail.history_30d || []} forecast={detail.forecast || []} />
        <p className="text-sm text-slate-700">{detail.reason_text || 'Chưa có đề xuất nhập hàng.'}</p>
        {detail.metrics && <p className="text-sm">Tồn an toàn {detail.metrics.safety_stock} · ROP {detail.metrics.reorder_point}
          {' · '}Số ngày đủ hàng {detail.metrics.days_of_supply}</p>}
        <form onSubmit={saveConfig} className="grid gap-3 sm:grid-cols-2">
          {Object.entries(labels).map(([key, label]) => <Input key={key} label={label} type="number"
            min={['lead_time_days','review_period_days','moq'].includes(key) ? 1 : 0}
            max={key === 'planned_discount_pct' ? 100 : key.includes('days') ? 90 : undefined}
            step={key === 'planned_discount_pct' ? 'any' : 1} required value={form[key] ?? ''}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })} />)}
          <Input label="Ngày khuyến mãi" helperText="Nhập YYYY-MM-DD, ngăn cách bằng dấu phẩy"
            value={form.planned_promo_dates || ''} onChange={(e) => setForm({ ...form, planned_promo_dates: e.target.value })} />
          <Button type="submit" loading={busy}>Lưu cấu hình</Button>
        </form>
      </div>}
    </section>
    <Modal isOpen={Boolean(order)} onClose={() => !busy && setOrder(null)} title="Xác nhận đã đặt hàng">
      <form onSubmit={confirmOrder} className="space-y-4">
        <p>SKU {order?.sku_id}</p>
        <Input label="Số lượng đã đặt" type="number" min="1" step="1" required value={quantity}
          onChange={(e) => setQuantity(e.target.value)} />
        <Button type="submit" loading={busy}>Xác nhận</Button>
      </form>
    </Modal>
  </main>;
}

