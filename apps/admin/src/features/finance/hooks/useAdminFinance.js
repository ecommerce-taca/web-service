import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import {
  getAdminUser,
  hasFinanceOpsRole as checkFinanceOpsRole,
  getAdminSessionKey,
} from '../../../services/admin-auth.api';
import { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  DEFAULT_RECON_META,
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  deriveAdminFinanceViewState,
  loadAdminFinanceBundle,
  runFinanceExport,
  normalizeSettlementDetail,
} from '../utils/adminFinanceState';

export function useAdminFinance({ showNotice, setNotice }) {
  const loadAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const reconAbortRef = useRef(null);
  const exportAbortRef = useRef(null);
  const isMountedRef = useRef(true);
  const sessionEpochRef = useRef(0);
  const hasInitialLoadedRef = useRef(false);

  const [currentAdmin, setCurrentAdmin] = useState(() => getAdminUser());
  const sessionKey = useMemo(() => getAdminSessionKey(currentAdmin), [currentAdmin]);
  const [dataSessionKey, setDataSessionKey] = useState(sessionKey);
  const activeSessionKeyRef = useRef(sessionKey);
  const hasFinanceOpsRole = checkFinanceOpsRole(currentAdmin);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      sessionEpochRef.current += 1;
      loadAbortRef.current?.abort();
      reconAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      exportAbortRef.current?.abort();
      exportAbortRef.current = null;
    };
  }, []);
  const [summary, setSummary] = useState(null);
  const [reconciliation, setReconciliation] = useState([]);
  const [reconPage, setReconPage] = useState(1);
  const [reconMeta, setReconMeta] = useState({ ...DEFAULT_RECON_META });
  const [settlements, setSettlements] = useState([]);
  const [selectedBatchDetail, setSelectedBatchDetail] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState('xlsx');
  const [loadError, setLoadError] = useState('');
  const [loadStatus, setLoadStatus] = useState('idle');
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [retryBatchId, setRetryBatchId] = useState(null);
  const [isRetryMfaOpen, setIsRetryMfaOpen] = useState(false);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [selectedPaymentForRefund, setSelectedPaymentForRefund] = useState(null);

  const clearFinanceState = useCallback((nextStatus = 'idle', nextError = '', nextDataSessionKey = '') => {
    hasInitialLoadedRef.current = false;
    setSummary(null);
    setReconciliation([]);
    setReconPage(1);
    setReconMeta({ ...DEFAULT_RECON_META });
    setSettlements([]);
    setSelectedBatchDetail(null);
    setIsDetailModalOpen(false);
    setIsExporting(false);
    setRetryBatchId(null);
    setIsRetryMfaOpen(false);
    setIsRefundModalOpen(false);
    setSelectedPaymentForRefund(null);
    setLoadingSummary(false);
    setLoadStatus(nextStatus);
    setLoadError(nextError);
    setDataSessionKey(nextDataSessionKey);
  }, []);

  useEffect(() => {
    const syncAuthSession = (forceReset = false) => {
      const nextAdmin = getAdminUser();
      const nextKey = getAdminSessionKey(nextAdmin);
      if (forceReset || !nextAdmin || nextKey !== activeSessionKeyRef.current) {
        sessionEpochRef.current += 1;
        loadAbortRef.current?.abort();
        reconAbortRef.current?.abort();
        detailAbortRef.current?.abort();
        exportAbortRef.current?.abort();
        exportAbortRef.current = null;
        activeSessionKeyRef.current = nextKey;
        const canAccess = checkFinanceOpsRole(nextAdmin);
        clearFinanceState(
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
  }, [clearFinanceState]);

  // Filters for Settlement Batches & VNPAY Reconciliation
  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatusFilter, setBatchStatusFilter] = useState('ALL');
  const [reconSearch, setReconSearch] = useState('');
  const [reconMatchFilter, setReconMatchFilter] = useState('ALL');

  const today = new Date().toISOString().slice(0, 10);

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  const getPresetRange = useCallback((preset) => {
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    let from = to;
    if (preset === '7d') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      from = d.toISOString().slice(0, 10);
    } else if (preset === '30d') {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      from = d.toISOString().slice(0, 10);
    } else if (preset === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      from = d.toISOString().slice(0, 10);
    }
    return { from, to };
  }, []);

  const isPresetActive = useCallback(
    (presetKey) => {
      const { from, to } = getPresetRange(presetKey);
      return fromDate === from && toDate === to;
    },
    [fromDate, toDate, getPresetRange]
  );

  const reconPageRef = useRef(reconPage);

  useEffect(() => {
    reconPageRef.current = reconPage;
  }, [reconPage]);

  const loadData = useCallback(
    async (customParams = null) => {
      loadAbortRef.current?.abort();
      reconAbortRef.current?.abort();
      const latestAdmin = getAdminUser();
      if (!checkFinanceOpsRole(latestAdmin)) {
        clearFinanceState('forbidden', latestAdmin ? FINANCE_OPS_FORBIDDEN_MESSAGE : '');
        return;
      }

      const controller = new AbortController();
      loadAbortRef.current = controller;
      const reqEpoch = sessionEpochRef.current;
      const reqSessionKey = getAdminSessionKey(latestAdmin);
      const currentReconPage = reconPageRef.current;

      try {
        setDataSessionKey(reqSessionKey);
        setLoadingSummary(true);
        setLoadError('');
        const summaryParams = customParams || { from: fromDate, to: toDate };
        const evaluated = await loadAdminFinanceBundle({
          user: latestAdmin,
          api: adminFinanceApi,
          summaryParams,
          reconPage: currentReconPage,
          signal: controller.signal,
          isStale: () => !isMountedRef.current || reqEpoch !== sessionEpochRef.current,
        });
        if (evaluated.stale || !isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current) {
          return;
        }
        if (evaluated.status === 'forbidden') {
          clearFinanceState('forbidden', evaluated.errorMessage, reqSessionKey);
          return;
        }

        setDataSessionKey(reqSessionKey);
        if (evaluated.summary !== undefined) {
          setSummary(evaluated.summary);
        }
        if (evaluated.reconciliation !== undefined) {
          setReconciliation(evaluated.reconciliation);
        }
        if (evaluated.reconciliationMeta !== undefined) {
          setReconMeta(evaluated.reconciliationMeta);
        }
        if (evaluated.settlements !== undefined) {
          setSettlements(evaluated.settlements);
        }

        hasInitialLoadedRef.current = true;
        setLoadStatus(evaluated.status);
        setLoadError(evaluated.errorMessage);
      } catch (err) {
        if (
          !isCancellation(err) &&
          isMountedRef.current &&
          !controller.signal.aborted &&
          reqEpoch === sessionEpochRef.current
        ) {
          setLoadStatus('error');
          setLoadError(getSafeErrorMessage(err, 'Không thể tải dữ liệu tài chính. Vui lòng thử lại.'));
        }
      } finally {
        if (isMountedRef.current && loadAbortRef.current === controller) {
          setLoadingSummary(false);
        }
      }
    },
    [fromDate, toDate, clearFinanceState]
  );

  useEffect(() => {
    if (!hasFinanceOpsRole || !hasInitialLoadedRef.current) return undefined;
    reconAbortRef.current?.abort();
    const controller = new AbortController();
    reconAbortRef.current = controller;
    const reqEpoch = sessionEpochRef.current;
    const reqSessionKey = activeSessionKeyRef.current;

    adminFinanceApi
      .getPaymentReconciliation({ page: reconPage, size: 20 }, { signal: controller.signal })
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current) return;
        const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
        const meta = res?.meta || {};
        setDataSessionKey(reqSessionKey);
        setReconciliation(rows);
        setReconMeta({
          page: Number(meta.page ?? reconPage) || 1,
          size: Number(meta.size ?? 20) || 20,
          total: Number(meta.total ?? rows.length) || 0,
          total_pages: Number(meta.total_pages ?? 1) || 1,
        });
      })
      .catch(() => {});

    return () => controller.abort();
  }, [reconPage, hasFinanceOpsRole]);

  useEffect(() => {
    if (!hasFinanceOpsRole) {
      hasInitialLoadedRef.current = false;
      return undefined;
    }
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData, hasFinanceOpsRole]);

  const viewState = useMemo(
    () =>
      deriveAdminFinanceViewState({
        currentAdmin,
        hasFinanceOpsRole,
        summary,
        reconciliation,
        reconMeta,
        settlements,
        selectedBatchDetail,
        isDetailModalOpen,
        isExporting,
        retryBatchId,
        isRetryMfaOpen,
        isRefundModalOpen,
        selectedPaymentForRefund,
        loadingSummary,
        loadStatus,
        loadError,
        dataSessionKey,
        activeSessionKey: sessionKey,
      }),
    [
      currentAdmin,
      hasFinanceOpsRole,
      summary,
      reconciliation,
      reconMeta,
      settlements,
      selectedBatchDetail,
      isDetailModalOpen,
      isExporting,
      retryBatchId,
      isRetryMfaOpen,
      isRefundModalOpen,
      selectedPaymentForRefund,
      loadingSummary,
      loadStatus,
      loadError,
      dataSessionKey,
      sessionKey,
    ]
  );

  const filteredSettlements = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return viewState.settlements.filter((b) => {
      if (batchStatusFilter !== 'ALL' && b.status !== batchStatusFilter) return false;
      if (q) {
        const hay = `${b.id || b.batch_id || ''} ${b.period || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [viewState.settlements, batchSearch, batchStatusFilter]);

  const filteredReconciliation = useMemo(() => {
    const q = reconSearch.trim().toLowerCase();
    return viewState.reconciliation.filter((r) => {
      if (reconMatchFilter === 'MATCHED' && !r.match) return false;
      if (reconMatchFilter === 'MISMATCH' && r.match) return false;
      if (q) {
        const hay = `${r.payment_id || ''} ${r.provider || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [viewState.reconciliation, reconSearch, reconMatchFilter]);

  const reconMatchedCount = useMemo(
    () => viewState.reconciliation.filter((r) => r.match).length,
    [viewState.reconciliation]
  );

  const handleFromDateChange = (val) => {
    const nextFrom = val > today ? today : val;
    setFromDate(nextFrom);
    if (toDate && nextFrom > toDate) {
      setToDate(nextFrom);
    }
  };

  const handleToDateChange = (val) => {
    const nextTo = val > today ? today : val;
    setToDate(nextTo);
    if (fromDate && nextTo < fromDate) {
      setFromDate(nextTo);
    }
  };

  const handleSelectPreset = (presetKey) => {
    const { from, to } = getPresetRange(presetKey);
    if (from === fromDate && to === toDate) {
      loadData({ from, to });
      return;
    }
    setFromDate(from);
    setToDate(to);
  };

  const handleFilter = (e) => {
    e.preventDefault();
    const validTo = toDate > today ? today : toDate;
    const validFrom = fromDate > validTo ? validTo : fromDate;
    if (validTo === toDate && validFrom === fromDate) {
      loadData({ from: validFrom, to: validTo });
      return;
    }
    setToDate(validTo);
    setFromDate(validFrom);
  };

  const handleResetFilter = () => {
    const { from, to } = getPresetRange('30d');
    if (from === fromDate && to === toDate) {
      loadData({ from, to });
      return;
    }
    setFromDate(from);
    setToDate(to);
  };

  const handleExport = async () => {
    if (!checkFinanceOpsRole(getAdminUser())) {
      showNotice({ type: 'error', text: FINANCE_OPS_FORBIDDEN_MESSAGE }, 5000);
      return;
    }
    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;
    const reqEpoch = sessionEpochRef.current;
    try {
      setIsExporting(true);
      setNotice(null);
      const result = await runFinanceExport({
        getCurrentUser: getAdminUser,
        api: adminFinanceApi,
        exportParams: {
          from: fromDate,
          to: toDate,
          format: exportFormat,
        },
        isMock: isMockMode(),
        signal: controller.signal,
        isStale: () => !isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current,
        openExternal: (url) => {
          window.open(url, '_blank', 'noopener,noreferrer');
        },
        downloadBlob: (downloaded) => {
          const blobUrl = URL.createObjectURL(downloaded.blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = downloaded.filename || `bao-cao-tai-chinh-${today}.csv`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        },
      });
      if (result.status === 'stale' || !isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current) {
        return;
      }
      if (result.status === 'forbidden') {
        showNotice({ type: 'error', text: result.errorMessage }, 5000);
        return;
      }

      showNotice(
        {
          type: 'success',
          text: isMockMode()
            ? `Đã xuất báo cáo tài chính (.${exportFormat}).`
            : 'Đã tải xuống tệp báo cáo tài chính toàn sàn.',
        },
        4000
      );
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        !controller.signal.aborted &&
        reqEpoch === sessionEpochRef.current
      ) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể xuất báo cáo tài chính lúc này. Vui lòng thử lại.'),
        }, 5000);
      }
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
        if (isMountedRef.current && reqEpoch === sessionEpochRef.current) {
          setIsExporting(false);
        }
      }
    }
  };

  const handleViewBatchDetail = async (batchId) => {
    if (!checkFinanceOpsRole(getAdminUser())) {
      showNotice({ type: 'error', text: FINANCE_OPS_FORBIDDEN_MESSAGE }, 5000);
      return;
    }
    if (!batchId) {
      showNotice({ type: 'error', text: 'Mã đợt quyết toán không hợp lệ.' }, 4000);
      return;
    }
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqEpoch = sessionEpochRef.current;
    try {
      const res = await adminFinanceApi.getSettlementDetail(batchId, { signal: controller.signal });
      if (!isMountedRef.current || controller.signal.aborted || reqEpoch !== sessionEpochRef.current) return;
      const detail = normalizeSettlementDetail(unwrapApiResponse(res));
      if (detail) {
        setSelectedBatchDetail(detail);
        setIsDetailModalOpen(true);
      } else {
        showNotice({ type: 'error', text: 'Không tìm thấy chi tiết đợt quyết toán.' }, 4000);
      }
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        !controller.signal.aborted &&
        reqEpoch === sessionEpochRef.current
      ) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể tải chi tiết đợt quyết toán. Vui lòng thử lại.'),
        }, 5000);
      }
    }
  };

  const handleOpenRetryMfa = (batchId) => {
    if (!checkFinanceOpsRole(getAdminUser()) || !batchId) return;
    setRetryBatchId(batchId);
    setIsRetryMfaOpen(true);
  };

  const handleConfirmRetrySettlement = async (stepUpToken) => {
    const latestAdmin = getAdminUser();
    if (!checkFinanceOpsRole(latestAdmin) || !retryBatchId) {
      setRetryBatchId(null);
      setIsRetryMfaOpen(false);
      return;
    }
    if (getAdminSessionKey(latestAdmin) !== activeSessionKeyRef.current) {
      setRetryBatchId(null);
      setIsRetryMfaOpen(false);
      return;
    }
    const reqEpoch = sessionEpochRef.current;
    const reqSessionKey = activeSessionKeyRef.current;
    try {
      await adminFinanceApi.retrySettlement(retryBatchId, stepUpToken);
      if (
        !isMountedRef.current ||
        reqEpoch !== sessionEpochRef.current ||
        !checkFinanceOpsRole(getAdminUser()) ||
        getAdminSessionKey(getAdminUser()) !== reqSessionKey
      ) {
        return;
      }
      showNotice(
        { type: 'success', text: `Đã gửi yêu cầu xử lý lại lô quyết toán #${retryBatchId}.` },
        4000
      );
      loadData();
      if (isDetailModalOpen) setIsDetailModalOpen(false);
    } catch (err) {
      if (
        !isCancellation(err) &&
        isMountedRef.current &&
        reqEpoch === sessionEpochRef.current &&
        getAdminSessionKey(getAdminUser()) === reqSessionKey
      ) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể thử lại lô quyết toán. Vui lòng kiểm tra mã 2FA.'),
        }, 5000);
      }
    } finally {
      if (isMountedRef.current && reqEpoch === sessionEpochRef.current) {
        setRetryBatchId(null);
        setIsRetryMfaOpen(false);
      }
    }
  };

  return {
    summary: viewState.summary,
    reconciliation: viewState.reconciliation,
    reconPage,
    setReconPage,
    reconMeta: viewState.reconMeta,
    settlements: viewState.settlements,
    hasFinanceOpsRole,
    selectedBatchDetail: viewState.selectedBatchDetail,
    isDetailModalOpen: viewState.isDetailModalOpen,
    setIsDetailModalOpen,
    isExporting: viewState.isExporting,
    exportFormat,
    setExportFormat,
    loadError: viewState.loadError,
    loadStatus: viewState.loadStatus,
    retryBatchId: viewState.retryBatchId,
    setRetryBatchId,
    isRetryMfaOpen: viewState.isRetryMfaOpen,
    setIsRetryMfaOpen,
    isRefundModalOpen: viewState.isRefundModalOpen,
    setIsRefundModalOpen,
    selectedPaymentForRefund: viewState.selectedPaymentForRefund,
    setSelectedPaymentForRefund,
    batchSearch,
    setBatchSearch,
    batchStatusFilter,
    setBatchStatusFilter,
    reconSearch,
    setReconSearch,
    reconMatchFilter,
    setReconMatchFilter,
    today,
    fromDate,
    toDate,
    loadingSummary: viewState.loadingSummary,
    isPresetActive,
    loadData,
    filteredSettlements,
    filteredReconciliation,
    reconMatchedCount,
    handleFromDateChange,
    handleToDateChange,
    handleSelectPreset,
    handleFilter,
    handleResetFilter,
    handleExport,
    handleViewBatchDetail,
    handleOpenRetryMfa,
    handleConfirmRetrySettlement,
  };
}

export default useAdminFinance;
