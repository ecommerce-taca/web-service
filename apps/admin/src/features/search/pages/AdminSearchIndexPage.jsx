import { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  Database,
  AlertTriangle,
  Play,
  XCircle,
  CheckCircle2,
  Clock,
  Layers,
  Zap,
  History,
  ShieldCheck,
} from 'lucide-react';
import { AlertBanner, Button, useToast } from '@taca/ui-components';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { adminSearchApi } from '../../../services/admin-search.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const REINDEX_MODES = [
  {
    id: 'INDEX_COPY',
    title: 'Đồng bộ nhanh (Sao chép từ chỉ mục hiện tại)',
    description:
      'Tạo bản chỉ mục mới trực tiếp từ dữ liệu tìm kiếm hiện có. Thời gian chạy nhanh, phù hợp khi cần cập nhật cấu trúc bộ lọc hoặc sắp xếp.',
    badge: 'Khuyên dùng',
    icon: Zap,
  },
  {
    id: 'KAFKA_REPLAY',
    title: 'Đồng bộ toàn bộ (Phát lại từ lịch sử sự kiện)',
    description:
      'Đọc lại toàn bộ sự kiện thay đổi sản phẩm từ hệ thống gốc. Dùng khi phát hiện sản phẩm bị thiếu, sai giá hoặc lệch tồn kho trên trang tìm kiếm.',
    badge: 'Khôi phục sâu',
    icon: History,
  },
];

const QUICK_REASONS = [
  'Khắc phục sản phẩm mới đăng chưa hiển thị trên tìm kiếm',
  'Đồng bộ lại giá và tồn kho bị lệch sau chiến dịch khuyến mãi',
  'Cập nhật cấu trúc bộ lọc và thuộc tính ngành hàng mới',
  'Xử lý tồn đọng sự kiện lỗi trên hệ thống tìm kiếm',
];

const REINDEX_STATE_VI = {
  IDLE: { label: 'Sẵn sàng', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  RUNNING: { label: 'Đang đồng bộ', badge: 'bg-blue-50 text-[#0A68FF] border-blue-200' },
  COMPLETED: { label: 'Hoàn tất', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CANCELLED: { label: 'Đã hủy', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
  FAILED: { label: 'Gặp lỗi', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export default function AdminSearchIndexPage() {
  const { toast } = useToast();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [source, setSource] = useState('INDEX_COPY');
  const [mappingVersion, setMappingVersion] = useState('');
  const [reason, setReason] = useState('');
  const [activeJob, setActiveJob] = useState(null);

  const [pendingAction, setPendingAction] = useState(null); // 'REINDEX' | 'CANCEL'
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminSearchApi.getSearchStatus();
      const data = res?.data ?? res;
      setStatus(data);
      if (data?.mapping_version != null) {
        setMappingVersion((prev) => prev || String(data.mapping_version));
      }
    } catch (err) {
      if (isCancellation(err)) return;
      setError(getSafeErrorMessage(err, 'Không thể tải trạng thái hệ thống tìm kiếm. Vui lòng thử lại.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadStatus();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadStatus]);

  const handleRequestReindex = (e) => {
    e.preventDefault();
    if (!reason.trim() || reason.trim().length < 3) {
      toast.error('Vui lòng nhập hoặc chọn lý do đồng bộ lại (tối thiểu 3 ký tự).');
      return;
    }
    if (!mappingVersion || Number.isNaN(Number(mappingVersion))) {
      toast.error('Vui lòng kiểm tra phiên bản cấu trúc chỉ mục hợp lệ.');
      return;
    }
    setPendingAction('REINDEX');
    setIsMfaOpen(true);
  };

  const handleRequestCancel = () => {
    if (!activeJob?.job_id) return;
    setPendingAction('CANCEL');
    setIsMfaOpen(true);
  };

  const handleMfaSuccess = async (stepUpToken) => {
    setSubmitting(true);
    try {
      if (pendingAction === 'REINDEX') {
        const res = await adminSearchApi.triggerReindex(
          {
            source,
            mapping_version: Number(mappingVersion),
            reason: reason.trim(),
          },
          stepUpToken
        );
        const job = res?.data ?? res;
        setActiveJob(job);
        setReason('');
        toast.success('Đã khởi chạy tác vụ đồng bộ lại chỉ mục tìm kiếm.');
        loadStatus();
      } else if (pendingAction === 'CANCEL' && activeJob?.job_id) {
        await adminSearchApi.cancelReindexJob(activeJob.job_id, stepUpToken);
        toast.success('Đã gửi yêu cầu dừng tác vụ đồng bộ.');
        const refreshed = await adminSearchApi.getReindexJob(activeJob.job_id);
        setActiveJob(refreshed?.data ?? refreshed);
        loadStatus();
      }
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể thực hiện thao tác đồng bộ tìm kiếm.'));
      }
    } finally {
      setSubmitting(false);
      setPendingAction(null);
      setIsMfaOpen(false);
    }
  };

  const handleRefreshJob = async () => {
    if (!activeJob?.job_id) return;
    try {
      const res = await adminSearchApi.getReindexJob(activeJob.job_id);
      setActiveJob(res?.data ?? res);
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể kiểm tra tiến độ đồng bộ.'));
      }
    }
  };

  const lag = Number(status?.consumer_lag || 0);
  const dlq = Number(status?.dlq_count || 0);
  const healthLevel = dlq > 0 ? 'error' : lag > 50 ? 'warning' : 'healthy';
  const currentStateInfo = REINDEX_STATE_VI[status?.reindex_state || 'IDLE'] || REINDEX_STATE_VI.IDLE;

  const jobTotal = Number(activeJob?.total_estimate || 0);
  const jobProcessed = Number(activeJob?.processed_count || 0);
  const jobProgressPercent = jobTotal > 0 ? Math.min(100, Math.round((jobProcessed / jobTotal) * 100)) : 0;

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Chỉ mục tìm kiếm dùng để làm gì?"
        description="Hệ thống tìm kiếm lưu bản sao tối ưu của toàn bộ sản phẩm để người mua tìm kiếm nhanh trong tích tắc. Trang này giúp bạn theo dõi xem dữ liệu tìm kiếm có đang khớp với kho sản phẩm hay không và chạy đồng bộ lại khi cần."
        items={[
          {
            label: 'Theo dõi độ trễ & lỗi đồng bộ',
            detail: 'Kiểm tra số sản phẩm đang hiển thị trên thanh tìm kiếm, lượng cập nhật đang chờ xử lý và sự kiện bị lỗi.',
            tone: 'positive',
          },
          {
            label: 'Khi nào cần đồng bộ lại?',
            detail: 'Chạy đồng bộ khi sản phẩm mới/sửa giá không hiện trên tìm kiếm, hoặc sau khi thay đổi cấu trúc bộ lọc ngành hàng.',
            tone: 'warning',
          },
          {
            label: 'An toàn, không gián đoạn sàn',
            detail: 'Hệ thống tạo chỉ mục mới song song rồi tự động chuyển đổi, yêu cầu xác thực 2FA để tránh thao tác nhầm.',
          },
        ]}
      />

      {error && (
        <AlertBanner
          variant="error"
          title="Không thể kết nối máy chủ tìm kiếm"
          message={error}
          action={
            <Button type="button" variant="outline" size="sm" onClick={loadStatus}>
              Thử lại
            </Button>
          }
        />
      )}

      {/* Health Status Banner */}
      {status && (
        <div
          className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            healthLevel === 'error'
              ? 'bg-rose-50/80 border-rose-200 text-rose-900'
              : healthLevel === 'warning'
              ? 'bg-amber-50/80 border-amber-200 text-amber-900'
              : 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3">
            {healthLevel === 'error' ? (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            ) : healthLevel === 'warning' ? (
              <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            )}
            <div>
              <div className="text-[14px] font-extrabold">
                {healthLevel === 'error'
                  ? `Phát hiện ${dlq.toLocaleString('vi-VN')} sự kiện đồng bộ lỗi cần kiểm tra`
                  : healthLevel === 'warning'
                  ? `Đang có ${lag.toLocaleString('vi-VN')} thay đổi sản phẩm chờ đồng bộ`
                  : 'Hệ thống tìm kiếm đang hoạt động ổn định'}
              </div>
              <p className="text-[12px] opacity-85 m-0 mt-0.5">
                Cập nhật dữ liệu gần nhất:{' '}
                <strong>
                  {status.last_event_at ? new Date(status.last_event_at).toLocaleString('vi-VN') : 'Chưa ghi nhận'}
                </strong>
              </p>
            </div>
          </div>

          <Button type="button" variant="outline" size="sm" onClick={loadStatus} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Làm mới trạng thái
          </Button>
        </div>
      )}

      {/* Human-friendly Metric Cards */}
      {loading && !status ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200" />
          ))}
        </div>
      ) : status ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Sản phẩm trên tìm kiếm
            </div>
            <div className="text-[26px] font-black text-[#0A68FF] mt-1">
              {Number(status.document_count || 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Tổng số sản phẩm người mua có thể tìm thấy
            </div>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Thay đổi đang chờ đồng bộ
            </div>
            <div className={`text-[26px] font-black mt-1 ${lag > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {lag.toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {lag === 0 ? 'Dữ liệu đã đồng bộ tức thì' : 'Đang tự động xử lý từ hàng đợi'}
            </div>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Sự kiện đồng bộ bị lỗi
            </div>
            <div className={`text-[26px] font-black mt-1 ${dlq > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {dlq.toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {dlq === 0 ? 'Không có bản ghi lỗi' : 'Nên chạy đồng bộ toàn bộ để khôi phục'}
            </div>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Trạng thái chỉ mục
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${currentStateInfo.badge}`}>
                {currentStateInfo.label}
              </span>
            </div>
            <div className="text-[14px] font-bold text-slate-900 mt-2 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
              <span>Phiên bản cấu trúc v{status.mapping_version ?? '—'}</span>
            </div>
            <div className="text-[11px] text-slate-400 font-mono truncate mt-1" title={status.active_index}>
              {status.active_index || '—'}
            </div>
          </div>
        </div>
      ) : null}

      {/* Reindex Control Panel */}
      <form
        onSubmit={handleRequestReindex}
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-2xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#0A68FF] flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[16px] font-extrabold text-slate-900 m-0">
                Chạy đồng bộ lại dữ liệu tìm kiếm
              </h2>
              <p className="text-[12px] text-slate-500 m-0 mt-0.5">
                Chọn chế độ phù hợp và ghi rõ lý do để lưu vào nhật ký vận hành.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold self-start sm:self-auto">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Yêu cầu xác thực 2FA
          </span>
        </div>

        {/* Mode Selection Cards */}
        <div className="space-y-2">
          <div className="text-[12px] font-bold text-slate-700">1. Chọn phương thức đồng bộ</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {REINDEX_MODES.map((mode) => {
              const Icon = mode.icon;
              const selected = source === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setSource(mode.id)}
                  className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                    selected
                      ? 'border-[#0A68FF] bg-blue-50/50 ring-2 ring-[#0A68FF]/15'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      selected ? 'bg-[#0A68FF] text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-bold text-slate-900">{mode.title}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          selected ? 'bg-[#0A68FF] text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {mode.badge}
                      </span>
                    </div>
                    <p className="text-[12px] text-slate-500 mt-1 mb-0 leading-relaxed">
                      {mode.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Reason & Mapping Version */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 text-[13px]">
          <div className="lg:col-span-3 space-y-2">
            <label htmlFor="reindex-reason" className="block text-[12px] font-bold text-slate-700">
              2. Lý do chạy đồng bộ *
            </label>
            <input
              id="reindex-reason"
              type="text"
              required
              minLength={3}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Mô tả ngắn lý do cần đồng bộ lại dữ liệu tìm kiếm..."
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-[#0A68FF]"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {QUICK_REASONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setReason(chip)}
                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-[#0A68FF] text-slate-600 text-[11px] font-medium transition-colors cursor-pointer"
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="mapping-version" className="block text-[12px] font-bold text-slate-700 mb-2">
              Phiên bản cấu trúc
            </label>
            <input
              id="mapping-version"
              type="number"
              min={1}
              required
              value={mappingVersion}
              onChange={(e) => setMappingVersion(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-900 font-semibold focus:outline-none focus:border-[#0A68FF]"
            />
            <p className="text-[11px] text-slate-400 mt-1 mb-0">
              Tự động điền theo cấu hình hiện hành.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <Button type="submit" variant="primary" disabled={submitting}>
            <Play className="w-4 h-4 mr-1.5" aria-hidden="true" />
            {submitting ? 'Đang khởi chạy...' : 'Bắt đầu đồng bộ lại'}
          </Button>
        </div>
      </form>

      {/* Active Job Progress */}
      {activeJob && (
        <div className="bg-white rounded-2xl border border-blue-200 p-5 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Tiến trình đồng bộ gần nhất
              </span>
              <div className="flex items-center gap-2 mt-1">
                <span className="font-mono font-bold text-slate-900 text-[13px]">{activeJob.job_id}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    (REINDEX_STATE_VI[activeJob.state] || REINDEX_STATE_VI.IDLE).badge
                  }`}
                >
                  {(REINDEX_STATE_VI[activeJob.state] || { label: activeJob.state }).label}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleRefreshJob}>
                <RefreshCw className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                Cập nhật tiến độ
              </Button>
              {activeJob.state === 'RUNNING' && (
                <Button type="button" variant="danger" size="sm" onClick={handleRequestCancel}>
                  <XCircle className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                  Dừng tác vụ
                </Button>
              )}
            </div>
          </div>

          {jobTotal > 0 && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-[12px] font-semibold text-slate-600">
                <span>Tiến độ xử lý sản phẩm</span>
                <span>
                  {jobProcessed.toLocaleString('vi-VN')} / {jobTotal.toLocaleString('vi-VN')} ({jobProgressPercent}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0A68FF] transition-all duration-300"
                  style={{ width: `${jobProgressPercent}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12px] text-slate-600 pt-1">
            <div>
              Chỉ mục đích: <strong className="font-mono text-slate-900">{activeJob.target_index || '—'}</strong>
            </div>
            <div>
              Đã xử lý: <strong className="text-emerald-700">{jobProcessed.toLocaleString('vi-VN')}</strong>
            </div>
            <div>
              Bản ghi lỗi:{' '}
              <strong className={activeJob.failed_count > 0 ? 'text-rose-600' : 'text-slate-900'}>
                {Number(activeJob.failed_count || 0).toLocaleString('vi-VN')}
              </strong>
            </div>
          </div>
        </div>
      )}

      <StepUpMfaModal
        isOpen={isMfaOpen}
        onClose={() => {
          setIsMfaOpen(false);
          setPendingAction(null);
        }}
        onSuccess={handleMfaSuccess}
        title={pendingAction === 'CANCEL' ? 'Xác thực 2FA Dừng đồng bộ' : 'Xác thực 2FA Đồng bộ tìm kiếm'}
        description="Thao tác thay đổi dữ liệu chỉ mục tìm kiếm toàn sàn yêu cầu xác thực 2FA Step-Up."
      />
    </div>
  );
}
