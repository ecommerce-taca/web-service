import { useState, useEffect, useCallback, useRef } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  Play,
  XCircle,
  CheckCircle2,
  Clock,
  Zap,
  History,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import { AlertBanner, Button, useToast } from '@taca/ui-components';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { adminSearchApi } from '../../../services/admin-search.api';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';
import { isMockMode } from '../../../../../../shared/utils/api-client';

const REINDEX_MODES = [
  {
    id: 'KAFKA_REPLAY',
    title: 'Khôi phục sản phẩm thiếu, sai giá hoặc lệch tồn kho',
    description:
      'Quét lại dữ liệu từ kho sản phẩm gốc để cập nhật đầy đủ sản phẩm mới đăng, giá bán và tồn kho lên thanh tìm kiếm.',
    badge: 'Khuyên dùng khi có lỗi',
    icon: History,
  },
  {
    id: 'INDEX_COPY',
    title: 'Làm mới bộ lọc & tối ưu tìm kiếm nhanh',
    description:
      'Tạo lại bản tìm kiếm nhanh từ dữ liệu hiện có. Phù hợp sau khi chỉnh sửa danh mục, thuộc tính lọc hoặc sắp xếp.',
    badge: 'Chạy nhanh',
    icon: Zap,
  },
];

const QUICK_REASONS = [
  'Khắc phục sản phẩm mới đăng chưa hiển thị trên tìm kiếm',
  'Đồng bộ lại giá và tồn kho bị lệch sau khuyến mãi',
  'Cập nhật bộ lọc và thuộc tính danh mục mới',
  'Xử lý các sự cố đồng bộ tìm kiếm bị lỗi',
];

const REINDEX_STATE_VI = {
  IDLE: { label: 'Sẵn sàng', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  REQUESTED: { label: 'Đang chờ khởi chạy', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
  RUNNING: { label: 'Đang đồng bộ', badge: 'bg-blue-50 text-[#0A68FF] border-blue-200' },
  VALIDATING: { label: 'Đang kiểm tra dữ liệu', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  SWAPPED: { label: 'Đã hoàn tất & chuyển đổi', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CANCELLED: { label: 'Đã hủy', badge: 'bg-slate-100 text-slate-600 border-slate-200' },
  FAILED: { label: 'Gặp lỗi', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const ACTIVE_REINDEX_STATES = new Set(['REQUESTED', 'RUNNING', 'VALIDATING']);

export default function AdminSearchIndexPage() {
  const { toast } = useToast();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [source, setSource] = useState('KAFKA_REPLAY');
  const [mappingVersion, setMappingVersion] = useState('');
  const [reason, setReason] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [activeJob, setActiveJob] = useState(null);

  const [pendingAction, setPendingAction] = useState(null); // 'REINDEX' | 'CANCEL'
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const statusAbortRef = useRef(null);
  const pollAbortRef = useRef(null);

  const loadStatus = useCallback(async () => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const res = await adminSearchApi.getSearchStatus({}, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const data = res?.data ?? res;
      setStatus(data);
      if (data?.mapping_version != null) {
        setMappingVersion((prev) => prev || String(data.mapping_version));
      }
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted) return;
      setError(getSafeErrorMessage(err, 'Không thể tải trạng thái hệ thống tìm kiếm. Vui lòng thử lại.'));
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadStatus();
    }, 0);
    const handleLogout = () => {
      statusAbortRef.current?.abort();
      pollAbortRef.current?.abort();
      setStatus(null);
      setActiveJob(null);
      setError('');
      setPendingAction(null);
      setIsMfaOpen(false);
    };
    const handleLogin = () => {
      loadStatus();
    };
    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('auth:login', handleLogin);
    return () => {
      clearTimeout(timer);
      statusAbortRef.current?.abort();
      pollAbortRef.current?.abort();
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('auth:login', handleLogin);
    };
  }, [loadStatus]);

  useEffect(() => {
    const jobId = activeJob?.job_id;
    if (!jobId || !ACTIVE_REINDEX_STATES.has(activeJob?.state)) return undefined;

    const timer = setInterval(async () => {
      pollAbortRef.current?.abort();
      const controller = new AbortController();
      pollAbortRef.current = controller;
      try {
        const res = await adminSearchApi.getReindexJob(jobId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const nextJob = res?.data ?? res;
        if (nextJob) {
          setActiveJob(nextJob);
          if (!ACTIVE_REINDEX_STATES.has(nextJob.state)) {
            loadStatus();
          }
        }
      } catch {
        // Silent poll retry on transient error; user can manually refresh
      }
    }, 4000);

    return () => {
      clearInterval(timer);
      pollAbortRef.current?.abort();
    };
  }, [activeJob?.job_id, activeJob?.state, loadStatus]);

  const handleRequestReindex = (e) => {
    e.preventDefault();
    if (!reason.trim() || reason.trim().length < 3) {
      toast.error('Vui lòng chọn hoặc nhập ngắn gọn lý do đồng bộ (tối thiểu 3 ký tự).');
      return;
    }
    const mockActive = isMockMode();
    const resolvedVersion = mockActive
      ? Number(mappingVersion || status?.mapping_version || 1)
      : Number(mappingVersion || 1);
    if (!Number.isFinite(resolvedVersion) || resolvedVersion < 1) {
      toast.error('Phiên bản cấu trúc kỹ thuật không hợp lệ.');
      return;
    }
    if (!mockActive && resolvedVersion !== 1) {
      toast.error('Dịch vụ tìm kiếm hiện chỉ hỗ trợ phiên bản cấu trúc (mapping_version) = 1.');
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
        const resolvedVersion = Number(mappingVersion || status?.mapping_version || 1);
        const res = await adminSearchApi.triggerReindex(
          {
            source,
            mapping_version: resolvedVersion,
            reason: reason.trim(),
          },
          stepUpToken
        );
        const job = res?.data ?? res;
        setActiveJob(job);
        setReason('');
        toast.success('Đã bắt đầu đồng bộ lại dữ liệu tìm kiếm.');
        loadStatus();
      } else if (pendingAction === 'CANCEL' && activeJob?.job_id) {
        await adminSearchApi.cancelReindexJob(activeJob.job_id, stepUpToken);
        toast.success('Đã gửi yêu cầu dừng đồng bộ.');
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

  const lag =
    status?.consumer_lag && typeof status.consumer_lag === 'object'
      ? Object.values(status.consumer_lag).reduce(
          (sum, val) => sum + (Number.isFinite(Number(val)) ? Number(val) : 0),
          0
        )
      : Number(status?.consumer_lag || 0);
  const dlq = Number(status?.dlq_count || 0);
  const healthLevel = dlq > 0 ? 'error' : lag > 50 ? 'warning' : 'healthy';
  const currentStateInfo = REINDEX_STATE_VI[status?.reindex_state || 'IDLE'] || REINDEX_STATE_VI.IDLE;

  const jobTotal = Number(activeJob?.total_estimate || 0);
  const jobProcessed = Number(activeJob?.processed_count || 0);
  const jobProgressPercent = jobTotal > 0 ? Math.min(100, Math.round((jobProcessed / jobTotal) * 100)) : 0;

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Khi nào cần dùng trang Đồng bộ tìm kiếm?"
        description="Bình thường hệ thống tự động cập nhật sản phẩm mới và giá bán lên thanh tìm kiếm trong vài giây. Bạn chỉ cần thao tác tại đây khi người mua phản ánh tìm không ra sản phẩm, thấy giá/tồn kho cũ, hoặc khi hệ thống báo có sự cố đồng bộ."
      />

      {error && (
        <AlertBanner
          variant="error"
          title="Không thể kết nối dịch vụ tìm kiếm"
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
                  ? `Có ${dlq.toLocaleString('vi-VN')} sự cố đồng bộ — nên chạy đồng bộ lại bên dưới`
                  : healthLevel === 'warning'
                  ? `Đang có ${lag.toLocaleString('vi-VN')} thay đổi sản phẩm chờ cập nhật`
                  : 'Thanh tìm kiếm đang hoạt động bình thường (không cần thao tác)'}
              </div>
              <p className="text-[12px] opacity-85 m-0 mt-0.5">
                Lần cập nhật gần nhất:{' '}
                <strong>
                  {status.last_event_at ? new Date(status.last_event_at).toLocaleString('vi-VN') : 'Chưa ghi nhận'}
                </strong>
              </p>
            </div>
          </div>

          <Button type="button" variant="outline" size="sm" onClick={loadStatus} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Kiểm tra lại
          </Button>
        </div>
      )}

      {/* 3 Human-friendly Metric Cards */}
      {loading && !status ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200" />
          ))}
        </div>
      ) : status ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
              Thay đổi chờ cập nhật
            </div>
            <div className={`text-[26px] font-black mt-1 ${lag > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {lag.toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {lag === 0 ? 'Dữ liệu đang khớp tức thì' : 'Hệ thống đang tự động cập nhật'}
            </div>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Sự cố đồng bộ
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${currentStateInfo.badge}`}>
                {currentStateInfo.label}
              </span>
            </div>
            <div className={`text-[26px] font-black mt-1 ${dlq > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {dlq.toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              {dlq === 0 ? 'Không có bản ghi lỗi' : 'Khuyên chạy khôi phục dữ liệu bên dưới'}
            </div>
          </div>
        </div>
      ) : null}

      {/* Scenario-driven Reindex Form */}
      <form
        onSubmit={handleRequestReindex}
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 shadow-2xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-[16px] font-extrabold text-slate-900 m-0">
              Khắc phục lệch dữ liệu tìm kiếm
            </h2>
            <p className="text-[12px] text-slate-500 m-0 mt-0.5">
              Quá trình chạy ngầm không làm gián đoạn khách mua hàng. Chọn đúng tình huống bạn gặp phải:
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold self-start sm:self-auto shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Bảo vệ bằng 2FA
          </span>
        </div>

        {/* Mode Selection Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {REINDEX_MODES.map((mode) => {
            const Icon = mode.icon;
            const selected = source === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={selected}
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

        {/* Reason Input */}
        <div className="space-y-2 text-[13px]">
          <label htmlFor="reindex-reason" className="block text-[12px] font-bold text-slate-700">
            Lý do chạy đồng bộ (lưu vào nhật ký quản trị) <span className="text-rose-600">*</span>
          </label>
          <input
            id="reindex-reason"
            type="text"
            required
            minLength={3}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Chọn nhanh lý do bên dưới hoặc mô tả ngắn tình huống..."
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

        {/* Collapsible Technical Options */}
        <div className="border-t border-slate-100 pt-3">
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cấu hình kỹ thuật nâng cao (mặc định tự động)</span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {showAdvanced && (
            <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-[12px]">
              <div>
                <label htmlFor="mapping-version" className="block font-bold text-slate-700 mb-1">
                  Phiên bản cấu trúc (Mapping)
                </label>
                <input
                  id="mapping-version"
                  type="number"
                  min={1}
                  max={isMockMode() ? undefined : 1}
                  required
                  value={mappingVersion}
                  onChange={(e) => setMappingVersion(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:border-[#0A68FF]"
                />
                <p className="text-[11px] text-slate-500 mt-1 mb-0">
                  {isMockMode()
                    ? 'Giữ nguyên nếu không nâng cấp schema.'
                    : 'Dịch vụ tìm kiếm hiện hỗ trợ cố định phiên bản cấu trúc 1.'}
                </p>
              </div>
              <div>
                <div className="font-bold text-slate-700 mb-1">Chỉ mục đang phục vụ</div>
                <div className="px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-slate-700 truncate">
                  {status?.active_index || '—'}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-700 mb-1">Tên bí danh đọc (Alias)</div>
                <div className="px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-slate-700 truncate">
                  {status?.alias || '—'}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-1">
          <Button type="submit" variant="primary" disabled={submitting}>
            <Play className="w-4 h-4 mr-1.5" aria-hidden="true" />
            {submitting ? 'Đang khởi chạy...' : 'Đồng bộ lại dữ liệu tìm kiếm'}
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
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    (REINDEX_STATE_VI[activeJob.state] || REINDEX_STATE_VI.IDLE).badge
                  }`}
                >
                  {(REINDEX_STATE_VI[activeJob.state] || { label: activeJob.state }).label}
                </span>
                <span className="text-[12px] text-slate-500">
                  Mã tác vụ: <strong className="font-mono text-slate-700">{activeJob.job_id}</strong>
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleRefreshJob}>
                <RefreshCw className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                Cập nhật tiến độ
              </Button>
              {ACTIVE_REINDEX_STATES.has(activeJob.state) && (
                <Button type="button" variant="danger" size="sm" onClick={handleRequestCancel}>
                  <XCircle className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                  Dừng đồng bộ
                </Button>
              )}
            </div>
          </div>

          {activeJob.error_code && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[12px] text-rose-700 font-medium">
              {lookupBusinessError(activeJob.error_code)?.message ||
                'Tiến trình đồng bộ gặp lỗi kỹ thuật. Vui lòng kiểm tra và thử chạy lại.'}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex justify-between text-[12px] font-semibold text-slate-600">
              <span>Tiến độ xử lý sản phẩm</span>
              <span>
                {jobTotal > 0
                  ? `${jobProcessed.toLocaleString('vi-VN')} / ${jobTotal.toLocaleString('vi-VN')} (${jobProgressPercent}%)`
                  : ACTIVE_REINDEX_STATES.has(activeJob.state)
                  ? 'Đang chuẩn bị và quét dữ liệu...'
                  : `${jobProcessed.toLocaleString('vi-VN')} sản phẩm`}
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              {activeJob.state === 'FAILED' ? (
                <div className="h-full w-full bg-rose-500" />
              ) : activeJob.state === 'CANCELLED' ? (
                <div className="h-full w-full bg-slate-400" />
              ) : jobTotal > 0 ? (
                <div
                  className={`h-full transition-all duration-300 ${
                    activeJob.state === 'SWAPPED' ? 'bg-emerald-500' : 'bg-[#0A68FF]'
                  }`}
                  style={{ width: `${jobProgressPercent}%` }}
                />
              ) : ACTIVE_REINDEX_STATES.has(activeJob.state) ? (
                <div className="h-full w-1/3 bg-[#0A68FF] rounded-full animate-pulse" />
              ) : (
                <div className="h-full w-full bg-emerald-500" />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[12px] text-slate-600">
            <div>
              Đã đồng bộ: <strong className="text-emerald-700">{jobProcessed.toLocaleString('vi-VN')}</strong>
            </div>
            <div>
              Bản ghi lỗi:{' '}
              <strong className={activeJob.failed_count > 0 ? 'text-rose-600' : 'text-slate-900'}>
                {Number(activeJob.failed_count || 0).toLocaleString('vi-VN')}
              </strong>
            </div>
            {showAdvanced && activeJob.target_index && (
              <div>
                Chỉ mục đích: <strong className="font-mono text-slate-700">{activeJob.target_index}</strong>
              </div>
            )}
          </div>
        </div>
      )}

      <StepUpMfaModal
        isOpen={isMfaOpen}
        skipAlreadyVerified
        onClose={() => {
          setIsMfaOpen(false);
          setPendingAction(null);
        }}
        onSuccess={handleMfaSuccess}
        title={pendingAction === 'CANCEL' ? 'Xác thực 2FA Dừng đồng bộ' : 'Xác thực 2FA Đồng bộ tìm kiếm'}
        description="Thao tác đồng bộ lại dữ liệu tìm kiếm toàn sàn yêu cầu xác thực 2FA."
      />
    </div>
  );
}
