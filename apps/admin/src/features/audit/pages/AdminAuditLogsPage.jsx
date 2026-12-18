import { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Layers,
  ShieldCheck,
  RefreshCw,
  X,
  AlertTriangle,
  Eye,
  Download,
  Clock,
  User,
  Target,
  FileText,
  Globe,
  ArrowRight,
} from 'lucide-react';
import { Modal } from '@taca/ui-components';
import { getAuditLogs, getKycQueue } from '../../../services/admin-kyc.api';
import adminCatalogApi from '../../../services/admin-catalog.api';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { sanitizeExcelCell } from '../../../../../../shared/utils/security';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const ACTION_LABELS_VI = {
  PUBLISH: 'Xuất bản sản phẩm',
  UNPUBLISH: 'Ẩn sản phẩm',
  BLOCK: 'Khóa sản phẩm vi phạm',
  UNBLOCK: 'Mở khóa sản phẩm',
  ARCHIVE: 'Lưu trữ',
  PRODUCT_BLOCKED: 'Khóa sản phẩm vi phạm',
  PRODUCT_UNBLOCKED: 'Mở khóa sản phẩm',
  CATEGORY_CREATED: 'Tạo danh mục mới',
  CATEGORY_UPDATED: 'Cập nhật danh mục',
  CATEGORY_ARCHIVED: 'Lưu trữ danh mục',
  KYC_APPROVED: 'Duyệt hồ sơ KYC',
  SHOP_KYC_APPROVED: 'Duyệt hồ sơ KYC',
  KYC_REJECTED: 'Từ chối hồ sơ KYC',
  SHOP_KYC_REJECTED: 'Từ chối hồ sơ KYC',
  KYC_NEEDS_INFO: 'Yêu cầu bổ sung KYC',
  SHOP_KYC_NEEDS_INFO: 'Yêu cầu bổ sung KYC',
  ROLE_GRANTED: 'Cấp quyền quản trị',
  USER_ROLE_GRANTED: 'Cấp quyền quản trị',
  ROLE_REVOKED: 'Thu hồi quyền',
  USER_ROLE_REVOKED: 'Thu hồi quyền',
  USER_SUSPENDED: 'Khóa tài khoản',
  USER_ACTIVATED: 'Mở khóa tài khoản',
  AUTH_2FA_ENABLED: 'Bật bảo mật 2FA',
  AUTH_LOGIN_SUCCESS: 'Đăng nhập quản trị',
};

const TARGET_TYPE_VI = {
  PRODUCT: 'Sản phẩm',
  CATEGORY: 'Danh mục',
  SKU: 'Biến thể SKU',
  SHOP: 'Gian hàng',
  SHOP_KYC: 'Hồ sơ KYC',
  USER: 'Tài khoản',
  ROLE: 'Phân quyền',
  VOUCHER: 'Mã giảm giá',
};

const formatActionLabel = (action = '') => {
  const key = String(action || '').toUpperCase();
  if (ACTION_LABELS_VI[key]) return ACTION_LABELS_VI[key];
  if (key.includes('APPROVED')) return 'Phê duyệt';
  if (key.includes('REJECTED')) return 'Từ chối';
  if (key.includes('BLOCK')) return 'Khóa vi phạm';
  if (key.includes('UNBLOCK')) return 'Mở khóa';
  if (key.includes('SUSPEND')) return 'Tạm khóa tài khoản';
  if (key.includes('GRANT')) return 'Cấp quyền';
  if (key.includes('REVOKE')) return 'Thu hồi quyền';
  if (key.includes('UPDATE')) return 'Cập nhật dữ liệu';
  if (key.includes('CREATE')) return 'Tạo mới';
  return action || 'Thao tác hệ thống';
};

const formatTargetType = (type = '') => {
  const key = String(type || '').toUpperCase();
  return TARGET_TYPE_VI[key] || type || 'Hệ thống';
};

const STATUS_VALUE_VI = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang bán / Hoạt động',
  INACTIVE: 'Tạm ẩn / Ngừng bán',
  BLOCKED: 'Đã khóa vi phạm',
  ARCHIVED: 'Đã lưu trữ',
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã phê duyệt',
  REJECTED: 'Đã từ chối',
  NEEDS_INFO: 'Cần bổ sung hồ sơ',
  SUSPENDED: 'Bị tạm khóa',
};

const ROLE_LABELS_VI = {
  SUPER_ADMIN: 'Siêu quản trị',
  CATALOG_ADMIN: 'Quản trị danh mục',
  RISK_MANAGER: 'Quản trị rủi ro',
  FINANCE_OPS: 'Vận hành tài chính',
  SUPPORT_VIEWER: 'Hỗ trợ khách hàng',
  ADMIN: 'Quản trị viên',
};

const FIELD_LABELS_VI = {
  status: 'trạng thái',
  title: 'tên sản phẩm',
  name: 'tên hiển thị',
  tax_rate_bps: 'thuế suất GTGT',
  price: 'giá bán',
  role: 'vai trò',
  reason: 'lý do',
  decision: 'quyết định',
  block_reason: 'lý do khóa',
};

const translateStatusValue = (val) => {
  if (val === null || val === undefined || val === '') return 'trống';
  const key = String(val).toUpperCase();
  return STATUS_VALUE_VI[key] || String(val);
};

const looksLikeRawId = (str = '') => {
  const s = String(str || '').trim();
  if (!s) return true;
  if (/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(s)) return true;
  if (/^(admin|user|usr|prod|cat|shop|sku|ord|aud|log)-[a-z0-9-]+$/i.test(s)) return true;
  return false;
};

const formatActorDisplayName = (item) => {
  if (item.actor_name && !looksLikeRawId(item.actor_name)) return item.actor_name;
  const roleKey = String(item.actor_role || '').toUpperCase();
  if (ROLE_LABELS_VI[roleKey]) return ROLE_LABELS_VI[roleKey];
  if (item.actor_email && item.actor_email.includes('@')) {
    return item.actor_email.split('@')[0];
  }
  return 'Quản trị viên hệ thống';
};

const formatAuditObjectToVi = (obj, action = '') => {
  if (!obj || typeof obj !== 'object') return '';
  const sentences = [];
  if (obj.reason) {
    sentences.push(`Lý do: ${obj.reason}`);
  }
  for (const [key, val] of Object.entries(obj)) {
    if (key === 'reason') continue;
    const fieldVi = FIELD_LABELS_VI[key] || key;
    if (val && typeof val === 'object' && ('from' in val || 'to' in val)) {
      const fromText = translateStatusValue(val.from);
      const toText = translateStatusValue(val.to);
      sentences.push(`Chuyển ${fieldVi} từ "${fromText}" sang "${toText}".`);
    } else if (key === 'tax_rate_bps' && !Number.isNaN(Number(val))) {
      sentences.push(`Cập nhật thuế suất GTGT thành ${(Number(val) / 100).toFixed(1)}%.`);
    } else if (val !== null && val !== undefined && typeof val !== 'object') {
      sentences.push(`Cập nhật ${fieldVi}: ${translateStatusValue(val)}.`);
    }
  }
  if (sentences.length > 0) return sentences.join(' ');
  return `Thực hiện thao tác: ${formatActionLabel(action)}.`;
};

const formatAuditDetailsVi = (item) => {
  if (item.reason && typeof item.reason === 'string' && !item.reason.trim().startsWith('{')) {
    return item.reason.trim();
  }
  if (item.changes && typeof item.changes === 'object') {
    return formatAuditObjectToVi(item.changes, item.action);
  }
  if (item.metadata && typeof item.metadata === 'object') {
    return formatAuditObjectToVi(item.metadata, item.action);
  }
  const raw = String(item.details || '').trim();
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw);
      return formatAuditObjectToVi(parsed, item.action);
    } catch {
      // ignore invalid json
    }
  }
  return raw || `Thực hiện thao tác: ${formatActionLabel(item.action)}.`;
};

const isRiskyLog = (log) => {
  const act = String(log?.action || '').toUpperCase();
  return (
    log?.status === 'REJECTED' ||
    log?.status === 'WARNING' ||
    act.includes('BLOCK') ||
    act.includes('REJECT') ||
    act.includes('SUSPEND') ||
    act.includes('REVOKE')
  );
};

const DEFAULT_CATALOG_LOGS = [
  {
    id: 'aud-001',
    actor_id: 'admin-001',
    actor_name: 'Catalog Moderator',
    actor_email: 'catalog-admin@taca.vn',
    actor_role: 'CATALOG_ADMIN',
    action: 'PUBLISH',
    target_type: 'PRODUCT',
    target_id: 'prod-01912f31',
    target_name: 'iPhone 15 Pro Max 256GB',
    ip_address: '10.0.4.12',
    status: 'SUCCESS',
    details: 'Xuất bản sản phẩm lên sàn (DRAFT -> ACTIVE).',
    created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
  },
  {
    id: 'aud-002',
    actor_id: 'admin-001',
    actor_name: 'Catalog Moderator',
    actor_email: 'catalog-admin@taca.vn',
    actor_role: 'CATALOG_ADMIN',
    action: 'BLOCK',
    target_type: 'PRODUCT',
    target_id: 'prod-01912f45',
    target_name: 'Tai nghe Bluetooth Air-Pro',
    ip_address: '10.0.4.12',
    status: 'REJECTED',
    details: 'Khóa sản phẩm vi phạm chính sách thương hiệu.',
    created_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
  },
  {
    id: 'aud-003',
    actor_id: 'admin-002',
    actor_name: 'Taxonomy Admin',
    actor_email: 'taxonomy@taca.vn',
    actor_role: 'CATALOG_ADMIN',
    action: 'UPDATE',
    target_type: 'CATEGORY',
    target_id: 'cat-01912f20',
    target_name: 'Điện tử & Công nghệ',
    ip_address: '10.0.4.15',
    status: 'SUCCESS',
    details: 'Cập nhật thuế suất ngành hàng sang 1000 bps (10% VAT).',
    created_at: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
  },
];

const DEFAULT_DEMO_LOGS = [
  {
    id: 'log-001',
    actor_id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    actor_name: 'Trần Hoàng',
    actor_email: 'admin@taca.vn',
    actor_role: 'SUPER_ADMIN',
    action: 'KYC_REVIEW_APPROVED',
    target_type: 'SHOP',
    target_id: '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
    target_name: 'Taca Apple Flagship Store',
    ip_address: '14.241.120.45',
    status: 'SUCCESS',
    details: 'Phê duyệt hồ sơ pháp lý CCCD & GPKD gian hàng chính hãng Apple.',
    created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
  },
  {
    id: 'log-002',
    actor_id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    actor_name: 'Trần Hoàng',
    actor_email: 'admin@taca.vn',
    actor_role: 'SUPER_ADMIN',
    action: 'AUTH_2FA_VERIFIED',
    target_type: 'USER',
    target_id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
    target_name: 'Trần Hoàng',
    ip_address: '14.241.120.45',
    status: 'SUCCESS',
    details: 'Xác thực TOTP 2FA thành công khi đăng nhập Admin Console.',
    created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  },
];

export default function AdminAuditLogsPage() {
  const [scope, setScope] = useState('CATALOG'); // 'CATALOG' | 'SYSTEM'
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  // Full filters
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
  const [targetDirectory, setTargetDirectory] = useState(() =>
    isMockMode()
      ? {
          'prod-01912f31': 'iPhone 15 Pro Max 256GB',
          'prod-01912f45': 'Tai nghe Bluetooth Air-Pro',
          'cat-01912f20': 'Điện tử & Công nghệ',
          '01912f31-7a1b-7c12-9c55-8b1c34a6d921': 'Taca Apple Flagship Store',
        }
      : {}
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedActorId(actorIdFilter.trim());
      setDebouncedTargetId(targetIdFilter.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [actorIdFilter, targetIdFilter]);

  useEffect(() => {
    let isMounted = true;
    Promise.allSettled([
      adminCatalogApi.getAdminProducts({ page: 1, size: 100 }),
      adminCatalogApi.getAdminCategories({ page: 1, size: 100 }),
      getKycQueue({ status: 'ALL', size: 100 }),
    ]).then(([prodRes, catRes, kycRes]) => {
      if (!isMounted) return;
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
    };
  }, []);

  const effectiveSystemSearch = scope === 'SYSTEM' ? search.trim() : '';

  const triggerReload = () => {
    setLoading(true);
    setError(null);
    setReloadTrigger((v) => v + 1);
  };

  useEffect(() => {
    let isMounted = true;

    if (scope === 'CATALOG') {
      const params = {
        page,
        size: 15,
        target_type: actionFilter !== 'ALL' ? actionFilter : undefined,
      };

      adminCatalogApi
        .getCatalogAudits(params)
        .then((res) => {
          if (!isMounted) return;
          const list = Array.isArray(res?.data) ? res.data : [];
          const mapped = list.map((item, idx) => {
            const rawTargetId = item.target_id || item.entity_id || '';
            const explicitTargetName =
              item.target_name && !looksLikeRawId(item.target_name) ? item.target_name : '';

            return {
              id: item._id || item.audit_id || `aud-${idx}`,
              actor_id: item.actor_user_id || item.actor_id || '',
              actor_name: formatActorDisplayName(item),
              actor_email: item.actor_email || '',
              actor_role: item.actor_role || 'CATALOG_ADMIN',
              action: item.action || 'UPDATE',
              target_type: item.target_type || item.entity_type || 'PRODUCT',
              target_id: rawTargetId,
              explicit_target_name: explicitTargetName,
              target_name: explicitTargetName || `${formatTargetType(item.target_type || item.entity_type)}`,
              ip_address: item.ip_address || '',
              status: item.action === 'BLOCK' ? 'REJECTED' : 'SUCCESS',
              details: formatAuditDetailsVi(item),
              created_at: item.occurred_at || item.created_at || new Date().toISOString(),
            };
          });
          setLogs(mapped);
          setTotal(res?.meta?.total ?? mapped.length);
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          if (isMockMode()) {
            setLogs(DEFAULT_CATALOG_LOGS);
            setTotal(DEFAULT_CATALOG_LOGS.length);
          } else {
            setLogs([]);
            setTotal(0);
            setError(getSafeErrorMessage(err, 'Không thể tải nhật ký kiểm toán Catalog.'));
          }
          setLoading(false);
        });
    } else {
      const params = {
        page,
        size: 15,
        action: actionFilter !== 'ALL' ? actionFilter : undefined,
        from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
        to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
        actor_user_id: debouncedActorId || undefined,
        target_id: debouncedTargetId || undefined,
      };

      getAuditLogs(params)
        .then((res) => {
          if (!isMounted) return;
          const rawList = res?.data || [];
          const list = rawList.map((item) => {
            const explicitTargetName =
              item.target_name && !looksLikeRawId(item.target_name) ? item.target_name : '';
            return {
              ...item,
              id: item.id || item.event_id,
              actor_name: formatActorDisplayName(item),
              actor_email: item.actor_email || '',
              explicit_target_name: explicitTargetName,
              target_name: explicitTargetName || formatTargetType(item.target_type),
              details: formatAuditDetailsVi(item),
              created_at: item.created_at || item.occurred_at,
            };
          });
          if (list.length === 0 && isMockMode()) {
            const filtered = DEFAULT_DEMO_LOGS.filter((log) => {
              const matchAction = actionFilter === 'ALL' || log.action.includes(actionFilter);
              const qLower = effectiveSystemSearch.toLowerCase();
              const matchSearch =
                !effectiveSystemSearch ||
                log.actor_email.toLowerCase().includes(qLower) ||
                log.target_name.toLowerCase().includes(qLower) ||
                log.details.toLowerCase().includes(qLower);
              return matchAction && matchSearch;
            });
            setLogs(filtered);
            setTotal(filtered.length);
          } else {
            setLogs(list);
            setTotal(res?.meta?.total || list.length);
          }
          setLoading(false);
        })
        .catch((err) => {
          if (!isMounted || isCancellation(err)) return;
          if (isMockMode()) {
            setLogs(DEFAULT_DEMO_LOGS);
            setTotal(DEFAULT_DEMO_LOGS.length);
          } else {
            setLogs([]);
            setTotal(0);
            setError(getSafeErrorMessage(err, 'Không thể tải nhật ký kiểm toán hệ thống.'));
          }
          setLoading(false);
        });
    }

    return () => {
      isMounted = false;
    };
  }, [scope, page, actionFilter, fromDate, toDate, reloadTrigger, effectiveSystemSearch, debouncedActorId, debouncedTargetId]);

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
      if (scope === 'CATALOG' && q) {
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
  }, [scope, resolvedLogs, search, actorIdFilter, targetIdFilter, onlyWarnings]);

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
    const headers = ['Thoi gian', 'Nguoi thuc hien', 'Email', 'Vai tro', 'Hanh dong', 'Doi tuong', 'Loai', 'IP', 'Chi tiet'];
    const rows = displayedLogs.map((l) => [
      l.created_at ? new Date(l.created_at).toLocaleString('vi-VN') : '',
      l.actor_name || '',
      l.actor_email || '',
      l.actor_role || '',
      formatActionLabel(l.action),
      l.target_name || '',
      formatTargetType(l.target_type),
      l.ip_address || '',
      l.details || '',
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(sanitizeExcelCell(cell)).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nhat-ky-kiem-toan-${scope.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getActionBadge = (action, status) => {
    const label = formatActionLabel(action);
    const upper = String(action || '').toUpperCase();
    if (upper.includes('REJECT') || upper.includes('BLOCK') || upper.includes('REVOKE') || status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          {label}
        </span>
      );
    }
    if (upper.includes('SUSPEND') || upper.includes('NEEDS_INFO') || status === 'WARNING') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
          {label}
        </span>
      );
    }
    if (upper.includes('APPROV') || upper.includes('PUBLISH') || upper.includes('UNBLOCK') || status === 'SUCCESS') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          {label}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-[#0A68FF] border border-blue-200">
        {label}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Nhật ký kiểm toán & truy vết thao tác quản trị"
        description="Theo dõi ai đã thực hiện thao tác gì, vào thời điểm nào trên hệ thống sản phẩm, danh mục, hồ sơ KYC và phân quyền để đảm bảo minh bạch vận hành."
      />

      {/* Real Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng sự kiện
          </div>
          <div className="text-[24px] font-black text-slate-900 mt-1">
            {Number(total || 0).toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400">Trang {page}</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Đang hiển thị
          </div>
          <div className="text-[24px] font-black text-[#0A68FF] mt-1">
            {displayedLogs.length.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400">Sau bộ lọc hiện tại</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Khóa / Từ chối (trang)
          </div>
          <div
            className={`text-[24px] font-black mt-1 ${
              warningCount > 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {warningCount.toLocaleString('vi-VN')}
          </div>
          <div className="text-[11px] text-slate-400">Chặn / Từ chối / Cảnh báo</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Phạm vi đang xem
          </div>
          <div className="text-[20px] font-black text-indigo-600 mt-1.5">
            {scope === 'CATALOG' ? 'Catalog' : 'Hệ thống'}
          </div>
          <div className="text-[11px] text-slate-400">
            {scope === 'CATALOG' ? 'Sản phẩm & Danh mục' : 'Auth, KYC & Phân quyền'}
          </div>
        </div>
      </div>

      {/* Scope Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setScope('CATALOG');
              setActionFilter('ALL');
              setPage(1);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${
              scope === 'CATALOG'
                ? 'bg-[#0A68FF] text-white border-[#0A68FF] shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span>Kiểm toán Catalog</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setScope('SYSTEM');
              setActionFilter('ALL');
              setPage(1);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 border ${
              scope === 'SYSTEM'
                ? 'bg-[#0A68FF] text-white border-[#0A68FF] shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Kiểm toán Hệ thống & KYC</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={displayedLogs.length === 0}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Xuất CSV</span>
          </button>
          <button
            type="button"
            onClick={triggerReload}
            disabled={loading}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Spacious 2-row Filter Toolbar + Quick Control Pills */}
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm nhanh theo từ khóa, lý do..."
                aria-label="Tìm kiếm nhật ký kiểm toán"
                className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[12px] text-slate-800 outline-none focus:border-[#0A68FF] focus:bg-white"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  aria-label="Xóa từ khóa"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={actionFilter}
              aria-label="Lọc theo hành động hoặc đối tượng"
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] font-medium text-slate-700 outline-none focus:border-[#0A68FF]"
            >
              {scope === 'CATALOG' ? (
                <>
                  <option value="ALL">Tất cả loại đối tượng</option>
                  <option value="PRODUCT">Sản phẩm</option>
                  <option value="CATEGORY">Danh mục ngành hàng</option>
                  <option value="SKU">Biến thể SKU</option>
                </>
              ) : (
                <>
                  <option value="ALL">Tất cả nhóm hành động</option>
                  <option value="KYC">Thẩm định KYC gian hàng</option>
                  <option value="ROLE">Cấp / Thu hồi quyền</option>
                  <option value="USER_STATUS">Khóa / Mở tài khoản</option>
                  <option value="AUTH">Đăng nhập & Bảo mật 2FA</option>
                </>
              )}
            </select>

            <input
              type="text"
              value={actorIdFilter}
              onChange={(e) => {
                setActorIdFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Lọc người thực hiện (tên / email)..."
              aria-label="Lọc theo tên hoặc email người thực hiện"
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] outline-none focus:border-[#0A68FF]"
            />

            <input
              type="text"
              value={targetIdFilter}
              onChange={(e) => {
                setTargetIdFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Lọc đối tượng (tên SP, gian hàng)..."
              aria-label="Lọc theo tên đối tượng"
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-[12px] outline-none focus:border-[#0A68FF]"
            />
          </div>

          {/* Quick Control Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyWarnings((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  onlyWarnings
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-rose-50/70 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chỉ xem cảnh báo / Khóa / Từ chối</span>
              </button>

              {scope === 'SYSTEM' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyDatePreset(0)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    Hôm nay
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDatePreset(7)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    7 ngày qua
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDatePreset(30)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    30 ngày qua
                  </button>
                  <input
                    type="date"
                    value={fromDate}
                    aria-label="Từ ngày"
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] outline-none focus:border-[#0A68FF]"
                  />
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <input
                    type="date"
                    value={toDate}
                    aria-label="Đến ngày"
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] outline-none focus:border-[#0A68FF]"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer shrink-0"
            >
              Đặt lại bộ lọc
            </button>
          </div>
        </div>

        {/* Table View */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-100 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Người thực hiện</th>
                <th className="py-3 px-4">Hành động</th>
                <th className="py-3 px-4">Đối tượng</th>
                <th className="py-3 px-4">Địa chỉ IP</th>
                <th className="py-3 px-4">Chi tiết</th>
                <th className="py-3 px-4 text-right">Xem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    <div className="inline-block w-6 h-6 border-2 border-[#0A68FF] border-t-transparent rounded-full animate-spin mb-2" />
                    <div>Đang tải dữ liệu kiểm toán...</div>
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center space-y-2">
                    <div className="text-rose-600 font-semibold">{error}</div>
                    <button
                      type="button"
                      onClick={triggerReload}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0A68FF] text-white text-xs font-bold hover:bg-blue-700 cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </td>
                </tr>
              ) : displayedLogs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    Không tìm thấy bản ghi kiểm toán nào phù hợp bộ lọc.
                  </td>
                </tr>
              ) : (
                displayedLogs.map((log) => {
                  const date = new Date(log.created_at);
                  const formattedTime = Number.isNaN(date.getTime())
                    ? '—'
                    : date.toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      });
                  const formattedDate = Number.isNaN(date.getTime())
                    ? ''
                    : date.toLocaleDateString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      });
                  const risky = isRiskyLog(log);

                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className={`cursor-pointer transition-colors ${
                        risky ? 'bg-rose-50/25 hover:bg-rose-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">{formattedTime}</div>
                        <div className="text-[10px] text-slate-400">{formattedDate}</div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{log.actor_name}</div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {getActionBadge(log.action, log.status)}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{log.target_name}</div>
                        <div className="text-[11px] text-slate-400">
                          {formatTargetType(log.target_type)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {log.ip_address || '—'}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs text-slate-600">
                        <p className="line-clamp-2 m-0 text-[12px] leading-relaxed">{log.details}</p>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLog(log);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-[#0A68FF] text-slate-700 text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Chi tiết</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-[11px] text-slate-500">
          <div>
            Hiển thị <span className="font-bold text-slate-700">{displayedLogs.length}</span> / tổng{' '}
            <span className="font-bold text-slate-700">{total}</span> sự kiện
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer hover:bg-slate-50"
            >
              Trang trước
            </button>
            <span className="px-2 font-bold text-slate-700">{page}</span>
            <button
              type="button"
              disabled={logs.length < 15}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer hover:bg-slate-50"
            >
              Trang sau
            </button>
          </div>
        </div>
      </div>

      {/* Modal xem chi tiết bản ghi kiểm toán */}
      <Modal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Chi tiết bản ghi kiểm toán"
        width="max-w-xl"
      >
        {selectedLog && (
          <div className="space-y-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>{getActionBadge(selectedLog.action, selectedLog.status)}</div>
              <div className="flex items-center gap-1.5 text-[12px] text-slate-500 font-mono">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {selectedLog.created_at
                    ? new Date(selectedLog.created_at).toLocaleString('vi-VN')
                    : '—'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                  <User className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Người thực hiện</span>
                </div>
                <div className="font-bold text-slate-900 text-[14px]">{selectedLog.actor_name || '—'}</div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                  <Target className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Đối tượng tác động</span>
                </div>
                <div className="font-bold text-slate-900 text-[14px]">{selectedLog.target_name || '—'}</div>
                <div className="text-[12px] text-slate-500">{formatTargetType(selectedLog.target_type)}</div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
              <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Nội dung / Lý do chi tiết</span>
              </div>
              <p className="m-0 text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                {selectedLog.details || 'Không có ghi chú chi tiết.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
              <span className="inline-flex items-center gap-1 font-mono">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                IP: {selectedLog.ip_address || 'Không ghi nhận'}
              </span>
              <span className="font-mono">Mã sự kiện: {selectedLog.id}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
