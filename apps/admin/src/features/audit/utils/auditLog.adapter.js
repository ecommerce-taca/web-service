import { sanitizeExcelCell } from '../../../../../../shared/utils/security';

export const ACTION_LABELS_VI = {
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
  KYC_REVIEW: 'Thẩm định hồ sơ KYC',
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
  USER_RESTORED: 'Khôi phục tài khoản',
  AUTH_2FA_ENABLED: 'Bật bảo mật 2FA',
  AUTH_LOGIN_SUCCESS: 'Đăng nhập quản trị',
};

export const TARGET_TYPE_VI = {
  PRODUCT: 'Sản phẩm',
  CATEGORY: 'Danh mục',
  SKU: 'Biến thể SKU',
  MEDIA: 'Hình ảnh / Media',
  SHOP: 'Gian hàng',
  KYC: 'Hồ sơ KYC',
  SHOP_KYC: 'Hồ sơ KYC',
  USER: 'Tài khoản',
  ROLE: 'Phân quyền',
  VOUCHER: 'Mã giảm giá',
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

export const formatActionLabel = (action = '') => {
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

export const formatTargetType = (type = '') => {
  const key = String(type || '').toUpperCase();
  return TARGET_TYPE_VI[key] || type || 'Hệ thống';
};

export const getActionBadgeMeta = (action, status) => {
  const label = formatActionLabel(action);
  const upper = String(action || '').toUpperCase();
  if (upper.includes('REJECT') || upper.includes('BLOCK') || upper.includes('REVOKE') || status === 'REJECTED') {
    return { label, className: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (upper.includes('SUSPEND') || upper.includes('NEEDS_INFO') || status === 'WARNING') {
    return { label, className: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  if (upper.includes('APPROV') || upper.includes('PUBLISH') || upper.includes('UNBLOCK') || status === 'SUCCESS') {
    return { label, className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  return { label, className: 'bg-blue-50 text-[#0A68FF] border-blue-200' };
};

const translateStatusValue = (val) => {
  if (val === null || val === undefined || val === '') return 'trống';
  const key = String(val).toUpperCase();
  return STATUS_VALUE_VI[key] || String(val);
};

export const looksLikeRawId = (str = '') => {
  const s = String(str || '').trim();
  if (!s) return true;
  if (/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(s)) return true;
  if (/^(admin|user|usr|prod|cat|shop|sku|ord|aud|log)-[a-z0-9-]+$/i.test(s)) return true;
  return false;
};

export const isUuidString = (val = '') =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val || '');

export const formatActorDisplayName = (item) => {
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

export const formatAuditDetailsVi = (item) => {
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

export const isRiskyLog = (log) => {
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

export const normalizeCatalogAuditLog = (item, idx) => {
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
    target_name: explicitTargetName || formatTargetType(item.target_type || item.entity_type),
    ip_address: item.ip_address || '',
    status: item.action === 'BLOCK' ? 'REJECTED' : 'SUCCESS',
    details: formatAuditDetailsVi(item),
    created_at: item.occurred_at || item.created_at || new Date().toISOString(),
  };
};

export const normalizeSystemAuditLog = (item) => {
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
};

export const buildAuditCsvContent = (logs) => {
  const headers = ['Thoi gian', 'Nguoi thuc hien', 'Email', 'Vai tro', 'Hanh dong', 'Doi tuong', 'Loai', 'IP', 'Chi tiet'];
  const rows = logs.map((l) => [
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
  return [headers, ...rows]
    .map((row) => row.map((cell) => `"${String(sanitizeExcelCell(cell)).replace(/"/g, '""')}"`).join(','))
    .join('\n');
};

export const INITIAL_MOCK_TARGET_DIRECTORY = {
  'prod-01912f31': 'iPhone 15 Pro Max 256GB',
  'prod-01912f45': 'Tai nghe Bluetooth Air-Pro',
  'cat-01912f20': 'Điện tử & Công nghệ',
  '01912f31-7a1b-7c12-9c55-8b1c34a6d921': 'Taca Apple Flagship Store',
};

export const DEFAULT_CATALOG_LOGS = [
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

export const DEFAULT_DEMO_LOGS = [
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
