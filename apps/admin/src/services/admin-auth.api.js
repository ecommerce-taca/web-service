import apiClient, { broadcastAuthLogout, isMockMode } from '../../../../shared/utils/api-client';

const ADMIN_STORAGE_KEY = 'taca_user';
const ACCESS_TOKEN_KEY = 'taca_access_token';
const REFRESH_TOKEN_KEY = 'taca_refresh_token';

const ADMIN_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'RISK_MANAGER',
  'CATALOG_ADMIN',
  'FINANCE_OPS',
  'SUPPORT_VIEWER',
  'SEARCH_ADMIN',
];

export const ADMIN_ROLE_LABELS_VI = {
  BUYER: 'Người mua',
  SELLER: 'Chủ gian hàng',
  SELLER_STAFF: 'Nhân viên gian hàng',
  SUPER_ADMIN: 'Siêu quản trị',
  ADMIN: 'Quản trị viên',
  RISK_MANAGER: 'Quản trị rủi ro',
  CATALOG_ADMIN: 'Quản trị danh mục',
  FINANCE_OPS: 'Vận hành tài chính',
  SUPPORT_VIEWER: 'Hỗ trợ khách hàng',
  SEARCH_ADMIN: 'Quản trị tìm kiếm',
};

export const getAdminRoleLabel = (role) => ADMIN_ROLE_LABELS_VI[role] || role || 'Quản trị viên';

const ADMIN_ROUTE_ROLE_MAP = [
  { match: '/dashboard', roles: ['SUPER_ADMIN', 'ADMIN', 'RISK_MANAGER', 'CATALOG_ADMIN', 'FINANCE_OPS', 'SUPPORT_VIEWER', 'SEARCH_ADMIN'] },
  { match: '/shops/kyc', roles: ['SUPER_ADMIN', 'ADMIN', 'RISK_MANAGER'] },
  { match: '/shops', roles: ['SUPER_ADMIN', 'ADMIN', 'RISK_MANAGER', 'SUPPORT_VIEWER'] },
  { match: '/categories', roles: ['SUPER_ADMIN', 'CATALOG_ADMIN'] },
  { match: '/products', roles: ['SUPER_ADMIN', 'CATALOG_ADMIN'] },
  { match: '/orders', roles: ['SUPER_ADMIN', 'FINANCE_OPS', 'SUPPORT_VIEWER'] },
  { match: '/shipments', roles: ['SUPER_ADMIN', 'ADMIN', 'SUPPORT_VIEWER'] },
  { match: '/reviews', roles: ['SUPER_ADMIN', 'RISK_MANAGER', 'CATALOG_ADMIN', 'SUPPORT_VIEWER'] },
  { match: '/inventory', roles: ['SUPER_ADMIN', 'ADMIN'] },
  { match: '/forecast-models', roles: ['SUPER_ADMIN', 'ADMIN'] },
  { match: '/fees', roles: ['FINANCE_OPS'] },
  { match: '/finance/dashboard', roles: ['FINANCE_OPS'] },
  { match: '/finance', roles: ['FINANCE_OPS'] },
  { match: '/vouchers', roles: ['SUPER_ADMIN', 'ADMIN', 'FINANCE_OPS', 'CATALOG_ADMIN'] },
  { match: '/search-index', roles: ['SUPER_ADMIN', 'SEARCH_ADMIN'] },
  { match: '/recommendations', roles: ['SUPER_ADMIN', 'CATALOG_ADMIN'] },
  { match: '/notifications', roles: ['SUPER_ADMIN', 'RISK_MANAGER', 'CATALOG_ADMIN', 'FINANCE_OPS', 'SUPPORT_VIEWER'] },
  { match: '/users/roles', roles: ['SUPER_ADMIN', 'ADMIN', 'SUPPORT_VIEWER'] },
  { match: '/audit-logs', roles: ['SUPER_ADMIN', 'ADMIN', 'RISK_MANAGER', 'CATALOG_ADMIN', 'SUPPORT_VIEWER'] },
];

export const SYSTEM_AUDIT_ALLOWED_ROLES = ['SUPER_ADMIN', 'ADMIN', 'RISK_MANAGER', 'SUPPORT_VIEWER'];

export const canReadSystemAuditLogs = (user) => {
  if (!user || !Array.isArray(user.roles)) return false;
  return user.roles.some((r) => SYSTEM_AUDIT_ALLOWED_ROLES.includes(r));
};

/**
 * Chuẩn khớp AuthorizationPolicy.requireAdminStepUp("inventory.reconciliation.read") của inventory-services:
 * yêu cầu vai trò ADMIN hoặc SUPER_ADMIN, và nếu JWT mang danh sách permissions thì phải có "inventory.reconciliation.read".
 */
export const canReadInventoryReconciliation = (user) => {
  if (!user || !Array.isArray(user.roles)) return false;
  const hasAllowedRole =
    user.roles.includes('SUPER_ADMIN') || user.roles.includes('ADMIN');
  if (!hasAllowedRole) return false;
  if (Array.isArray(user.permissions) && user.permissions.length > 0) {
    return user.permissions.includes('inventory.reconciliation.read');
  }
  return true;
};

const FINANCE_OPS_PATH_RE = /(?:^|\/)(?:finance|fees)(?:\/|$|\?|#)/i;

const extractRoleCode = (role) => {
  if (typeof role === 'string') return role;
  if (role && typeof role === 'object') {
    const code = role.role ?? role.name ?? role.code ?? role.authority;
    return typeof code === 'string' ? code : '';
  }
  return '';
};

/**
 * Chuẩn khớp FinanceOpsPolicy của payment-wallet-service (PR #169):
 * chỉ vai trò FINANCE_OPS mới được phép truy cập các chức năng FinanceOps.
 * SUPER_ADMIN, ADMIN, permissions hoặc xác thực MFA không thể thay thế FINANCE_OPS.
 */
export const hasFinanceOpsRole = (user) => {
  if (!user || typeof user !== 'object' || !Array.isArray(user.roles)) return false;
  return user.roles.some((role) => extractRoleCode(role) === 'FINANCE_OPS');
};

export const getAdminSessionKey = (user) => {
  if (!user || typeof user !== 'object') return '';
  const id = user.id ?? user.user_id ?? user.sub ?? user.email ?? '';
  const roles = Array.isArray(user.roles)
    ? [...user.roles].map(extractRoleCode).filter(Boolean).sort().join(',')
    : '';
  return `${String(id)}::${roles}`;
};

export const canAccessAdminPath = (user, pathname = '') => {
  if (!user || !Array.isArray(user.roles)) return false;

  const normalizedPath =
    pathname === '/admin' || pathname === '/admin/' || pathname === '/'
      ? '/dashboard'
      : pathname;

  if (normalizedPath.includes('/inventory')) {
    return canReadInventoryReconciliation(user);
  }

  if (FINANCE_OPS_PATH_RE.test(normalizedPath)) {
    return hasFinanceOpsRole(user);
  }

  if (user.roles.includes('SUPER_ADMIN')) return true;

  if (normalizedPath.includes('/search-index')) {
    return (
      user.roles.includes('SEARCH_ADMIN') ||
      (Array.isArray(user.permissions) && user.permissions.includes('SEARCH_ADMIN'))
    );
  }

  const matchedRule = ADMIN_ROUTE_ROLE_MAP.find((rule) => normalizedPath.includes(rule.match));
  if (!matchedRule) return hasAdminPrivilege(user);
  return user.roles.some((r) => matchedRule.roles.includes(r));
};

export const canManageAdminVouchers = (user) => {
  if (!user || !Array.isArray(user.roles)) return false;
  if (Array.isArray(user.permissions) && user.permissions.length > 0) {
    return user.permissions.includes('VOUCHER_MANAGE');
  }
  return user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'FINANCE_OPS', 'CATALOG_ADMIN'].includes(r));
};

export const getDefaultAdminPath = (user, basePath = '') => {
  const firstAllowed = ADMIN_ROUTE_ROLE_MAP.find((rule) => canAccessAdminPath(user, rule.match));
  return `${basePath}${firstAllowed ? firstAllowed.match : '/dashboard'}`;
};

const DEMO_ADMIN = {
  id: '01912f53-7a1b-7c12-9c55-8b1c34a6d921',
  full_name: 'Trần Hoàng',
  email: 'admin@taca.vn',
  email_verified: true,
  roles: ['SUPER_ADMIN', 'RISK_MANAGER', 'CATALOG_ADMIN', 'FINANCE_OPS'],
  status: 'ACTIVE',
  two_factor_enabled: true,
};

const parseJwt = (token) => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonPayload = decodeURIComponent(
      atob(padded)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
};

const hasAdminPrivilege = (user) => {
  if (!user?.roles || !Array.isArray(user.roles)) return false;
  return user.roles.some((r) => ADMIN_ROLES.includes(r));
};

export const getAdminUser = () => {
  try {
    const token = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (!token) return null;

    // Chỉ chấp nhận mock token khi ứng dụng đang chạy ở Mock mode
    const allowMockToken = isMockMode();
    if (allowMockToken) {
      const raw = localStorage.getItem(ADMIN_STORAGE_KEY);
      if (!raw) return DEMO_ADMIN;
      const user = JSON.parse(raw);
      return hasAdminPrivilege(user) ? user : DEMO_ADMIN;
    }

    // Production / Staging: Parse and validate JWT token claims (AUTH-002)
    const payload = parseJwt(token);
    if (!payload) {
      // Invalid JWT structure
      return null;
    }

    // Check JWT expiration — nếu vẫn còn refresh_token thì giữ phiên để apiClient tự refresh trên 401
    if (payload.exp && payload.exp * 1000 < Date.now()) {
      const hasRefreshToken = Boolean(localStorage.getItem('taca_refresh_token'));
      if (!hasRefreshToken) {
        return null;
      }
    }

    // Extract roles from JWT claims (can be payload.roles or payload.role or payload.authorities)
    const jwtRoles = Array.isArray(payload.roles)
      ? payload.roles
      : typeof payload.role === 'string'
      ? [payload.role]
      : Array.isArray(payload.authorities)
      ? payload.authorities
      : [];

    const hasJwtAdminRole = jwtRoles.some((r) => ADMIN_ROLES.includes(r));

    if (!hasJwtAdminRole) {
      return null;
    }

    const jwtPermissions = Array.isArray(payload.permissions)
      ? payload.permissions
      : [];

    // Cross-check with local user metadata only if user ID matches JWT subject;
    // always trust roles & permissions from verified JWT claims over stale localStorage.
    const jwtSubject = payload.sub || payload.user_id || '';
    const raw = localStorage.getItem(ADMIN_STORAGE_KEY);
    if (raw) {
      const user = JSON.parse(raw);
      const cachedId = user?.id || user?.user_id || '';
      const subjectMatches = !jwtSubject || !cachedId || String(cachedId) === String(jwtSubject);
      if (user && subjectMatches) {
        return {
          ...user,
          id: jwtSubject || cachedId,
          roles: jwtRoles,
          ...(jwtPermissions.length > 0 ? { permissions: jwtPermissions } : {}),
        };
      }
    }

    // Fallback user constructed from validated token claims
    return {
      id: payload.sub || payload.user_id,
      email: payload.email || '',
      full_name: payload.name || payload.full_name || 'Admin User',
      roles: jwtRoles,
      ...(jwtPermissions.length > 0 ? { permissions: jwtPermissions } : {}),
      status: 'ACTIVE',
    };
  } catch {
    return null;
  }
};

export const signinAdmin = async ({ identifier, password, force2fa = false }) => {
  if (isMockMode()) {
    await new Promise((res) => setTimeout(res, 350));
    // Nếu yêu cầu test 2FA hoặc mật khẩu/email có chữ '2fa'
    if (force2fa || identifier.includes('2fa') || password.includes('2fa')) {
      return {
        mfa_required: true,
        challenge_id: 'mfa-challenge-' + Date.now(),
        supported_methods: ['TOTP'],
      };
    }

    const token = 'mock-admin-access-token-' + Date.now();
    const refreshToken = 'mock-admin-refresh-token-' + Date.now();
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(DEMO_ADMIN));
    window.dispatchEvent(new Event('auth:login'));
    return { user: DEMO_ADMIN, tokens: { access_token: token, refresh_token: refreshToken } };
  }

  try {
    const response = await apiClient.post('/auth/signin', {
      identifier: identifier.trim(),
      password,
      remember_me: true,
    });

    const payload = response.data || response;

    // Trường hợp tài khoản kích hoạt bảo mật 2 lớp
    if (payload.mfa_required) {
      return {
        mfa_required: true,
        challenge_id: payload.challenge_id,
        supported_methods: payload.supported_methods || ['TOTP'],
      };
    }

    const user = payload.user || payload;
    const tokens = payload.tokens;

    if (!hasAdminPrivilege(user)) {
      throw new Error('Tài khoản này không có thẩm quyền truy cập Admin Console (Thiếu vai trò ADMIN).');
    }

    if (tokens?.access_token) {
      localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
    }
    if (tokens?.refresh_token) {
      localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token);
    }
    localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(user));
    window.dispatchEvent(new Event('auth:login'));

    return { user, tokens };
  } catch (error) {
    // BE user-auth-service ném AdminMfaRequiredException (403/428) kèm details.challenge_id & methods
    const errBody = error?.response?.data?.error || error?.response?.data;
    const details = errBody?.details || {};
    const challengeId = details.challenge_id || errBody?.challenge_id;
    const errCode = String(errBody?.code || '').toUpperCase();
    if (
      challengeId &&
      (errCode.includes('MFA') || errCode.includes('2FA') || error?.response?.status === 428)
    ) {
      return {
        mfa_required: true,
        challenge_id: challengeId,
        supported_methods: details.methods || details.supported_methods || ['TOTP', 'RECOVERY_CODE'],
        expires_at: details.expires_at,
      };
    }
    throw error;
  }
};

export const quickDemoAdminLogin = () => {
  if (!isMockMode()) {
    throw new Error('Đăng nhập quản trị mẫu chỉ khả dụng ở chế độ Mock.');
  }
  const token = 'mock-admin-jwt-token-' + Date.now();
  const refreshToken = 'mock-admin-refresh-token-' + Date.now();
  localStorage.setItem(ACCESS_TOKEN_KEY, token);
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(DEMO_ADMIN));
  window.dispatchEvent(new Event('auth:login'));
  return DEMO_ADMIN;
};

export const signoutAdmin = async () => {
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
  try {
    if (!isMockMode()) {
      await apiClient.post(
        '/auth/signout',
        refreshToken
          ? { refresh_token: refreshToken, all_sessions: false }
          : { all_sessions: false }
      );
    }
  } catch {
    // Luôn dọn sạch phiên cục bộ kể cả khi máy chủ không phản hồi
  } finally {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(ADMIN_STORAGE_KEY);
    localStorage.removeItem('taca_buyer_submitted_reviews');
    localStorage.removeItem('taca_auth_verified_event');
    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('taca_seller_')) {
          localStorage.removeItem(key);
        }
      });
    } catch {
      // Ignore storage enumeration errors
    }
    broadcastAuthLogout();
  }
};

/**
 * 11. POST /auth/2fa/setup (§2.11 auth-user.md)
 * Tạo TOTP enrollment cho quản trị viên (Admin Authenticated)
 */
export const setup2FA = async () => {
  if (isMockMode()) {
    await new Promise((res) => setTimeout(res, 250));
    return {
      data: {
        setup_id: `setup-mock-${Date.now()}`,
        issuer: 'Taca Marketplace',
        account: 'admin@taca.vn',
        otpauth_uri: 'otpauth://totp/Taca%20Marketplace:admin@taca.vn?secret=JBSWY3DPEHPK3PXP&issuer=Taca%20Marketplace&algorithm=SHA1&digits=6&period=30',
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      },
      meta: { request_id: 'req-' + Date.now() },
    };
  }
  const res = await apiClient.post('/auth/2fa/setup');
  return res?.data ?? res;
};

/**
 * Khởi tạo Step-Up MFA challenge_id từ BE (POST /auth/2fa/step-up/check -> 428 RBAC_MFA_REQUIRED)
 */
export const requestStepUpChallenge = async () => {
  if (isMockMode()) {
    return {
      challenge_id: `stepup-challenge-${Date.now()}`,
      methods: ['TOTP', 'RECOVERY_CODE'],
      already_verified: false,
    };
  }
  try {
    const res = await apiClient.post('/auth/2fa/step-up/check');
    const payload = res?.data || res;
    if (payload?.step_up_valid || payload?.verified) {
      return { already_verified: true, challenge_id: null, methods: [] };
    }
    return {
      already_verified: false,
      enrollment_required: false,
      challenge_id: payload?.challenge_id || null,
      methods: payload?.methods || ['TOTP', 'RECOVERY_CODE'],
    };
  } catch (err) {
    const errBody = err?.response?.data?.error || err?.response?.data;
    const errCode = String(errBody?.code || '').toUpperCase();
    const details = errBody?.details || {};
    const challengeId = details.challenge_id || errBody?.challenge_id;
    if (challengeId) {
      return {
        already_verified: false,
        enrollment_required: false,
        challenge_id: challengeId,
        methods: details.methods || ['TOTP', 'RECOVERY_CODE'],
        expires_at: details.expires_at,
      };
    }
    if (
      err?.response?.status === 428 ||
      errCode === 'RBAC_MFA_REQUIRED' ||
      errCode === 'AUTH_MFA_REQUIRED'
    ) {
      return {
        already_verified: false,
        enrollment_required: true,
        challenge_id: null,
        methods: [],
      };
    }
    throw err;
  }
};

/**
 * 12. POST /auth/2fa/verify (§2.12 auth-user.md)
 * Xác thực TOTP 2FA cho LOGIN, ENROLL hoặc STEP_UP
 */
export const verify2FA = async ({ purpose, challenge_id, setup_id, method = 'TOTP', code }) => {
  if (isMockMode()) {
    await new Promise((res) => setTimeout(res, 300));
    const token = `mock-admin-2fa-token-${Date.now()}`;
    const refreshToken = `mock-admin-refresh-token-${Date.now()}`;

    if (purpose === 'LOGIN') {
      localStorage.setItem(ACCESS_TOKEN_KEY, token);
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(DEMO_ADMIN));
      window.dispatchEvent(new Event('auth:login'));
    }

    return {
      data: {
        status: 'ENABLED',
        verified: true,
        step_up_token: purpose === 'STEP_UP' ? `mock-stepup-${Date.now()}` : undefined,
        recovery_codes: purpose === 'ENROLL'
          ? ['TACA-1042-991A', 'TACA-2287-44BC', 'TACA-5531-78DE', 'TACA-8890-12FA']
          : undefined,
        user: DEMO_ADMIN,
        tokens: {
          token_type: 'Bearer',
          access_token: token,
          refresh_token: refreshToken,
          expires_in: 900,
        },
      },
      meta: { request_id: 'req-' + Date.now() },
    };
  }

  const body = { purpose, method, code };
  if (challenge_id) body.challenge_id = challenge_id;
  if (setup_id) body.setup_id = setup_id;

  const res = await apiClient.post('/auth/2fa/verify', body);
  const payload = res?.data || res;

  // BE verifyMfaLogin trả { data: { tokens } } (không có verified/user) -> lưu token rồi gọi GET /users/me
  if (purpose === 'LOGIN' && (payload?.tokens?.access_token || payload?.verified)) {
    const tokens = payload.tokens;
    if (tokens?.access_token) {
      localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
    }
    if (tokens?.refresh_token) {
      localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token);
    }
    let user = payload.user || null;
    if (!user && tokens?.access_token) {
      try {
        const meRes = await apiClient.get('/users/me');
        user = meRes?.data || meRes || null;
      } catch {
        // Fallback sang parseJwt trong getAdminUser()
      }
    }
    if (user) {
      localStorage.setItem(
        ADMIN_STORAGE_KEY,
        JSON.stringify({ ...user, two_factor_enabled: true })
      );
    }
    window.dispatchEvent(new Event('auth:login'));
  }

  if (purpose === 'ENROLL' && (payload?.verified || payload?.status === 'ENABLED')) {
    try {
      const raw = localStorage.getItem(ADMIN_STORAGE_KEY);
      if (raw) {
        const cached = JSON.parse(raw);
        localStorage.setItem(
          ADMIN_STORAGE_KEY,
          JSON.stringify({ ...cached, two_factor_enabled: true })
        );
      }
    } catch {
      // ignore storage error
    }
  }

  return res?.data ?? res;
};

