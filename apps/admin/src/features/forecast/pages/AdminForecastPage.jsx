import { useEffect, useState } from 'react';
import { Button, Modal } from '@taca/ui-components';
import { adminForecastApi } from '../../../services/admin-forecast.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

export default function AdminForecastPage() {
  const [models, setModels] = useState([]);
  const [accuracy, setAccuracy] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    Promise.all([adminForecastApi.models(c.signal), adminForecastApi.accuracy(c.signal)])
      .then(([rows, metrics]) => { if (!c.signal.aborted) { setModels(rows || []); setAccuracy(metrics); } })
      .catch((e) => {
        if (!c.signal.aborted && !isCancellation(e)) {
          setError(getSafeErrorMessage(e, 'Không thể tải dữ liệu mô hình dự báo.'));
        }
      })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [revision]);
  const versions = Object.values(models.reduce((acc, m) => {
    if (!acc[m.version]) acc[m.version] = { ...m };
    return acc;
  }, {}));
  async function rollback() {
    setBusy(true); setError('');
    try {
      await adminForecastApi.rollback(target.model_id);
      setTarget(null); setLoading(true); setRevision((n) => n+1);
    }
    catch (e) {
      if (!isCancellation(e)) {
        setError(getSafeErrorMessage(e, 'Không thể khôi phục mô hình dự báo. Vui lòng thử lại.'));
      }
    }
    finally { setBusy(false); }
  }
  return <main className="space-y-4 p-5">
    <h1 className="text-2xl font-bold">Giám sát mô hình dự báo</h1>
    <p className="text-sm text-slate-600">Theo dõi WAPE, độ bao phủ P90 và phiên bản đang hoạt động.</p>
    <p className="rounded-lg border bg-white p-3 text-sm">Toàn sàn 30 ngày · WAPE {accuracy?.wape == null
      ? '—' : (accuracy.wape*100).toFixed(2)+'%'} · P90 {accuracy?.p90_coverage_rate == null
      ? '—' : (accuracy.p90_coverage_rate*100).toFixed(2)+'%'}</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {loading && <p role="status">Đang tải mô hình...</p>}
    {!loading && versions.length === 0 && <p>Chưa có mô hình.</p>}
    <div className="overflow-x-auto rounded-xl border bg-white p-4"><table className="w-full text-left text-sm">
      <thead><tr className="border-b text-slate-500">{['Phiên bản','Trạng thái','WAPE','P90','Huấn luyện','Thao tác'].map((s) => <th className="p-2" key={s}>{s}</th>)}</tr></thead>
      <tbody>{versions.map((m) => <tr key={m.version} className="border-b">
        <td className="p-2">{m.version}</td><td className="p-2">{m.status}</td>
        <td className="p-2">{(Number(m.wape_val)*100).toFixed(2)}%</td>
        <td className="p-2">{m.coverage_p90_val == null ? '—' : (Number(m.coverage_p90_val)*100).toFixed(2)+'%'}</td>
        <td className="p-2">{m.trained_at ? new Date(m.trained_at).toLocaleString('vi-VN') : '—'}</td>
        <td className="p-2"><Button size="sm" variant="secondary" disabled={m.status === 'ACTIVE'}
          onClick={() => setTarget(m)}>Khôi phục</Button></td>
      </tr>)}</tbody>
    </table></div>
    <Modal isOpen={Boolean(target)} onClose={() => !busy && setTarget(null)} title="Khôi phục mô hình">
      <div className="space-y-4"><p>Chuyển mô hình đang hoạt động sang phiên bản {target?.version}?</p>
        <Button loading={busy} onClick={rollback}>Xác nhận khôi phục</Button></div>
    </Modal>
  </main>;
}

