import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Cpu,
  FlaskConical,
  SlidersHorizontal,
  RefreshCw,
  Plus,
  Pencil,
  AlertTriangle,
  Info,
} from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmDialog,
  Modal,
  useToast,
} from '@taca/ui-components';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { adminRecommendationsApi } from '../../../services/admin-recommendations.api';
import { getAdminUser } from '../../../services/admin-auth.api';
import {
  getSafeErrorMessage,
  isCancellation,
} from '../../../../../../shared/utils/error-normalizer';

const TABS = [
  { id: 'models', label: 'Mô hình gợi ý', icon: Cpu },
  { id: 'experiments', label: 'Thử nghiệm A/B', icon: FlaskConical },
  { id: 'policies', label: 'Chính sách hiển thị', icon: SlidersHorizontal },
];

const PLACEMENT_OPTIONS = ['HOME', 'PDP', 'CART'];

const PLACEMENT_LABELS = {
  HOME: 'Trang chủ (HOME)',
  PDP: 'Chi tiết sản phẩm (PDP)',
  CART: 'Giỏ hàng (CART)',
};

const EXPERIMENT_STATUS_OPTIONS = ['RUNNING', 'STOPPED', 'PROMOTED', 'ROLLED_BACK'];

const formatDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('vi-VN');
};

const statusBadgeClass = (status) => {
  const s = String(status || '').toUpperCase();
  if (s === 'ACTIVE' || s === 'RUNNING' || s === 'PROMOTED') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'STAGING' || s === 'DRAFT') {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  return 'bg-slate-100 text-slate-600 border-slate-200';
};

export default function AdminRecommendationsPage() {
  const { toast } = useToast();
  const currentUser = getAdminUser();
  const isSuperAdmin = Boolean(
    Array.isArray(currentUser?.roles) && currentUser.roles.includes('SUPER_ADMIN')
  );

  const [activeTab, setActiveTab] = useState('models');
  const [models, setModels] = useState([]);
  const [experiments, setExperiments] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Experiment modals
  const [createExpOpen, setCreateExpOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    name: '',
    placement: 'HOME',
    control_model_id: '',
    treatment_model_id: '',
    traffic_split_pct: 10,
  });
  const [editingExp, setEditingExp] = useState(null);
  const [editExpForm, setEditExpForm] = useState({ traffic_split_pct: 10, status: 'RUNNING' });
  const [submitting, setSubmitting] = useState(false);

  // Policy modal + confirm
  const [editingPolicy, setEditingPolicy] = useState(null);
  const [policyForm, setPolicyForm] = useState({
    max_per_shop: 2,
    max_per_category: 4,
    bandit_explore_ratio: 0.15,
    min_stock_threshold: 1,
    enable_uplift_voucher: true,
  });
  const [policyError, setPolicyError] = useState('');
  const [confirmPolicySave, setConfirmPolicySave] = useState(false);

  const abortRef = useRef(null);
  const [reloadTick, setReloadTick] = useState(0);

  const loadAll = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((v) => v + 1);
  }, []);

  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let active = true;

    Promise.all([
      adminRecommendationsApi.listModels({ signal: controller.signal }),
      adminRecommendationsApi.listExperiments({ signal: controller.signal }),
      adminRecommendationsApi.listPolicies({ signal: controller.signal }),
    ])
      .then(([mList, eList, pList]) => {
        if (!active || controller.signal.aborted) return;
        setModels(mList);
        setExperiments(eList);
        setPolicies(pList);
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted || isCancellation(err)) return;
        setError(getSafeErrorMessage(err, 'Không thể tải dữ liệu quản trị gợi ý sản phẩm.'));
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadTick]);

  const openCreateExperiment = () => {
    const firstModelId = models[0]?.model_id || '';
    setExpForm({
      name: '',
      placement: 'HOME',
      control_model_id: firstModelId,
      treatment_model_id: firstModelId,
      traffic_split_pct: 10,
    });
    setCreateExpOpen(true);
  };

  const handleCreateExperiment = async (e) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    if (expForm.name.trim().length < 2) {
      toast.error('Tên thử nghiệm cần tối thiểu 2 ký tự.');
      return;
    }
    if (!expForm.control_model_id || !expForm.treatment_model_id) {
      toast.error('Vui lòng chọn đủ mô hình đối chứng và thử nghiệm.');
      return;
    }
    setSubmitting(true);
    try {
      await adminRecommendationsApi.createExperiment(expForm);
      toast.success('Đã tạo thử nghiệm A/B.');
      setCreateExpOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(getSafeErrorMessage(err, 'Không thể tạo thử nghiệm A/B.'));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditExperiment = (exp) => {
    setEditingExp(exp);
    setEditExpForm({
      traffic_split_pct: Number(exp?.traffic_split_pct ?? 10),
      status: String(exp?.status || 'RUNNING').toUpperCase(),
    });
  };

  const handleSaveExperiment = async (e) => {
    e.preventDefault();
    if (!editingExp || !isSuperAdmin) return;
    setSubmitting(true);
    try {
      await adminRecommendationsApi.updateExperiment(editingExp.experiment_id, editExpForm);
      toast.success('Đã cập nhật cấu hình thử nghiệm.');
      setEditingExp(null);
      await loadAll();
    } catch (err) {
      toast.error(getSafeErrorMessage(err, 'Không thể cập nhật thử nghiệm.'));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditPolicy = (policy) => {
    setPolicyError('');
    setEditingPolicy(policy);
    setPolicyForm({
      max_per_shop: Number(policy?.max_per_shop ?? 2),
      max_per_category: Number(policy?.max_per_category ?? 4),
      bandit_explore_ratio: Number(policy?.bandit_explore_ratio ?? 0.15),
      min_stock_threshold: Number(policy?.min_stock_threshold ?? 1),
      enable_uplift_voucher: Boolean(policy?.enable_uplift_voucher ?? true),
    });
  };

  const validatePolicyAndConfirm = (e) => {
    e.preventDefault();
    const maxShop = Number(policyForm.max_per_shop);
    const maxCat = Number(policyForm.max_per_category);
    const explore = Number(policyForm.bandit_explore_ratio);
    const minStock = Number(policyForm.min_stock_threshold);

    if (!Number.isInteger(maxShop) || maxShop < 1 || maxShop > 20) {
      setPolicyError('Số sản phẩm tối đa mỗi shop phải là số nguyên từ 1 đến 20.');
      return;
    }
    if (!Number.isInteger(maxCat) || maxCat < 1 || maxCat > 50) {
      setPolicyError('Số sản phẩm tối đa mỗi danh mục phải là số nguyên từ 1 đến 50.');
      return;
    }
    if (!Number.isFinite(explore) || explore < 0 || explore > 0.5) {
      setPolicyError('Tỷ lệ khám phá bandit phải từ 0 đến 0.5.');
      return;
    }
    if (!Number.isInteger(minStock) || minStock < 0 || minStock > 1000) {
      setPolicyError('Ngưỡng tồn kho tối thiểu phải là số nguyên từ 0 đến 1000.');
      return;
    }

    setPolicyError('');
    setConfirmPolicySave(true);
  };

  const handleConfirmUpdatePolicy = async () => {
    if (!editingPolicy || !isSuperAdmin) return;
    setSubmitting(true);
    try {
      await adminRecommendationsApi.updatePolicy(editingPolicy.placement, policyForm);
      toast.success(`Đã cập nhật chính sách cho ${editingPolicy.placement}.`);
      setConfirmPolicySave(false);
      setEditingPolicy(null);
      await loadAll();
    } catch (err) {
      toast.error(getSafeErrorMessage(err, 'Không thể cập nhật chính sách hiển thị.'));
      setConfirmPolicySave(false);
    } finally {
      setSubmitting(false);
    }
  };

  const formatModelRef = (modelId) => {
    if (!modelId) return '—';
    const found = models.find((m) => m.model_id === modelId);
    return found ? `${found.model_name} (${found.version})` : String(modelId);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight m-0">
            Quản trị gợi ý sản phẩm
          </h1>
          <p className="text-[13px] text-slate-500 mt-1 m-0">
            Theo dõi danh sách mô hình, cấu hình thử nghiệm và chính sách đa dạng hóa kết quả gợi ý.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Làm mới</span>
        </Button>
      </div>

      <AdminPageGuide
        title="Lưu ý về năng lực Backend hiện tại"
        description="Trang này chỉ hiển thị và chỉnh sửa các dữ liệu đã được dịch vụ gợi ý hỗ trợ thực tế."
        items={[
          {
            label: 'Mô hình gợi ý',
            detail: 'Chỉ hỗ trợ tra cứu; promote/rollback tạm khóa do Backend chưa hoàn thiện hot-swap mô hình.',
            tone: 'default',
          },
          {
            label: 'Thử nghiệm A/B',
            detail: 'Hiện chỉ lưu cấu hình và gán nhãn phân nhánh ở máy chủ; chưa phục vụ hai mô hình riêng biệt hoặc tổng hợp chỉ số.',
            tone: 'warning',
          },
          {
            label: 'Phân quyền chỉnh sửa',
            detail: 'Chỉ tài khoản Siêu quản trị (SUPER_ADMIN) mới có quyền chỉnh sửa cấu hình thử nghiệm và chính sách hiển thị.',
            tone: 'positive',
          },
        ]}
      />

      {error && (
        <AlertBanner
          variant="error"
          title="Không thể tải dữ liệu gợi ý"
          message={error}
          action={
            <Button type="button" variant="outline" size="sm" onClick={loadAll}>
              Thử lại
            </Button>
          }
        />
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[13px] font-bold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0A68FF] text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Đang tải dữ liệu từ dịch vụ gợi ý...
        </div>
      ) : activeTab === 'models' ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-[12px] text-blue-900">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" aria-hidden="true" />
            <span>
              Chức năng chuyển đổi phiên bản (Promote / Rollback) đang tạm khóa cho đến khi Backend hỗ trợ nạp nóng (hot-swap) mô hình từ kho lưu trữ.
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-bold">Tên mô hình</th>
                  <th className="px-4 py-3 font-bold">Phiên bản</th>
                  <th className="px-4 py-3 font-bold">Vị trí</th>
                  <th className="px-4 py-3 font-bold">Framework</th>
                  <th className="px-4 py-3 font-bold">Trạng thái</th>
                  <th className="px-4 py-3 font-bold">Metadata BE</th>
                  <th className="px-4 py-3 font-bold">Ngày tạo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {models.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      Chưa có mô hình nào được đăng ký.
                    </td>
                  </tr>
                ) : (
                  models.map((m) => (
                    <tr key={m.model_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">{m.model_name}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-slate-700">{m.version}</td>
                      <td className="px-4 py-3 text-slate-700">{m.placement}</td>
                      <td className="px-4 py-3 text-slate-600">{m.framework || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusBadgeClass(m.status)}`}>
                          {m.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-[260px] truncate" title={JSON.stringify(m.metrics_json || {})}>
                        {m.metrics_json && Object.keys(m.metrics_json).length > 0
                          ? JSON.stringify(m.metrics_json)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(m.created_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeTab === 'experiments' ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-[12px] text-amber-900">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
              <span>
                Backend hiện chỉ gán nhãn phân nhánh (A/B) và chưa phục vụ đồng thời hai mô hình riêng biệt hoặc ghi nhận số liệu CTR/CVR/GMV. Bảng này chỉ quản lý cấu hình bản ghi thử nghiệm.
              </span>
            </div>
            {isSuperAdmin && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={openCreateExperiment}
                disabled={models.length === 0}
                className="inline-flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Tạo thử nghiệm</span>
              </Button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-bold">Tên thử nghiệm</th>
                  <th className="px-4 py-3 font-bold">Vị trí</th>
                  <th className="px-4 py-3 font-bold">Control / Treatment</th>
                  <th className="px-4 py-3 font-bold">Chia tải nhánh B</th>
                  <th className="px-4 py-3 font-bold">Trạng thái</th>
                  <th className="px-4 py-3 font-bold">Bắt đầu</th>
                  <th className="px-4 py-3 font-bold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {experiments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      Chưa có thử nghiệm nào được tạo.
                    </td>
                  </tr>
                ) : (
                  experiments.map((exp) => (
                    <tr key={exp.experiment_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">{exp.name}</td>
                      <td className="px-4 py-3 text-slate-700">{exp.placement}</td>
                      <td className="px-4 py-3 text-[12px] text-slate-600">
                        <div>A: {formatModelRef(exp.control_model_id)}</div>
                        <div>B: {formatModelRef(exp.treatment_model_id)}</div>
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-800">{exp.traffic_split_pct}%</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusBadgeClass(exp.status)}`}>
                          {exp.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {formatDateTime(exp.start_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isSuperAdmin ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openEditExperiment(exp)}
                            className="inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Chỉnh sửa</span>
                          </Button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Chỉ xem</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {policies.length === 0 ? (
            <div className="md:col-span-3 rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-400 text-sm">
              Chưa có dữ liệu chính sách hiển thị.
            </div>
          ) : (
            policies.map((pol) => (
              <div
                key={pol.placement}
                className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-[15px] font-extrabold text-slate-900 m-0">
                      {PLACEMENT_LABELS[pol.placement] || pol.placement}
                    </h2>
                    <p className="text-[11px] text-slate-400 m-0 mt-0.5">
                      Cập nhật bởi: {pol.updated_by || 'system'}
                    </p>
                  </div>
                  <Badge variant="default">{pol.placement}</Badge>
                </div>

                <dl className="grid grid-cols-2 gap-y-2.5 text-[12px] m-0">
                  <dt className="text-slate-500">Tối đa / shop</dt>
                  <dd className="text-right font-bold text-slate-900 m-0">{pol.max_per_shop}</dd>

                  <dt className="text-slate-500">Tối đa / danh mục</dt>
                  <dd className="text-right font-bold text-slate-900 m-0">{pol.max_per_category}</dd>

                  <dt className="text-slate-500">Tỷ lệ khám phá bandit</dt>
                  <dd className="text-right font-bold text-slate-900 m-0">{pol.bandit_explore_ratio}</dd>

                  <dt className="text-slate-500">Ngưỡng tồn kho tối thiểu</dt>
                  <dd className="text-right font-bold text-slate-900 m-0">{pol.min_stock_threshold}</dd>

                  <dt className="text-slate-500">Gợi ý voucher uplift</dt>
                  <dd className="text-right font-bold text-slate-900 m-0">
                    {pol.enable_uplift_voucher ? 'Đang bật' : 'Đã tắt'}
                  </dd>
                </dl>

                {isSuperAdmin && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openEditPolicy(pol)}
                    className="mt-auto w-full inline-flex items-center justify-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Cập nhật chính sách</span>
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Create Experiment Modal */}
      <Modal
        isOpen={createExpOpen}
        onClose={() => !submitting && setCreateExpOpen(false)}
        title="Tạo thử nghiệm A/B mới"
      >
        <form onSubmit={handleCreateExperiment} className="space-y-4">
          <div>
            <label className="block text-[12px] font-bold text-slate-700 mb-1">
              Tên thử nghiệm
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={expForm.name}
              onChange={(e) => setExpForm((prev) => ({ ...prev, name: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              placeholder="Ví dụ: Thử nghiệm tỷ lệ hiển thị Trang chủ"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                Vị trí hiển thị
              </label>
              <select
                value={expForm.placement}
                onChange={(e) => setExpForm((prev) => ({ ...prev, placement: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              >
                {PLACEMENT_OPTIONS.map((pl) => (
                  <option key={pl} value={pl}>{pl}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                Tỷ lệ nhánh B (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={expForm.traffic_split_pct}
                onChange={(e) => setExpForm((prev) => ({ ...prev, traffic_split_pct: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-bold text-slate-700 mb-1">
              Mô hình đối chứng (Control)
            </label>
            <select
              value={expForm.control_model_id}
              onChange={(e) => setExpForm((prev) => ({ ...prev, control_model_id: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
            >
              {models.map((m) => (
                <option key={m.model_id} value={m.model_id}>
                  {m.model_name} ({m.version})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-bold text-slate-700 mb-1">
              Mô hình thử nghiệm (Treatment)
            </label>
            <select
              value={expForm.treatment_model_id}
              onChange={(e) => setExpForm((prev) => ({ ...prev, treatment_model_id: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
            >
              {models.map((m) => (
                <option key={m.model_id} value={m.model_id}>
                  {m.model_name} ({m.version})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateExpOpen(false)} disabled={submitting}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Đang tạo...' : 'Tạo thử nghiệm'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Experiment Modal */}
      <Modal
        isOpen={Boolean(editingExp)}
        onClose={() => !submitting && setEditingExp(null)}
        title={`Cập nhật thử nghiệm: ${editingExp?.name || ''}`}
      >
        <form onSubmit={handleSaveExperiment} className="space-y-4">
          <div>
            <label className="block text-[12px] font-bold text-slate-700 mb-1">
              Tỷ lệ nhánh B (%)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              required
              value={editExpForm.traffic_split_pct}
              onChange={(e) => setEditExpForm((prev) => ({ ...prev, traffic_split_pct: Number(e.target.value) }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
            />
          </div>
          <div>
            <label className="block text-[12px] font-bold text-slate-700 mb-1">
              Trạng thái
            </label>
            <select
              value={editExpForm.status}
              onChange={(e) => setEditExpForm((prev) => ({ ...prev, status: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
            >
              {EXPERIMENT_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditingExp(null)} disabled={submitting}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Đang lưu...' : 'Lưu thay đổi'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Policy Modal */}
      <Modal
        isOpen={Boolean(editingPolicy) && !confirmPolicySave}
        onClose={() => !submitting && setEditingPolicy(null)}
        title={`Chính sách hiển thị: ${editingPolicy?.placement || ''}`}
      >
        <form onSubmit={validatePolicyAndConfirm} className="space-y-4">
          {policyError && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
              {policyError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                Tối đa / shop (1–20)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                step={1}
                required
                value={policyForm.max_per_shop}
                onChange={(e) => setPolicyForm((prev) => ({ ...prev, max_per_shop: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                Tối đa / danh mục (1–50)
              </label>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                required
                value={policyForm.max_per_category}
                onChange={(e) => setPolicyForm((prev) => ({ ...prev, max_per_category: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                Tỷ lệ khám phá bandit (0–0.5)
              </label>
              <input
                type="number"
                min={0}
                max={0.5}
                step={0.01}
                required
                value={policyForm.bandit_explore_ratio}
                onChange={(e) => setPolicyForm((prev) => ({ ...prev, bandit_explore_ratio: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-bold text-slate-700 mb-1">
                Ngưỡng tồn kho tối thiểu (0–1000)
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                step={1}
                required
                value={policyForm.min_stock_threshold}
                onChange={(e) => setPolicyForm((prev) => ({ ...prev, min_stock_threshold: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-[13px]"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(policyForm.enable_uplift_voucher)}
              onChange={(e) => setPolicyForm((prev) => ({ ...prev, enable_uplift_voucher: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300"
            />
            <span>Cho phép cờ gợi ý voucher uplift (chỉ lưu cấu hình BE)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditingPolicy(null)}>
              Hủy
            </Button>
            <Button type="submit" variant="primary">
              Tiếp tục
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={confirmPolicySave}
        onClose={() => !submitting && setConfirmPolicySave(false)}
        onConfirm={handleConfirmUpdatePolicy}
        title="Xác nhận cập nhật chính sách"
        message={`Bạn có chắc muốn cập nhật chính sách hiển thị cho vị trí ${editingPolicy?.placement || ''}? Thay đổi sẽ được áp dụng ngay trên dịch vụ gợi ý.`}
        confirmText={submitting ? 'Đang lưu...' : 'Xác nhận lưu'}
        cancelText="Quay lại"
      />
    </div>
  );
}
