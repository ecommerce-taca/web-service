import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Plus,
  Edit2,
  ShieldAlert,
  FileText,
  Search,
  RefreshCw,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '@taca/ui-components';
import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  getAdminUser,
  hasFinanceOpsRole as checkFinanceOpsRole,
  getAdminSessionKey,
} from '../../../services/admin-auth.api';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import CreateFeeRuleModal from '../components/CreateFeeRuleModal';
import EditTaxRuleModal from '../components/EditTaxRuleModal';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import {
  VERSION_STATUS_META,
  computeVersionStatuses,
  flattenCategoryOptions,
} from '../utils/feeTaxVersioning';
import {
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  deriveAdminFeesTaxesViewState,
  loadAdminFeesAndTaxesBundle,
} from '../utils/adminFinanceState';

const MOCK_CATEGORIES = [
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d901', name: 'Điện thoại & Máy tính bảng' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d902', name: 'Mỹ phẩm & Làm đẹp' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d903', name: 'Laptop & Thiết bị tin học' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d904', name: 'Nhà cửa & Đời sống' },
  { id: '01912f20-7a1b-7c12-9c55-8b1c34a6d905', name: 'Thời trang & Phụ kiện' },
];

export default function AdminFeesTaxesPage() {
  const { toast } = useToast();
  const mockMode = isMockMode();
  const [currentAdmin, setCurrentAdmin] = useState(() => getAdminUser());
  const sessionKey = useMemo(() => getAdminSessionKey(currentAdmin), [currentAdmin]);
  const [dataSessionKey, setDataSessionKey] = useState(sessionKey);
  const activeSessionKeyRef = useRef(sessionKey);
  const hasFinanceOpsRole = checkFinanceOpsRole(currentAdmin);

  const [feesState, setFees] = useState([]);
  const [taxesState, setTaxes] = useState([]);
  const [categoriesState, setCategories] = useState(() => (mockMode ? MOCK_CATEGORIES : []));
  const [loadingState, setLoading] = useState(() => hasFinanceOpsRole);
  const [loadErrorState, setLoadError] = useState('');

  const [feeSearch, setFeeSearch] = useState('');
  const [feeStatusFilter, setFeeStatusFilter] = useState('ALL');
  const [feeScopeFilter, setFeeScopeFilter] = useState('ALL');

  const [isCreateModalOpenState, setIsCreateModalOpen] = useState(false);
  const [selectedFeeTemplateState, setSelectedFeeTemplate] = useState(null);
  const [isTaxModalOpenState, setIsTaxModalOpen] = useState(false);
  const [selectedTaxState, setSelectedTax] = useState(null);
  const loadAbortRef = useRef(null);
  const isMountedRef = useRef(true);
  const sessionEpochRef = useRef(0);

  const clearFeesTaxesState = useCallback((nextError = '', nextDataSessionKey = '') => {
    setFees([]);
    setTaxes([]);
    setCategories(mockMode ? MOCK_CATEGORIES : []);
    setIsCreateModalOpen(false);
    setSelectedFeeTemplate(null);
    setIsTaxModalOpen(false);
    setSelectedTax(null);
    setLoading(false);
    setLoadError(nextError);
    setDataSessionKey(nextDataSessionKey);
  }, [mockMode]);

  useEffect(() => {
    const syncAuthSession = (forceReset = false) => {
      const nextAdmin = getAdminUser();
      const nextKey = getAdminSessionKey(nextAdmin);
      if (forceReset || !nextAdmin || nextKey !== activeSessionKeyRef.current) {
        sessionEpochRef.current += 1;
        loadAbortRef.current?.abort();
        activeSessionKeyRef.current = nextKey;
        const canAccess = checkFinanceOpsRole(nextAdmin);
        clearFeesTaxesState(
          nextAdmin && !canAccess ? FINANCE_OPS_FORBIDDEN_MESSAGE : '',
          nextKey
        );
        setCurrentAdmin(nextAdmin);
      }
    };

    const handleLogin = () => syncAuthSession(false);
    const handleLogout = () => syncAuthSession(true);
    const handleStorage = (evt) => {
      const key = evt?.key;
      if (!key || key === 'taca_access_token' || key === 'taca_user') {
        syncAuthSession(false);
      }
    };

    window.addEventListener('auth:login', handleLogin);
    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('auth:login', handleLogin);
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('storage', handleStorage);
    };
  }, [clearFeesTaxesState]);

  const loadData = useCallback(async () => {
    loadAbortRef.current?.abort();
    const latestAdmin = getAdminUser();
    const reqSessionKey = getAdminSessionKey(latestAdmin);
    if (!checkFinanceOpsRole(latestAdmin)) {
      clearFeesTaxesState(latestAdmin ? FINANCE_OPS_FORBIDDEN_MESSAGE : '', reqSessionKey);
      return;
    }

    const controller = new AbortController();
    loadAbortRef.current = controller;
    const reqEpoch = sessionEpochRef.current;

    try {
      setDataSessionKey(reqSessionKey);
      setLoading(true);
      setLoadError('');
      const result = await loadAdminFeesAndTaxesBundle({
        user: latestAdmin,
        api: adminFinanceApi,
        mockMode,
        mockCategories: MOCK_CATEGORIES,
        fetchCategories: ({ signal }) => apiClient.get('/categories', { signal }),
        signal: controller.signal,
        isStale: () => !isMountedRef.current || reqEpoch !== sessionEpochRef.current,
      });
      if (result.stale || !isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current) {
        return;
      }
      if (result.status === 'forbidden') {
        clearFeesTaxesState(result.errorMessage, reqSessionKey);
        return;
      }

      setDataSessionKey(reqSessionKey);
      if (result.fees !== undefined) {
        setFees(result.fees);
      }
      if (result.taxes !== undefined) {
        setTaxes(result.taxes);
      }
      if (result.rawCategories !== undefined) {
        const flattened = flattenCategoryOptions(result.rawCategories);
        if (flattened.length > 0) {
          setCategories(flattened);
        }
      }

      if (result.errorMessage) {
        setLoadError(result.errorMessage);
      }
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        !controller.signal.aborted &&
        reqEpoch === sessionEpochRef.current
      ) {
        setLoadError(getSafeErrorMessage(err, 'Không thể tải cấu hình biểu phí và thuế.'));
      }
    } finally {
      if (isMountedRef.current && loadAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [mockMode, clearFeesTaxesState]);

  useEffect(() => {
    isMountedRef.current = true;
    if (!hasFinanceOpsRole) {
      return () => {
        isMountedRef.current = false;
        sessionEpochRef.current += 1;
        loadAbortRef.current?.abort();
      };
    }
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => {
      isMountedRef.current = false;
      sessionEpochRef.current += 1;
      clearTimeout(timer);
      loadAbortRef.current?.abort();
    };
  }, [loadData, hasFinanceOpsRole]);

  const {
    fees,
    taxes,
    categories,
    isCreateModalOpen,
    selectedFeeTemplate,
    isTaxModalOpen,
    selectedTax,
    loading,
    loadError,
  } = useMemo(
    () =>
      deriveAdminFeesTaxesViewState({
        currentAdmin,
        hasFinanceOpsRole,
        fees: feesState,
        taxes: taxesState,
        categories: categoriesState,
        fallbackCategories: mockMode ? MOCK_CATEGORIES : [],
        isCreateModalOpen: isCreateModalOpenState,
        selectedFeeTemplate: selectedFeeTemplateState,
        isTaxModalOpen: isTaxModalOpenState,
        selectedTax: selectedTaxState,
        loading: loadingState,
        loadError: loadErrorState,
        dataSessionKey,
        activeSessionKey: sessionKey,
      }),
    [
      currentAdmin,
      hasFinanceOpsRole,
      feesState,
      taxesState,
      categoriesState,
      mockMode,
      isCreateModalOpenState,
      selectedFeeTemplateState,
      isTaxModalOpenState,
      selectedTaxState,
      loadingState,
      loadErrorState,
      dataSessionKey,
      sessionKey,
    ]
  );

  const categoryNameById = useMemo(() => {
    const map = new Map();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const versionedFees = useMemo(() => computeVersionStatuses(fees), [fees]);
  const versionedTaxes = useMemo(() => computeVersionStatuses(taxes), [taxes]);

  const filteredFees = useMemo(() => {
    const q = feeSearch.trim().toLowerCase();
    return versionedFees.filter((r) => {
      if (feeStatusFilter !== 'ALL' && r.version_status !== feeStatusFilter) return false;
      if (feeScopeFilter !== 'ALL' && r.scope !== feeScopeFilter) return false;
      if (q) {
        const catName = r.category_id ? categoryNameById.get(r.category_id) || '' : '';
        const scopeText = r.scope === 'CATEGORY' ? 'danh mục sản phẩm' : 'toàn sàn';
        const hay = `${r.id || ''} ${r.note || ''} ${scopeText} ${catName} ${r.category_id || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [versionedFees, feeSearch, feeStatusFilter, feeScopeFilter, categoryNameById]);

  const activeFeesCount = useMemo(
    () => versionedFees.filter((r) => r.version_status === 'ACTIVE').length,
    [versionedFees]
  );
  const scheduledFeesCount = useMemo(
    () => versionedFees.filter((r) => r.version_status === 'SCHEDULED').length,
    [versionedFees]
  );

  const activePlatformTax = useMemo(
    () =>
      versionedTaxes.find((t) => t.scope === 'PLATFORM' && t.version_status === 'ACTIVE') ||
      versionedTaxes[0] ||
      null,
    [versionedTaxes]
  );
  const rawTaxRate = activePlatformTax?.rate_bps ?? activePlatformTax?.tax_rate_bps;
  const currentTaxRate =
    rawTaxRate != null && Number.isFinite(Number(rawTaxRate))
      ? `${(Number(rawTaxRate) / 100).toFixed(1)}%`
      : '—';

  const handleOpenFeeModal = (template = null) => {
    if (!hasFinanceOpsRole) return;
    setSelectedFeeTemplate(template);
    setIsCreateModalOpen(true);
  };

  const handleOpenTaxModal = (tax = null) => {
    if (!hasFinanceOpsRole) return;
    setSelectedTax(tax);
    setIsTaxModalOpen(true);
  };

  const handleResetFilters = () => {
    setFeeSearch('');
    setFeeStatusFilter('ALL');
    setFeeScopeFilter('ALL');
  };

  const formatScopeDisplay = (rule) => {
    if (rule.scope === 'CATEGORY') {
      const catName = rule.category_id ? categoryNameById.get(rule.category_id) : '';
      return {
        primary: catName || 'Danh mục sản phẩm',
        secondary: catName
          ? 'Theo danh mục'
          : rule.category_id
          ? `Mã danh mục: ${String(rule.category_id).slice(0, 8)}...`
          : null,
      };
    }
    return { primary: 'Toàn sàn', secondary: 'Áp dụng mặc định mọi ngành hàng' };
  };

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Cấu hình Biểu phí sàn & Thuế GTGT khấu trừ"
        description="Thiết lập tỷ lệ hoa hồng sàn và thuế suất GTGT khấu trừ áp dụng cho toàn sàn hoặc từng danh mục sản phẩm. Mỗi lần cập nhật sẽ tạo phiên bản hiệu lực mới từ ngày bạn chọn và yêu cầu xác thực 2FA."
      />

      {/* Compact Refresh Action */}
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={loadData}
          disabled={loading || !hasFinanceOpsRole}
          className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Làm mới dữ liệu</span>
        </button>
      </div>

      {!hasFinanceOpsRole && (
        <div
          role="alert"
          className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-[12px] font-semibold flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Cấu hình Biểu phí &amp; Thuế yêu cầu vai trò <strong>Vận hành tài chính (FINANCE_OPS)</strong>. Tài khoản hiện tại chưa được cấp quyền truy cập hoặc cập nhật cấu hình này.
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
            disabled={loading || !hasFinanceOpsRole}
            className="px-3 py-1 bg-white border border-rose-300 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 hover:bg-rose-100/50"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* 4 Summary Cards aligned with BE versioned model */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng phiên bản phí
          </span>
          <div className="text-[24px] font-black text-slate-900 mt-1">{versionedFees.length}</div>
          <span className="text-[11px] text-slate-400">Bao gồm lịch sử đã lưu</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang áp dụng
          </span>
          <div className="text-[24px] font-black text-emerald-600 mt-1">{activeFeesCount}</div>
          <span className="text-[11px] text-slate-400">Hiệu lực tính đến hôm nay</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Sắp áp dụng
          </span>
          <div className="text-[24px] font-black text-amber-600 mt-1">{scheduledFeesCount}</div>
          <span className="text-[11px] text-slate-400">Hẹn ngày hiệu lực trong tương lai</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Thuế GTGT toàn sàn
          </span>
          <div className="text-[24px] font-black text-indigo-600 mt-1">{currentTaxRate}</div>
          <span className="text-[11px] text-slate-400">Mức khấu trừ hiện hành</span>
        </div>
      </div>

      {/* Section 1: Fee Rules Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-bold text-slate-900 m-0">
                Biểu phí hoa hồng sàn ({filteredFees.length}/{versionedFees.length})
              </h2>
              <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                Tỷ lệ hoa hồng thu trên mỗi đơn hàng hoàn tất theo phạm vi toàn sàn hoặc từng danh mục.
              </p>
            </div>
            <button
              type="button"
              disabled={!hasFinanceOpsRole}
              onClick={() => handleOpenFeeModal(null)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-[12px] flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Tạo biểu phí mới (2FA)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={feeSearch}
                onChange={(e) => setFeeSearch(e.target.value)}
                placeholder="Tìm theo ghi chú, tên danh mục..."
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

            <select
              value={feeStatusFilter}
              aria-label="Lọc trạng thái hiệu lực"
              onChange={(e) => setFeeStatusFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 bg-white focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">Hiệu lực: Tất cả</option>
              <option value="ACTIVE">Đang áp dụng</option>
              <option value="SCHEDULED">Sắp áp dụng</option>
              <option value="SUPERSEDED">Đã thay thế</option>
            </select>

            <select
              value={feeScopeFilter}
              aria-label="Lọc phạm vi áp dụng"
              onChange={(e) => setFeeScopeFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-[12px] font-semibold text-slate-700 bg-white focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">Phạm vi: Tất cả</option>
              <option value="PLATFORM">Toàn sàn</option>
              <option value="CATEGORY">Danh mục sản phẩm</option>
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
                <th className="py-3 px-6">Phạm vi áp dụng</th>
                <th className="py-3 px-6">Ghi chú / Mô tả</th>
                <th className="py-3 px-6 text-right">Hoa hồng</th>
                <th className="py-3 px-6 text-center">Hiệu lực từ</th>
                <th className="py-3 px-6 text-center">Trạng thái</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && filteredFees.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={`fee-skel-${idx}`} className="animate-pulse">
                    <td colSpan={6} className="py-4 px-6">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredFees.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400 text-[12px] space-y-2">
                    <div>Không có phiên bản biểu phí nào phù hợp bộ lọc.</div>
                    {(feeSearch || feeStatusFilter !== 'ALL' || feeScopeFilter !== 'ALL') && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                      >
                        Đặt lại bộ lọc
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredFees.map((rule, idx) => {
                  const ruleId = rule.id || rule.version_id || `fee-row-${idx}`;
                  const statusMeta = VERSION_STATUS_META[rule.version_status] || VERSION_STATUS_META.ACTIVE;
                  const scopeDisplay = formatScopeDisplay(rule);
                  return (
                    <tr
                      key={ruleId}
                      className={`hover:bg-slate-50/60 transition-colors ${
                        rule.version_status === 'SUPERSEDED' ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3.5 px-6">
                        <div className="font-bold text-slate-900">{scopeDisplay.primary}</div>
                        {scopeDisplay.secondary && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {scopeDisplay.secondary}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-slate-700 max-w-sm">
                        <div className="line-clamp-2 text-[12.5px]">
                          {rule.note || 'Cấu hình biểu phí hoa hồng'}
                        </div>
                      </td>
                      <td className="py-3.5 px-6 text-right font-extrabold text-indigo-600 whitespace-nowrap">
                        {Number.isFinite(Number(rule.rate_bps))
                          ? `${(Number(rule.rate_bps) / 100).toFixed(2)}%`
                          : '—'}
                      </td>
                      <td className="py-3.5 px-6 text-center text-slate-600 font-medium whitespace-nowrap">
                        {rule.effective_from
                          ? new Date(rule.effective_from).toLocaleDateString('vi-VN')
                          : '—'}
                      </td>
                      <td className="py-3.5 px-6 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-center whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!hasFinanceOpsRole}
                          onClick={() => handleOpenFeeModal(rule)}
                          className="px-2.5 py-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit2 className="w-3 h-3" aria-hidden="true" />
                          <span>Tạo bản mới</span>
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

      {/* Section 2: Tax Rules */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[13px] font-bold uppercase tracking-wider text-slate-900 m-0">
                Thuế GTGT khấu trừ tại nguồn
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5 m-0">
                Tỷ lệ khấu trừ tự động khi đơn hàng hoàn tất (áp dụng toàn sàn hoặc riêng theo danh mục).
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!hasFinanceOpsRole}
            onClick={() => handleOpenTaxModal(activePlatformTax)}
            className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-indigo-700 rounded-xl text-[12px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cập nhật thuế suất (2FA)</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase text-[11px] tracking-wider">
                <th className="py-3 px-6">Phạm vi áp dụng</th>
                <th className="py-3 px-6">Ghi chú / Căn cứ</th>
                <th className="py-3 px-6 text-right">Thuế suất GTGT</th>
                <th className="py-3 px-6 text-center">Hiệu lực từ</th>
                <th className="py-3 px-6 text-center">Trạng thái</th>
                <th className="py-3 px-6 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && versionedTaxes.length === 0 ? (
                Array.from({ length: 2 }).map((_, idx) => (
                  <tr key={`tax-skel-${idx}`} className="animate-pulse">
                    <td colSpan={6} className="py-4 px-6">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : versionedTaxes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 text-[12px]">
                    Chưa có cấu hình thuế nào.
                  </td>
                </tr>
              ) : (
                versionedTaxes.map((t, idx) => {
                  const taxId = t.id || t.version_id || `tax-row-${idx}`;
                  const rawBps = t.rate_bps ?? t.tax_rate_bps;
                  const bpsNum = Number(rawBps);
                  const hasValidBps = rawBps != null && Number.isFinite(bpsNum);
                  const statusMeta = VERSION_STATUS_META[t.version_status] || VERSION_STATUS_META.ACTIVE;
                  const scopeDisplay = formatScopeDisplay(t);

                  return (
                    <tr
                      key={taxId}
                      className={`hover:bg-slate-50/60 transition-colors ${
                        t.version_status === 'SUPERSEDED' ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3.5 px-6">
                        <div className="font-bold text-slate-900">{scopeDisplay.primary}</div>
                        {scopeDisplay.secondary && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {scopeDisplay.secondary}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-slate-600 text-[12.5px] max-w-sm">
                        <div className="line-clamp-2">
                          {t.note || 'Thuế suất GTGT khấu trừ tại nguồn'}
                        </div>
                      </td>
                      <td className="py-3.5 px-6 text-right font-black text-rose-600 text-[15px] whitespace-nowrap">
                        {hasValidBps ? `${(bpsNum / 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-3.5 px-6 text-center text-slate-700 font-medium whitespace-nowrap">
                        {t.effective_from
                          ? new Date(t.effective_from).toLocaleDateString('vi-VN')
                          : '—'}
                      </td>
                      <td className="py-3.5 px-6 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-center whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!hasFinanceOpsRole}
                          onClick={() => handleOpenTaxModal(t)}
                          className="px-2.5 py-1 text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed rounded text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit2 className="w-3 h-3" aria-hidden="true" />
                          <span>Tạo bản mới</span>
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
        isOpen={hasFinanceOpsRole && isCreateModalOpen}
        initialRule={selectedFeeTemplate}
        categories={categories}
        onClose={() => {
          setIsCreateModalOpen(false);
          setSelectedFeeTemplate(null);
        }}
        onSuccess={() => {
          loadData();
          toast.success('Đã tạo phiên bản biểu phí mới thành công.');
        }}
      />

      <EditTaxRuleModal
        isOpen={hasFinanceOpsRole && isTaxModalOpen}
        categories={categories}
        onClose={() => setIsTaxModalOpen(false)}
        onSuccess={() => {
          loadData();
          toast.success('Đã lưu phiên bản thuế suất mới thành công.');
        }}
        currentTax={selectedTax}
      />
    </div>
  );
}
