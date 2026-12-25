import { useState, useEffect, useMemo } from 'react';
import { getAuditLogs, getKycQueue } from '../../../services/admin-kyc.api';
import adminCatalogApi from '../../../services/admin-catalog.api';
import { canAccessAdminPath, canReadSystemAuditLogs, getAdminUser } from '../../../services/admin-auth.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  DEFAULT_CATALOG_LOGS,
  DEFAULT_DEMO_LOGS,
  INITIAL_MOCK_TARGET_DIRECTORY,
  buildAuditCsvContent,
  formatActionLabel,
  isRiskyLog,
  isUuidString,
  normalizeCatalogAuditLog,
  normalizeSystemAuditLog,
} from '../utils/auditLog.adapter';

export function useAdminAuditLogs() {
  const adminUser = useMemo(() => getAdminUser(), []);
  const canViewCatalogAudit = useMemo(
    () => isMockMode() || canAccessAdminPath(adminUser, '/products'),
    [adminUser]
  );
  const canViewSystemAudit = useMemo(
    () => isMockMode() || canReadSystemAuditLogs(adminUser),
    [adminUser]
  );
  const [scope, setScope] = useState(() => (canViewCatalogAudit ? 'CATALOG' : 'SYSTEM')); // 'CATALOG' | 'SYSTEM'
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [actorIdFilter, setActorIdFilter] = useState('');
  const [targetIdFilter, setTargetIdFilter] = useState('');
  const [debouncedActorId, setDebouncedActorId] = useState('');
  const [debouncedTargetId, setDebouncedTargetId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [selectedLog, setSelectedLog] = useState(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [targetDirectory, setTargetDirectory] = useState(() =>
    isMockMode() ? INITIAL_MOCK_TARGET_DIRECTORY : {}
  );

  useEffect(() => {
    const nextActor = actorIdFilter.trim();
    const nextTarget = targetIdFilter.trim();
    const timer = setTimeout(() => {
      setDebouncedActorId((prev) => {
        if (prev !== nextActor) setPage(1);
        return nextActor;
      });
      setDebouncedTargetId((prev) => {
        if (prev !== nextTarget) setPage(1);
        return nextTarget;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [actorIdFilter, targetIdFilter]);

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const canProducts = canAccessAdminPath(adminUser, '/products');
    const canCategories = canAccessAdminPath(adminUser, '/categories');
    const canKyc = canAccessAdminPath(adminUser, '/shops/kyc');

    Promise.allSettled([
      canProducts
        ? adminCatalogApi.getAdminProducts({ page: 1, size: 100 }, { signal: controller.signal })
        : Promise.resolve(null),
      canCategories
        ? adminCatalogApi.getAdminCategories({ page: 1, size: 100 }, { signal: controller.signal })
        : Promise.resolve(null),
      canKyc
        ? getKycQueue({ status: 'ALL', size: 100 }, { signal: controller.signal })
        : Promise.resolve(null),
    ]).then(([prodRes, catRes, kycRes]) => {
      if (!isMounted || controller.signal.aborted) return;
      const next = {};
      if (prodRes.status === 'fulfilled' && Array.isArray(prodRes.value?.data)) {
        prodRes.value.data.forEach((p) => {
          if (p.product_id && p.title) next[p.product_id] = p.title;
        });
      }
      if (catRes.status === 'fulfilled' && Array.isArray(catRes.value?.data)) {
        const walk = (nodes) => {
          nodes.forEach((c) => {
            const cid = c.category_id || c.id;
            if (cid && c.name) next[cid] = c.name;
            if (Array.isArray(c.children)) walk(c.children);
          });
        };
        walk(catRes.value.data);
      }
      if (kycRes.status === 'fulfilled' && Array.isArray(kycRes.value?.data)) {
        kycRes.value.data.forEach((s) => {
          if (s.shop_id && s.shop_name) next[s.shop_id] = s.shop_name;
        });
      }
      if (Object.keys(next).length > 0) {
        setTargetDirectory((prev) => ({ ...prev, ...next }));
      }
    });
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [adminUser]);

  const triggerReload = () => {
    setLoading(true);
    setError(null);
    setReloadTrigger((v) => v + 1);
  };

  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    if (scope === 'CATALOG') {
      const params = {
        page,
        size: 15,
        target_type: actionFilter !== 'ALL' ? actionFilter : undefined,
        ...(isUuidString(debouncedActorId) ? { actor_user_id: debouncedActorId } : {}),
        ...(isUuidString(debouncedTargetId) ? { target_id: debouncedTargetId } : {}),
      };

      adminCatalogApi
        .getCatalogAudits(params, { signal: controller.signal })
        .then((res) => {
          if (!isMounted) return;
          const list = Array.isArray(res?.data) ? res.data : [];
          const mapped = list.map(normalizeCatalogAuditLog);
          const nextTotal = res?.meta?.total ?? mapped.length;
          const nextTotalPages = res?.meta?.total_pages ?? Math.max(1, Math.ceil(nextTotal / 15));
          setLogs(mapped);
          setTotal(nextTotal);
          setTotalPages(nextTotalPages);
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          if (isMockMode()) {
            setLogs(DEFAULT_CATALOG_LOGS);
            setTotal(DEFAULT_CATALOG_LOGS.length);
            setTotalPages(1);
          } else {
            setLogs([]);
            setTotal(0);
            setTotalPages(1);
            setError(getSafeErrorMessage(err, 'Không thể tải nhật ký kiểm toán Catalog.'));
          }
          setLoading(false);
        });
    } else if (!canViewSystemAudit) {
      Promise.resolve().then(() => {
        if (!isMounted) return;
        setLogs([]);
        setTotal(0);
        setTotalPages(1);
        setError('Vai trò hiện tại không có quyền xem nhật ký kiểm toán Hệ thống & KYC.');
        setLoading(false);
      });
    } else {
      const params = {
        page,
        size: 15,
        target_type: actionFilter !== 'ALL' ? actionFilter : undefined,
        from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
        to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
        actor_user_id: isUuidString(debouncedActorId) ? debouncedActorId : undefined,
        target_id: isUuidString(debouncedTargetId) ? debouncedTargetId : undefined,
      };

      getAuditLogs(params, { signal: controller.signal })
        .then((res) => {
          if (!isMounted) return;
          const rawList = res?.data || [];
          const list = rawList.map(normalizeSystemAuditLog);
          if (list.length === 0 && isMockMode()) {
            const filtered = DEFAULT_DEMO_LOGS.filter((log) => {
              const matchAction =
                actionFilter === 'ALL' ||
                log.target_type === actionFilter ||
                log.action.includes(actionFilter);
              return matchAction;
            });
            setLogs(filtered);
            setTotal(filtered.length);
            setTotalPages(Math.max(1, Math.ceil(filtered.length / 15)));
          } else {
            const nextTotal = res?.meta?.total ?? list.length;
            const nextTotalPages = res?.meta?.total_pages ?? Math.max(1, Math.ceil(nextTotal / 15));
            setLogs(list);
            setTotal(nextTotal);
            setTotalPages(nextTotalPages);
          }
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          if (isMockMode()) {
            setLogs(DEFAULT_DEMO_LOGS);
            setTotal(DEFAULT_DEMO_LOGS.length);
            setTotalPages(1);
          } else {
            setLogs([]);
            setTotal(0);
            setTotalPages(1);
            setError(getSafeErrorMessage(err, 'Không thể tải nhật ký kiểm toán hệ thống.'));
          }
          setLoading(false);
        });
    }

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [scope, page, actionFilter, fromDate, toDate, reloadTrigger, debouncedActorId, debouncedTargetId, canViewSystemAudit]);

  const resolvedLogs = useMemo(
    () =>
      logs.map((log) => ({
        ...log,
        target_name:
          log.explicit_target_name ||
          (log.target_id ? targetDirectory[log.target_id] : '') ||
          log.target_name,
      })),
    [logs, targetDirectory]
  );

  const displayedLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const actorQ = actorIdFilter.trim().toLowerCase();
    const targetQ = targetIdFilter.trim().toLowerCase();

    return resolvedLogs.filter((log) => {
      if (onlyWarnings && !isRiskyLog(log)) return false;
      if (q) {
        const hay = `${log.actor_email || ''} ${log.actor_name || ''} ${log.target_name || ''} ${log.action || ''} ${formatActionLabel(log.action)} ${log.details || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (actorQ) {
        const actorHay = `${log.actor_name || ''} ${log.actor_email || ''} ${log.actor_id || ''}`.toLowerCase();
        if (!actorHay.includes(actorQ)) return false;
      }
      if (targetQ) {
        const targetHay = `${log.target_name || ''} ${log.target_type || ''} ${log.target_id || ''}`.toLowerCase();
        if (!targetHay.includes(targetQ)) return false;
      }
      return true;
    });
  }, [resolvedLogs, search, actorIdFilter, targetIdFilter, onlyWarnings]);

  const warningCount = useMemo(
    () => displayedLogs.filter((l) => isRiskyLog(l)).length,
    [displayedLogs]
  );

  const handleResetFilters = () => {
    setSearch('');
    setActionFilter('ALL');
    setActorIdFilter('');
    setTargetIdFilter('');
    setFromDate('');
    setToDate('');
    setOnlyWarnings(false);
    setPage(1);
  };

  const applyDatePreset = (days) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    setFromDate(start.toISOString().slice(0, 10));
    setToDate(end.toISOString().slice(0, 10));
    setPage(1);
  };

  const handleExportCsv = () => {
    if (displayedLogs.length === 0) return;
    const csvContent = buildAuditCsvContent(displayedLogs);
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nhat-ky-kiem-toan-${scope.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return {
    scope,
    setScope,
    canViewSystemAudit,
    loading,
    error,
    search,
    setSearch,
    actionFilter,
    setActionFilter,
    actorIdFilter,
    setActorIdFilter,
    targetIdFilter,
    setTargetIdFilter,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    onlyWarnings,
    setOnlyWarnings,
    selectedLog,
    setSelectedLog,
    page,
    setPage,
    total,
    totalPages,
    displayedLogs,
    warningCount,
    triggerReload,
    handleResetFilters,
    applyDatePreset,
    handleExportCsv,
  };
}
