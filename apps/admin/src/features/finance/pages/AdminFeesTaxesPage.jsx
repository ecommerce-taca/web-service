import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Plus,
  Edit2,
  ShieldCheck,
  ShieldAlert,
  Percent,
  FileText,
  Search,
  RefreshCw,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '@taca/ui-components';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { getAdminUser } from '../../../services/admin-auth.api';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import CreateFeeRuleModal from '../components/CreateFeeRuleModal';
import EditTaxRuleModal from '../components/EditTaxRuleModal';
import StepUpMfaModal from '../../../components/common/StepUpMfaModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';

export default function AdminFeesTaxesPage() {
  const { toast } = useToast();
  const [fees, setFees] = useState([]);
  const [taxes, setTaxes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [feeSearch, setFeeSearch] = useState('');
  const [feeStatusFilter, setFeeStatusFilter] = useState('ALL');
  const [feeScopeFilter, setFeeScopeFilter] = useState('ALL');

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedFeeTemplate, setSelectedFeeTemplate] = useState(null);
  const [isTaxModalOpen, setIsTaxModalOpen] = useState(false);
  const [selectedTax, setSelectedTax] = useState(null);
  const [ruleToApprove, setRuleToApprove] = useState(null);
  const [isMfaOpen, setIsMfaOpen] = useState(false);
  const loadAbortRef = useRef(null);
  const isMountedRef = useRef(true);
  const mockMode = isMockMode();
  const currentAdmin = getAdminUser();
  const hasFinanceOpsRole =
    mockMode ||
    Boolean(Array.isArray(currentAdmin?.roles) && currentAdmin.roles.includes('FINANCE_OPS'));

  const loadData = useCallback(async () => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    try {
      setLoading(true);
      setLoadError('');
      const [feeRes, taxRes] = await Promise.allSettled([
        adminFinanceApi.getFees({ signal: controller.signal }),
        adminFinanceApi.getTaxes({ signal: controller.signal }),
      ]);
      if (!isMountedRef.current || controller.signal.aborted) return;

      const failedMessages = [];
      if (feeRes.status === 'fulfilled' && feeRes.value?.data) {
        setFees(Array.isArray(feeRes.value.data) ? feeRes.value.data : []);
      } else if (feeRes.status === 'rejected' && !isCancellation(feeRes.reason)) {
        failedMessages.push(getSafeErrorMessage(feeRes.reason, 'Không thể tải danh sách biểu phí.'));
      }

      if (taxRes.status === 'fulfilled' && taxRes.value?.data) {
        setTaxes(Array.isArray(taxRes.value.data) ? taxRes.value.data : []);
      } else if (taxRes.status === 'rejected' && !isCancellation(taxRes.reason)) {
        failedMessages.push(getSafeErrorMessage(taxRes.reason, 'Không thể tải cấu hình thuế.'));
      }

      if (failedMessages.length > 0) {
        setLoadError(failedMessages.join(' '));
      }
    } finally {
      if (isMountedRef.current && loadAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
      loadAbortRef.current?.abort();
    };
  }, [loadData]);

  const filteredFees = useMemo(() => {
    const q = feeSearch.trim().toLowerCase();
    return fees.filter((r) => {
      const effectiveStatus = r.status || 'ACTIVE';
      if (feeStatusFilter !== 'ALL' && effectiveStatus !== feeStatusFilter) return false;
      if (feeScopeFilter !== 'ALL' && r.scope !== feeScopeFilter) return false;
      if (q) {
        const hay = `${r.id || ''} ${r.name || ''} ${r.version_id || ''} ${r.note || ''} ${r.scope || ''} ${r.scope_label || ''} ${r.category_id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fees, feeSearch, feeStatusFilter, feeScopeFilter]);

  const activeFeesCount = useMemo(
    () => fees.filter((r) => !r.status || r.status === 'ACTIVE').length,
    [fees]
  );
  const pendingFeesCount = useMemo(
    () => fees.filter((r) => r.status === 'PENDING').length,
    [fees]
  );
  const rawTaxRate = taxes[0]?.rate_bps ?? taxes[0]?.tax_rate_bps;
  const currentTaxRate =
    rawTaxRate != null && Number.isFinite(Number(rawTaxRate))
      ? `${(Number(rawTaxRate) / 100).toFixed(1)}%`
      : '—';

  const handleOpenApproveMfa = (rule) => {
    setRuleToApprove(rule);
    setIsMfaOpen(true);
  };

  const handleConfirmApprove = async (stepUpToken) => {
    if (!ruleToApprove) return;
    const ruleId = ruleToApprove.id || ruleToApprove.version_id;
    try {
      await adminFinanceApi.updateFees(
        {
          scope: ruleToApprove.scope === 'CATEGORY' ? 'CATEGORY' : 'PLATFORM',
          category_id: ruleToApprove.scope === 'CATEGORY' ? (ruleToApprove.category_id || null) : null,
          rate_bps: Number(ruleToApprove.rate_bps) || 0,
          effective_from: ruleToApprove.effective_from || new Date().toISOString(),
          note: ruleToApprove.note || `Phê duyệt biểu phí ${ruleToApprove.name || ''}`.trim(),
        },
        stepUpToken
      );

      setFees((prev) =>
        prev.map((r) =>
          (r.id || r.version_id) === ruleId
            ? { ...r, status: 'ACTIVE', status_label: 'Hoạt động' }
            : r
        )
      );
      toast.success(`Đã xác thực 2FA và kích hoạt quy tắc biểu phí #${ruleId}.`);
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể phê duyệt biểu phí. Vui lòng thử lại.'));
      }
    } finally {
      setRuleToApprove(null);
      setIsMfaOpen(false);
    }
  };

  const handleEditTax = (tax) => {
    setSelectedTax(tax);
    setIsTaxModalOpen(true);
  };

  const handleResetFilters = () => {
    setFeeSearch('');
    setFeeStatusFilter('ALL');
    setFeeScopeFilter('ALL');
  };

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Cấu hình Biểu phí sàn & Thuế GTGT khấu trừ"
        description="Thiết lập tỷ lệ phí dịch vụ thu từ người bán theo từng nhóm ngành hàng và mức thuế khấu trừ theo quy định. Mọi thay đổi cần xác thực 2FA."
      />

      {/* Compact Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedTax(taxes[0] || null);
            setIsTaxModalOpen(true);
          }}
          className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer"
        >
          <Percent className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
          <span>Sửa thuế GTGT</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedFeeTemplate(null);
            setIsCreateModalOpen(true);
          }}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Tạo biểu phí</span>
        </button>
      </div>

      {!hasFinanceOpsRole && (
        <div
          role="alert"
          className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-[12px] font-semibold flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Cấu hình Biểu phí &amp; Thuế yêu cầu vai trò <strong>Vận hành tài chính (FINANCE_OPS)</strong>. Tài khoản hiện tại chưa có quyền này nên thao tác xem hoặc cập nhật có thể bị từ chối (403).
          </span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[12px] font-semibold flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="px-3 py-1 bg-white border border-rose-300 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 hover:bg-rose-100/50"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Real Computed Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng quy tắc phí
          </span>
          <div className="text-[24px] font-black text-slate-900 mt-1">{fees.length}</div>
          <span className="text-[11px] text-slate-400">Phiên bản cấu hình</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang hoạt động
          </span>
          <div className="text-[24px] font-black text-emerald-600 mt-1">{activeFeesCount}</div>
          <span className="text-[11px] text-slate-400">Quy tắc đang áp dụng</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Chờ duyệt (2FA)
          </span>
          <div className="text-[24px] font-black text-amber-600 mt-1">{pendingFeesCount}</div>
          <span className="text-[11px] text-slate-400">Quy tắc chờ kích hoạt</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Thuế GTGT khấu trừ
          </span>
          <div className="text-[24px] font-black text-indigo-600 mt-1">{currentTaxRate}</div>
          <span className="text-[11px] text-slate-400">Theo Thông tư 40/2021</span>
        </div>
      </div>

      {/* Section 1: Fee Rules Table with Search & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-bold text-slate-900 m-0">
                Biểu phí hoa hồng sàn ({filteredFees.length}/{fees.length})
              </h2>
              <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                {mockMode
                  ? 'Quy tắc commission, phí thanh toán và VAT theo phiên bản hiệu lực.'
                  : 'Cấu hình tỷ lệ hoa hồng (bps) theo phạm vi toàn sàn hoặc từng danh mục sản phẩm.'}
              </p>
            </div>
          </div>

          <div className={`grid grid-cols-1 sm:grid-cols-2 ${mockMode ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-2.5`}>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={feeSearch}
                onChange={(e) => setFeeSearch(e.target.value)}
                placeholder="Tìm theo ghi chú, mã cấu hình, danh mục..."
                aria-label="Tìm quy tắc biểu phí"
                className="w-full pl-8 pr-7 py-2 border border-slate-200 rounded-xl text-[12px] bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-500"
              />
              {feeSearch && (
                <button
                  type="button"
                  onClick={() => setFeeSearch('')}
                  aria-label="Xóa từ khóa"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {mockMode && (
              <select
                value={feeStatusFilter}
                aria-label="Lọc trạng thái biểu phí"
                onChange={(e) => setFeeStatusFilter(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 bg-white focus:outline-none focus:border-indigo-500"
              >
                <option value="ALL">Trạng thái: Tất cả</option>
                <option value="ACTIVE">Hoạt động</option>
                <option value="PENDING">Chờ duyệt</option>
                <option value="DRAFT">Bản nháp</option>
              </select>
            )}

            <select
              value={feeScopeFilter}
              aria-label="Lọc phạm vi áp dụng"
              onChange={(e) => setFeeScopeFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 bg-white focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">Phạm vi: Tất cả</option>
              <option value="PLATFORM">Toàn sàn</option>
              <option value="CATEGORY">Danh mục sản phẩm</option>
              {mockMode && <option value="SELLER_TIER">Hạng người bán</option>}
              {mockMode && <option value="CAMPAIGN">Chiến dịch</option>}
            </select>

            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[12px] font-semibold cursor-pointer"
            >
              Đặt lại bộ lọc
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Quy tắc / Ghi chú</th>
                <th className="py-3 px-6">Phạm vi</th>
                <th className="py-3 px-6 text-right">Hoa hồng</th>
                {mockMode && <th className="py-3 px-6 text-right">Phí thanh toán</th>}
                {mockMode && <th className="py-3 px-6 text-right">VAT</th>}
                <th className="py-3 px-6 text-center">Hiệu lực từ</th>
                <th className="py-3 px-6 text-center">Trạng thái</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && filteredFees.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`fee-skel-${idx}`} className="animate-pulse">
                    <td colSpan={mockMode ? 8 : 6} className="py-4 px-6">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredFees.length === 0 ? (
                <tr>
                  <td colSpan={mockMode ? 8 : 6} className="py-10 text-center text-slate-400 text-[12px]">
                    Không có quy tắc biểu phí phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                filteredFees.map((rule, idx) => {
                  const ruleId = rule.id || rule.version_id || `fee-row-${idx}`;
                  const isApproved = !rule.status || rule.status === 'ACTIVE';
                  const isPending = rule.status === 'PENDING';
                  const displayName =
                    rule.name ||
                    rule.note ||
                    (rule.scope === 'CATEGORY'
                      ? `Biểu phí danh mục ${rule.category_id || ''}`.trim()
                      : 'Biểu phí toàn sàn');
                  const scopeText =
                    rule.scope_label ||
                    (rule.scope === 'CATEGORY'
                      ? 'Danh mục sản phẩm'
                      : rule.scope === 'PLATFORM'
                        ? 'Toàn sàn'
                        : rule.scope || 'Toàn sàn');
                  return (
                    <tr key={ruleId} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-6 font-bold text-slate-900">
                        <div>{displayName}</div>
                        <div className="text-[11px] font-normal text-slate-400 font-mono">
                          {ruleId}
                        </div>
                      </td>
                      <td className="py-3.5 px-6 text-slate-700">
                        <span className="font-medium text-slate-800">{scopeText}</span>
                        {rule.scope === 'CATEGORY' && rule.category_id && (
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                            {rule.category_id}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right font-extrabold text-indigo-600">
                        {Number.isFinite(Number(rule.rate_bps))
                          ? `${(Number(rule.rate_bps) / 100).toFixed(2)}%`
                          : '—'}
                      </td>
                      {mockMode && (
                        <td className="py-3.5 px-6 text-right font-bold text-slate-700">
                          {Number.isFinite(Number(rule.payment_rate_bps ?? 0))
                            ? `${(Number(rule.payment_rate_bps || 0) / 100).toFixed(1)}%`
                            : '—'}
                        </td>
                      )}
                      {mockMode && (
                        <td className="py-3.5 px-6 text-right font-bold text-slate-700">
                          {Number.isFinite(Number(rule.vat_rate_bps ?? 0))
                            ? `${(Number(rule.vat_rate_bps || 0) / 100).toFixed(0)}%`
                            : '—'}
                        </td>
                      )}
                      <td className="py-3.5 px-6 text-center text-slate-600 font-medium">
                        {rule.effective_range ||
                          (rule.effective_from
                            ? new Date(rule.effective_from).toLocaleDateString('vi-VN')
                            : '—')}
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded text-[11px] font-bold ${
                            isApproved
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : isPending
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {rule.status_label ||
                            (isApproved ? 'Hoạt động' : isPending ? 'Chờ duyệt' : 'Bản nháp')}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-center">
                        {isPending ? (
                          <button
                            type="button"
                            onClick={() => handleOpenApproveMfa(rule)}
                            className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                          >
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            <span>Duyệt (2FA)</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFeeTemplate(rule);
                              setIsCreateModalOpen(true);
                            }}
                            className="px-2.5 py-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                          >
                            <Edit2 className="w-3 h-3" aria-hidden="true" />
                            <span>Tạo bản mới</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: Tax Rules */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[13px] font-bold uppercase tracking-wider text-slate-900 m-0">
                Thuế GTGT khấu trừ tại nguồn (Thông tư 40/2021/TT-BTC)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5 m-0">
                Cấu hình tỷ lệ khấu trừ tự động khi đơn hàng hoàn tất.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleEditTax(taxes[0] || null)}
            className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[12px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1 self-start sm:self-auto"
          >
            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cập nhật thuế suất (2FA)</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Phiên bản</th>
                <th className="py-3 px-6 text-center">Thuế suất GTGT</th>
                <th className="py-3 px-6 text-center">BPS</th>
                <th className="py-3 px-6">Ngày hiệu lực</th>
                <th className="py-3 px-6">Ghi chú</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && taxes.length === 0 ? (
                Array.from({ length: 2 }).map((_, idx) => (
                  <tr key={`tax-skel-${idx}`} className="animate-pulse">
                    <td colSpan="6" className="py-4 px-6">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : taxes.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-6 text-center text-slate-400">
                    Chưa có cấu hình thuế nào.
                  </td>
                </tr>
              ) : (
                taxes.map((t, idx) => {
                  const taxId = t.id || t.version_id || `tax-row-${idx}`;
                  const rawBps = t.tax_rate_bps ?? t.rate_bps;
                  const bpsNum = Number(rawBps);
                  const hasValidBps = rawBps != null && Number.isFinite(bpsNum);
                  const taxScopeLabel =
                    t.scope === 'CATEGORY'
                      ? `Danh mục${t.category_id ? ` (${String(t.category_id).slice(0, 8)}...)` : ''}`
                      : 'Toàn sàn';
                  return (
                  <tr key={taxId} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-6">
                      <div className="font-mono font-bold text-slate-900 text-[12px]" title={taxId}>
                        {taxId.length > 18 ? `${taxId.slice(0, 8)}...${taxId.slice(-4)}` : taxId}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{taxScopeLabel}</div>
                    </td>
                    <td className="py-3.5 px-6 text-center font-black text-rose-600 text-[15px]">
                      {hasValidBps ? `${(bpsNum / 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-center font-mono font-bold text-slate-700">
                      {hasValidBps ? `${bpsNum} bps` : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-slate-700 font-medium">
                      {t.effective_from
                        ? new Date(t.effective_from).toLocaleDateString('vi-VN')
                        : '—'}
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 text-[12px]">
                      {t.note || 'Thuế suất GTGT khấu trừ tại nguồn'}
                    </td>
                    <td className="py-3.5 px-6 text-center">
                      <button
                        type="button"
                        onClick={() => handleEditTax(t)}
                        className="px-2.5 py-1 text-indigo-600 hover:bg-indigo-50 rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <Edit2 className="w-3 h-3" aria-hidden="true" />
                        <span>Sửa</span>
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <CreateFeeRuleModal
        isOpen={isCreateModalOpen}
        initialRule={selectedFeeTemplate}
        onClose={() => {
          setIsCreateModalOpen(false);
          setSelectedFeeTemplate(null);
        }}
        onSuccess={() => {
          loadData();
          toast.success('Đã tạo thành công quy tắc biểu phí mới.');
        }}
      />

      <EditTaxRuleModal
        isOpen={isTaxModalOpen}
        onClose={() => setIsTaxModalOpen(false)}
        onSuccess={() => {
          loadData();
          toast.success('Đã cập nhật cấu hình thuế suất thành công.');
        }}
        currentTax={selectedTax}
      />

      <StepUpMfaModal
        isOpen={isMfaOpen}
        onClose={() => {
          setIsMfaOpen(false);
          setRuleToApprove(null);
        }}
        onSuccess={handleConfirmApprove}
        title="Xác thực 2FA Phê duyệt Biểu phí"
        description={`Kích hoạt hiệu lực quy tắc biểu phí ${ruleToApprove?.name || ''} (#${
          ruleToApprove?.version_id || ''
        }) yêu cầu mã OTP 2FA.`}
      />
    </div>
  );
}
