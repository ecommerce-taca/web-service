import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { adminFinanceApi } from '../../../services/admin-finance.api';
import { getAdminUser } from '../../../services/admin-auth.api';
import { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  evaluateAdminFinanceSettledResults,
  normalizeSettlementDetail,
} from '../utils/adminFinanceState';

export function useAdminFinance({ showNotice, setNotice }) {
  const loadAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      loadAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);
  const [summary, setSummary] = useState(null);
  const [reconciliation, setReconciliation] = useState([]);
  const [reconPage, setReconPage] = useState(1);
  const [reconMeta, setReconMeta] = useState({
    page: 1,
    size: 20,
    total: 0,
    total_pages: 1,
    mismatch_count: 0,
  });
  const [settlements, setSettlements] = useState([]);
  const [selectedBatchDetail, setSelectedBatchDetail] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState('xlsx');
  const [loadError, setLoadError] = useState('');
  const [loadStatus, setLoadStatus] = useState('idle');
  const [retryBatchId, setRetryBatchId] = useState(null);
  const [isRetryMfaOpen, setIsRetryMfaOpen] = useState(false);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [selectedPaymentForRefund, setSelectedPaymentForRefund] = useState(null);

  const currentAdmin = getAdminUser();
  const hasFinanceOpsRole =
    isMockMode() ||
    Boolean(Array.isArray(currentAdmin?.roles) && currentAdmin.roles.includes('FINANCE_OPS'));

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
  const [loadingSummary, setLoadingSummary] = useState(false);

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

  const reconAbortRef = useRef(null);
  const reconPageRef = useRef(reconPage);
  const hasInitialLoadedRef = useRef(false);

  useEffect(() => {
    reconPageRef.current = reconPage;
  }, [reconPage]);

  const loadData = useCallback(
    async (customParams = null) => {
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      const currentReconPage = reconPageRef.current;

      try {
        setLoadingSummary(true);
        setLoadError('');
        const summaryParams = customParams || { from: fromDate, to: toDate };
        const [sumRes, reconRes, setRes] = await Promise.allSettled([
          adminFinanceApi.getFinanceSummary(summaryParams, { signal: controller.signal }),
          adminFinanceApi.getPaymentReconciliation(
            { page: currentReconPage, size: 20 },
            { signal: controller.signal }
          ),
          adminFinanceApi.getSettlements(undefined, { signal: controller.signal }),
        ]);
        if (!isMountedRef.current || controller.signal.aborted) return;

        const evaluated = evaluateAdminFinanceSettledResults({
          sumRes,
          reconRes,
          setRes,
          reconPage: currentReconPage,
        });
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
        if (!isCancellation(err) && isMountedRef.current && !controller.signal.aborted) {
          setLoadStatus('error');
          setLoadError(getSafeErrorMessage(err, 'Không thể tải dữ liệu tài chính. Vui lòng thử lại.'));
        }
      } finally {
        if (isMountedRef.current && loadAbortRef.current === controller) {
          setLoadingSummary(false);
        }
      }
    },
    [fromDate, toDate]
  );

  useEffect(() => {
    if (!hasInitialLoadedRef.current) return undefined;
    reconAbortRef.current?.abort();
    const controller = new AbortController();
    reconAbortRef.current = controller;

    adminFinanceApi
      .getPaymentReconciliation({ page: reconPage, size: 20 }, { signal: controller.signal })
      .then((res) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        const rows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
        const meta = res?.meta || {};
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
  }, [reconPage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const filteredSettlements = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return settlements.filter((b) => {
      if (batchStatusFilter !== 'ALL' && b.status !== batchStatusFilter) return false;
      if (q) {
        const hay = `${b.id || b.batch_id || ''} ${b.period || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [settlements, batchSearch, batchStatusFilter]);

  const filteredReconciliation = useMemo(() => {
    const q = reconSearch.trim().toLowerCase();
    return reconciliation.filter((r) => {
      if (reconMatchFilter === 'MATCHED' && !r.match) return false;
      if (reconMatchFilter === 'MISMATCH' && r.match) return false;
      if (q) {
        const hay = `${r.payment_id || ''} ${r.provider || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reconciliation, reconSearch, reconMatchFilter]);

  const reconMatchedCount = useMemo(
    () => reconciliation.filter((r) => r.match).length,
    [reconciliation]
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
    try {
      setIsExporting(true);
      setNotice(null);
      const res = await adminFinanceApi.exportFinanceSummary({
        from: fromDate,
        to: toDate,
        format: exportFormat,
      });
      const payload = unwrapApiResponse(res);
      const url = payload?.download_url || payload?.export_url;
      if (!url) {
        throw new Error('EXPORT_URL_MISSING');
      }

      if (isMockMode() || /^https?:\/\//i.test(url)) {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        const downloaded = await adminFinanceApi.downloadFinanceExport(url);
        if (downloaded?.externalUrl) {
          window.open(downloaded.externalUrl, '_blank', 'noopener,noreferrer');
        } else if (downloaded?.blob) {
          const blobUrl = URL.createObjectURL(downloaded.blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = downloaded.filename || `bao-cao-tai-chinh-${today}.csv`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        }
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
      if (!isCancellation(err)) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể xuất báo cáo tài chính lúc này. Vui lòng thử lại.'),
        }, 5000);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleViewBatchDetail = async (batchId) => {
    if (!batchId) {
      showNotice({ type: 'error', text: 'Mã đợt quyết toán không hợp lệ.' }, 4000);
      return;
    }
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    try {
      const res = await adminFinanceApi.getSettlementDetail(batchId, { signal: controller.signal });
      if (!isMountedRef.current || controller.signal.aborted) return;
      const detail = normalizeSettlementDetail(unwrapApiResponse(res));
      if (detail) {
        setSelectedBatchDetail(detail);
        setIsDetailModalOpen(true);
      } else {
        showNotice({ type: 'error', text: 'Không tìm thấy chi tiết đợt quyết toán.' }, 4000);
      }
    } catch (err) {
      if (!isCancellation(err) && isMountedRef.current && !controller.signal.aborted) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể tải chi tiết đợt quyết toán. Vui lòng thử lại.'),
        }, 5000);
      }
    }
  };

  const handleOpenRetryMfa = (batchId) => {
    if (!batchId) return;
    setRetryBatchId(batchId);
    setIsRetryMfaOpen(true);
  };

  const handleConfirmRetrySettlement = async (stepUpToken) => {
    if (!retryBatchId) return;
    try {
      await adminFinanceApi.retrySettlement(retryBatchId, stepUpToken);
      showNotice(
        { type: 'success', text: `Đã gửi yêu cầu xử lý lại lô quyết toán #${retryBatchId}.` },
        4000
      );
      loadData();
      if (isDetailModalOpen) setIsDetailModalOpen(false);
    } catch (err) {
      if (!isCancellation(err)) {
        showNotice({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể thử lại lô quyết toán. Vui lòng kiểm tra mã 2FA.'),
        }, 5000);
      }
    } finally {
      setRetryBatchId(null);
      setIsRetryMfaOpen(false);
    }
  };

  return {
    summary,
    reconciliation,
    reconPage,
    setReconPage,
    reconMeta,
    settlements,
    hasFinanceOpsRole,
    selectedBatchDetail,
    isDetailModalOpen,
    setIsDetailModalOpen,
    isExporting,
    exportFormat,
    setExportFormat,
    loadError,
    loadStatus,
    retryBatchId,
    setRetryBatchId,
    isRetryMfaOpen,
    setIsRetryMfaOpen,
    isRefundModalOpen,
    setIsRefundModalOpen,
    selectedPaymentForRefund,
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
    loadingSummary,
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
