import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { getSellerOrders, getSellerOrderStatusCounts } from '../services/seller-order.api';

const RECONCILING_STORAGE_KEY = 'taca_seller_reconciling_orders';

const readStoredReconcilingIds = () => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(RECONCILING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const saveStoredReconcilingIds = (map) => {
  if (typeof window === 'undefined') return;
  try {
    if (!map || Object.keys(map).length === 0) {
      window.sessionStorage.removeItem(RECONCILING_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(RECONCILING_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage quota errors
  }
};

export function useSellerOrders({ initialTab }) {
  const [ordersData, setOrdersData] = useState({
    metrics: [],
    items: [],
    total: 0,
    page: 1,
    size: 20,
    total_pages: 1,
  });
  const [statusCounts, setStatusCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reconcilingIds, setReconcilingIds] = useState(readStoredReconcilingIds);
  const [selectedIds, setSelectedIds] = useState([]);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const statusCountsLoadedRef = useRef(false);
  const fetchAbortRef = useRef(null);
  const isMountedRef = useRef(true);

  const fetchOrders = useCallback(async ({ refreshCounts = false } = {}) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const shouldFetchCounts = refreshCounts || !statusCountsLoadedRef.current;
      const listPromise = getSellerOrders({
        status: activeTab,
        page,
        size,
        signal: controller.signal,
      });
      const countsPromise = shouldFetchCounts
        ? getSellerOrderStatusCounts(undefined, { signal: controller.signal })
        : Promise.resolve(null);

      const [listData, countsData] = await Promise.all([listPromise, countsPromise]);
      if (!isMountedRef.current || controller.signal.aborted) return;

      setOrdersData(listData);
      if (countsData) {
        statusCountsLoadedRef.current = true;
        setStatusCounts(countsData);
      }
      setSelectedIds([]);
      setReconcilingIds((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        let changed = false;
        const next = { ...prev };
        for (const item of listData.items || []) {
          const shipStatus = String(item.shipmentStatus || item.shipment?.status || '').toUpperCase();
          const hasTerminalError = Boolean(item.shipment?.create_error || item.shipmentCreateError);
          if (
            item.status === 'SHIPPED' ||
            item.status === 'DELIVERED' ||
            item.status === 'CANCELLED' ||
            hasTerminalError ||
            shipStatus === 'FAILED' ||
            shipStatus === 'CANCELLED' ||
            shipStatus === 'NOT_CREATED'
          ) {
            if (next[item.id]) {
              delete next[item.id];
              changed = true;
            }
          }
        }
        return changed ? next : prev;
      });
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      setError(getSafeErrorMessage(err, 'Không thể tải danh sách đơn hàng. Vui lòng thử lại.'));
    } finally {
      if (isMountedRef.current && fetchAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [activeTab, page, size]);

  useEffect(() => {
    saveStoredReconcilingIds(reconcilingIds);
  }, [reconcilingIds]);

  useEffect(() => {
    const handleLogout = () => {
      setReconcilingIds({});
      saveStoredReconcilingIds({});
    };
    window.addEventListener('auth:logout', handleLogout);
    return () => window.removeEventListener('auth:logout', handleLogout);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const timer = setTimeout(() => {
      fetchOrders({ refreshCounts: false });
    }, 100);
    return () => {
      isMountedRef.current = false;
      clearTimeout(timer);
      fetchAbortRef.current?.abort();
    };
  }, [fetchOrders]);

  const summaryCards = useMemo(() => {
    const counts = statusCounts || {};
    return [
      {
        id: 'CONFIRMED',
        label: 'CHỜ XÁC NHẬN',
        value: counts.CONFIRMED !== null && counts.CONFIRMED !== undefined ? String(counts.CONFIRMED) : '—',
        trend: 'Cần xác nhận xử lý',
        isWarning: (counts.CONFIRMED || 0) > 0,
      },
      {
        id: 'PROCESSING',
        label: 'ĐANG CHUẨN BỊ HÀNG',
        value: counts.PROCESSING !== null && counts.PROCESSING !== undefined ? String(counts.PROCESSING) : '—',
        trend: 'Sẵn sàng bàn giao vận chuyển',
        isPositive: false,
      },
      {
        id: 'SHIPPED',
        label: 'ĐANG GIAO HÀNG',
        value: counts.SHIPPED !== null && counts.SHIPPED !== undefined ? String(counts.SHIPPED) : '—',
        trend: 'Đang vận chuyển qua đối tác',
        isPositive: true,
      },
      {
        id: 'DELIVERED',
        label: 'ĐÃ GIAO THÀNH CÔNG',
        value: counts.DELIVERED !== null && counts.DELIVERED !== undefined ? String(counts.DELIVERED) : '—',
        trend: 'Tổng đơn hoàn tất',
        isPositive: true,
      },
    ];
  }, [statusCounts]);

  return {
    ordersData,
    setOrdersData,
    statusCounts,
    loading,
    error,
    reconcilingIds,
    setReconcilingIds,
    selectedIds,
    setSelectedIds,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    sort,
    setSort,
    page,
    setPage,
    size,
    setSize,
    fetchOrders,
    summaryCards,
  };
}

export default useSellerOrders;
