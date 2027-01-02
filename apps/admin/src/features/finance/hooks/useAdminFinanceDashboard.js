import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import apiClient, { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import {
  getAdminUser,
  hasFinanceOpsRole as checkFinanceOpsRole,
  getAdminSessionKey,
} from '../../../services/admin-auth.api';
import {
  DEFAULT_RECON_META,
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  MOCK_FINANCE_CATEGORIES,
  normalizeSettlementDetail,
  runFinanceExport,
  triggerBlobDownload,
} from '../utils/adminFinanceState';
import {
  aggregateSettlementAnalytics,
  buildActionableFinanceAlerts,
  buildDetailedFinancialStatement,
  computeFinanceKpiRatios,
  deriveAdminFinanceDashboardViewState,
  filterReconciliationByTimeRange,
  filterSettlementsByTimeRange,
  getAvailableFinanceYears,
  groupSettlementsByGranularity,
  loadAdminFinanceDashboardBundle,
  summarizeFeeTaxRules,
  summarizeReconciliationMetrics,
} from '../utils/financeDashboardAnalytics';

const EMPTY_HEALTH = {
  summary: false,
  settlements: false,
  reconciliation: false,
  fees: false,
  taxes: false,
};

const createInitialTimeFilter = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const quarter = Math.ceil(month / 3);
  const toDate = now.toISOString().slice(0, 10);
  const from = new Date(now);
  from.setDate(from.getDate() - 30);
  return {
    mode: 'ALL', // ALL | DATE_RANGE | MONTH | QUARTER | YEAR
    fromDate: from.toISOString().slice(0, 10),
    toDate,
    year,
    month,
    quarter,
  };
};

export function useAdminFinanceDashboard({ showNotice, setNotice }) {
  const mockMode = isMockMode();
  const loadAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const exportAbortRef = useRef(null);
  const isMountedRef = useRef(true);
  const sessionEpochRef = useRef(0);

  const [currentAdmin, setCurrentAdmin] = useState(() => getAdminUser());
  const sessionKey = useMemo(() => getAdminSessionKey(currentAdmin), [currentAdmin]);
  const [dataSessionKey, setDataSessionKey] = useState(sessionKey);
  const activeSessionKeyRef = useRef(sessionKey);
  const hasFinanceOpsRole = checkFinanceOpsRole(currentAdmin);

  const [summary, setSummary] = useState(null);
  const [settlements, setSettlements] = useState([]);
  const [reconciliation, setReconciliation] = useState([]);
  const [reconciliationMeta, setReconciliationMeta] = useState({ ...DEFAULT_RECON_META });
  const [fees, setFees] = useState([]);
  const [taxes, setTaxes] = useState([]);
  const [categories, setCategories] = useState(() => (mockMode ? MOCK_FINANCE_CATEGORIES : []));
  const [sectionHealth, setSectionHealth] = useState({ ...EMPTY_HEALTH });
  const [loading, setLoading] = useState(() => hasFinanceOpsRole);
  const [loadStatus, setLoadStatus] = useState('idle');
  const [loadError, setLoadError] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [selectedBatchDetail, setSelectedBatchDetail] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);

  // Time Filter & Chart Granularity
  const [timeFilter, setTimeFilter] = useState(createInitialTimeFilter);
  const [chartGranularity, setChartGranularity] = useState('BATCH'); // BATCH | MONTH | YEAR

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      sessionEpochRef.current += 1;
      loadAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      exportAbortRef.current?.abort();
      exportAbortRef.current = null;
    };
  }, []);

  const clearDashboardState = useCallback(
    (nextStatus = 'idle', nextError = '', nextDataSessionKey = '') => {
      setSummary(null);
      setSettlements([]);
      setReconciliation([]);
      setReconciliationMeta({ ...DEFAULT_RECON_META });
      setFees([]);
      setTaxes([]);
      setCategories(mockMode ? MOCK_FINANCE_CATEGORIES : []);
      setSectionHealth({ ...EMPTY_HEALTH });
      setSelectedBatchDetail(null);
      setIsDetailModalOpen(false);
      setIsExporting(false);
      setLoading(false);
      setLoadStatus(nextStatus);
      setLoadError(nextError);
      setDataSessionKey(nextDataSessionKey);
    },
    [mockMode]
  );

  useEffect(() => {
    const syncAuthSession = (forceReset = false) => {
      const nextAdmin = getAdminUser();
      const nextKey = getAdminSessionKey(nextAdmin);
      if (forceReset || !nextAdmin || nextKey !== activeSessionKeyRef.current) {
        sessionEpochRef.current += 1;
        loadAbortRef.current?.abort();
        detailAbortRef.current?.abort();
        exportAbortRef.current?.abort();
        exportAbortRef.current = null;
        activeSessionKeyRef.current = nextKey;
        const canAccess = checkFinanceOpsRole(nextAdmin);
        clearDashboardState(
          nextAdmin && !canAccess ? 'forbidden' : 'idle',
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
  }, [clearDashboardState]);

  const loadDashboard = useCallback(async () => {
    loadAbortRef.current?.abort();
    const latestAdmin = getAdminUser();
    const reqSessionKey = getAdminSessionKey(latestAdmin);
    if (!checkFinanceOpsRole(latestAdmin)) {
      clearDashboardState(
        latestAdmin ? 'forbidden' : 'idle',
        latestAdmin ? FINANCE_OPS_FORBIDDEN_MESSAGE : '',
        reqSessionKey
      );
      return;
    }

    const controller = new AbortController();
    loadAbortRef.current = controller;
    const reqEpoch = sessionEpochRef.current;

    try {
      setDataSessionKey(reqSessionKey);
      setLoading(true);
      setLoadError('');

      const result = await loadAdminFinanceDashboardBundle({
        user: latestAdmin,
        api: adminFinanceApi,
        mockMode,
        mockCategories: MOCK_FINANCE_CATEGORIES,
        fetchCategories: ({ signal }) => apiClient.get('/categories', { signal }),
        signal: controller.signal,
        isStale: () => !isMountedRef.current || reqEpoch !== sessionEpochRef.current,
      });

      if (
        result.stale ||
        !isMountedRef.current ||
        controller.signal.aborted ||
        reqEpoch !== sessionEpochRef.current
      ) {
        return;
      }

      if (result.status === 'forbidden') {
        clearDashboardState('forbidden', result.errorMessage, reqSessionKey);
        return;
      }

      setDataSessionKey(reqSessionKey);
      setSummary(result.summary);
      setSettlements(result.settlements);
      setReconciliation(result.reconciliation);
      setReconciliationMeta(result.reconciliationMeta);
      setFees(result.fees);
      setTaxes(result.taxes);
      setCategories(result.categories);
      setSectionHealth(result.sectionHealth);
      setLoadStatus(result.status);
      setLoadError(result.errorMessage);
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        !controller.signal.aborted &&
        reqEpoch === sessionEpochRef.current
      ) {
        setLoadStatus('error');
        setLoadError(
          getSafeErrorMessage(err, 'Không thể tải dữ liệu Dashboard Tài chính. Vui lòng thử lại.')
        );
      }
    } finally {
      if (isMountedRef.current && loadAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [clearDashboardState, mockMode]);

  useEffect(() => {
    if (!hasFinanceOpsRole) return undefined;
    const timer = setTimeout(() => {
      loadDashboard();
    }, 0);
    return () => clearTimeout(timer);
  }, [hasFinanceOpsRole, loadDashboard]);

  const viewState = useMemo(
    () =>
      deriveAdminFinanceDashboardViewState({
        currentAdmin,
        hasFinanceOpsRole,
        dataSessionKey,
        activeSessionKey: sessionKey,
        summary,
        settlements,
        reconciliation,
        reconciliationMeta,
        fees,
        taxes,
        categories,
        sectionHealth,
        loading,
        loadStatus,
        loadError,
        isExporting,
        selectedBatchDetail,
        isDetailModalOpen,
      }),
    [
      currentAdmin,
      hasFinanceOpsRole,
      dataSessionKey,
      sessionKey,
      summary,
      settlements,
      reconciliation,
      reconciliationMeta,
      fees,
      taxes,
      categories,
      sectionHealth,
      loading,
      loadStatus,
      loadError,
      isExporting,
      selectedBatchDetail,
      isDetailModalOpen,
    ]
  );

  const availableYears = useMemo(
    () => getAvailableFinanceYears(viewState.settlements, viewState.reconciliation),
    [viewState.settlements, viewState.reconciliation]
  );

  const { items: filteredSettlements, window: timeWindow } = useMemo(
    () => filterSettlementsByTimeRange(viewState.settlements, timeFilter),
    [viewState.settlements, timeFilter]
  );

  const filteredReconciliation = useMemo(
    () => filterReconciliationByTimeRange(viewState.reconciliation, timeFilter),
    [viewState.reconciliation, timeFilter]
  );

  const kpiRatios = useMemo(
    () => computeFinanceKpiRatios(viewState.summary),
    [viewState.summary]
  );

  const allSettlementAnalytics = useMemo(
    () => aggregateSettlementAnalytics(viewState.settlements),
    [viewState.settlements]
  );

  const settlementAnalytics = useMemo(
    () => aggregateSettlementAnalytics(filteredSettlements),
    [filteredSettlements]
  );

  const chartSeries = useMemo(
    () => groupSettlementsByGranularity(settlementAnalytics.chronological, chartGranularity),
    [settlementAnalytics.chronological, chartGranularity]
  );

  const feeTaxSummary = useMemo(
    () =>
      summarizeFeeTaxRules({
        fees: viewState.fees,
        taxes: viewState.taxes,
        categories: viewState.categories,
      }),
    [viewState.fees, viewState.taxes, viewState.categories]
  );

  const reconMetrics = useMemo(
    () =>
      summarizeReconciliationMetrics(
        filteredReconciliation,
        timeFilter.mode === 'ALL'
          ? viewState.reconciliationMeta
          : {
              page: 1,
              size: filteredReconciliation.length,
              total: filteredReconciliation.length,
              total_pages: 1,
              mismatch_count: filteredReconciliation.filter((r) => !r.match).length,
            }
      ),
    [filteredReconciliation, timeFilter.mode, viewState.reconciliationMeta]
  );

  // Cảnh báo vận hành ưu tiên luôn quét trên toàn hệ thống để không bỏ sót sự cố
  const systemReconMetrics = useMemo(
    () => summarizeReconciliationMetrics(viewState.reconciliation, viewState.reconciliationMeta),
    [viewState.reconciliation, viewState.reconciliationMeta]
  );

  const actionableAlerts = useMemo(
    () =>
      buildActionableFinanceAlerts({
        summary: viewState.summary,
        settlementAnalytics: allSettlementAnalytics,
        reconMetrics: systemReconMetrics,
        feeTaxSummary,
      }),
    [viewState.summary, allSettlementAnalytics, systemReconMetrics, feeTaxSummary]
  );

  const statementSections = useMemo(
    () =>
      viewState.summary || viewState.settlements.length > 0 || viewState.reconciliation.length > 0
        ? buildDetailedFinancialStatement(
            viewState.summary,
            settlementAnalytics,
            reconMetrics,
            timeWindow.label
          )
        : [],
    [
      viewState.summary,
      viewState.settlements.length,
      viewState.reconciliation.length,
      settlementAnalytics,
      reconMetrics,
      timeWindow.label,
    ]
  );

  const handleChangeTimeMode = useCallback(
    (nextMode) => {
      setTimeFilter((prev) => {
        // Khi chuyển sang MONTH/QUARTER/YEAR mà năm hiện tại chưa có dữ liệu, ưu tiên chọn năm mới nhất có dữ liệu
        const defaultYear = availableYears.includes(prev.year)
          ? prev.year
          : availableYears[0] || new Date().getFullYear();
        return { ...prev, mode: nextMode, year: defaultYear };
      });
      if (nextMode === 'YEAR') {
        setChartGranularity('MONTH');
      } else if (nextMode === 'MONTH' || nextMode === 'DATE_RANGE') {
        setChartGranularity('BATCH');
      }
    },
    [availableYears]
  );

  const handleUpdateTimeFilter = useCallback((patch) => {
    setTimeFilter((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetTimeFilter = useCallback(() => {
    setTimeFilter((prev) => ({ ...prev, mode: 'ALL' }));
  }, []);

  const handleExport = useCallback(async () => {
    if (!checkFinanceOpsRole(getAdminUser())) {
      showNotice?.({ type: 'error', text: FINANCE_OPS_FORBIDDEN_MESSAGE }, 5000);
      return;
    }
    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;
    const reqEpoch = sessionEpochRef.current;
    const today = new Date().toISOString().slice(0, 10);

    try {
      setIsExporting(true);
      setNotice?.(null);
      const result = await runFinanceExport({
        getCurrentUser: getAdminUser,
        api: adminFinanceApi,
        exportParams: { format: 'csv' },
        isMock: mockMode,
        signal: controller.signal,
        isStale: () =>
          !isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current,
        openExternal: (url) => {
          window.open(url, '_blank', 'noopener,noreferrer');
        },
        downloadBlob: (downloaded) =>
          triggerBlobDownload(downloaded, `dashboard-tai-chinh-${today}.csv`),
      });
      if (
        result.status === 'stale' ||
        !isMountedRef.current ||
        controller.signal.aborted ||
        reqEpoch !== sessionEpochRef.current
      ) {
        return;
      }
      if (result.status === 'forbidden') {
        showNotice?.({ type: 'error', text: result.errorMessage }, 5000);
        return;
      }
      showNotice?.(
        { type: 'success', text: 'Đã tải xuống báo cáo tổng hợp tài chính toàn sàn.' },
        4000
      );
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        !controller.signal.aborted &&
        reqEpoch === sessionEpochRef.current
      ) {
        showNotice?.(
          {
            type: 'error',
            text: getSafeErrorMessage(err, 'Không thể xuất báo cáo tài chính lúc này. Vui lòng thử lại.'),
          },
          5000
        );
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
        if (isMountedRef.current && reqEpoch === sessionEpochRef.current) {
          setIsExporting(false);
        }
      }
    }
  }, [mockMode, setNotice, showNotice]);

  const handleViewBatchDetail = useCallback(
    async (batchId) => {
      if (!checkFinanceOpsRole(getAdminUser())) {
        showNotice?.({ type: 'error', text: FINANCE_OPS_FORBIDDEN_MESSAGE }, 5000);
        return;
      }
      if (!batchId) return;
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const reqEpoch = sessionEpochRef.current;

      try {
        const res = await adminFinanceApi.getSettlementDetail(batchId, {
          signal: controller.signal,
        });
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          reqEpoch !== sessionEpochRef.current
        ) {
          return;
        }
        const detail = normalizeSettlementDetail(unwrapApiResponse(res));
        if (detail) {
          setSelectedBatchDetail(detail);
          setIsDetailModalOpen(true);
        } else {
          showNotice?.({ type: 'error', text: 'Không tìm thấy chi tiết đợt quyết toán.' }, 4000);
        }
      } catch (err) {
        if (
          !isCancellation(err) &&
          isMountedRef.current &&
          !controller.signal.aborted &&
          reqEpoch === sessionEpochRef.current
        ) {
          showNotice?.(
            {
              type: 'error',
              text: getSafeErrorMessage(
                err,
                'Không thể tải chi tiết đợt quyết toán. Vui lòng thử lại.'
              ),
            },
            5000
          );
        }
      }
    },
    [showNotice]
  );

  return {
    hasFinanceOpsRole,
    summary: viewState.summary,
    reconciliation: filteredReconciliation,
    sectionHealth: viewState.sectionHealth,
    loading: viewState.loading,
    loadStatus: viewState.loadStatus,
    loadError: viewState.loadError,
    isExporting: viewState.isExporting,
    selectedBatchDetail: viewState.selectedBatchDetail,
    isDetailModalOpen: viewState.isDetailModalOpen,
    setIsDetailModalOpen,
    timeFilter,
    timeWindow,
    availableYears,
    chartGranularity,
    setChartGranularity,
    handleChangeTimeMode,
    handleUpdateTimeFilter,
    handleResetTimeFilter,
    kpiRatios,
    settlementAnalytics,
    chartSeries,
    feeTaxSummary,
    reconMetrics,
    actionableAlerts,
    statementSections,
    loadDashboard,
    handleExport,
    handleViewBatchDetail,
  };
}

export default useAdminFinanceDashboard;
