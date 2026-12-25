import axios from 'axios';
import { lookupBusinessError } from './error-registry';

export const ERROR_CATEGORIES = Object.freeze({
  CANCELLATION: 'cancellation',
  NETWORK: 'network',
  TIMEOUT: 'timeout',
  AUTHENTICATION: 'authentication',
  PERMISSION: 'permission',
  VALIDATION: 'validation',
  BUSINESS: 'business',
  CONFLICT: 'conflict',
  RATE_LIMIT: 'rate_limit',
  SERVER: 'server',
  UNKNOWN: 'unknown',
});

const CATEGORY_FALLBACK_MESSAGES = Object.freeze({
  [ERROR_CATEGORIES.CANCELLATION]: '',
  [ERROR_CATEGORIES.NETWORK]: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
  [ERROR_CATEGORIES.TIMEOUT]: 'Yêu cầu xử lý quá thời gian cho phép. Vui lòng thử lại.',
  [ERROR_CATEGORIES.AUTHENTICATION]: 'Phiên đăng nhập đã hết hạn hoặc chưa được xác thực. Vui lòng đăng nhập lại.',
  [ERROR_CATEGORIES.PERMISSION]: 'Bạn không có quyền thực hiện thao tác này.',
  [ERROR_CATEGORIES.VALIDATION]: 'Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại các trường dữ liệu.',
  [ERROR_CATEGORIES.BUSINESS]: 'Không thể thực hiện thao tác này. Vui lòng kiểm tra lại thông tin.',
  [ERROR_CATEGORIES.CONFLICT]: 'Dữ liệu đã thay đổi hoặc xảy ra xung đột. Vui lòng tải lại và thử lại.',
  [ERROR_CATEGORIES.RATE_LIMIT]: 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.',
  [ERROR_CATEGORIES.SERVER]: 'Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau ít phút.',
  [ERROR_CATEGORIES.UNKNOWN]: 'Đã xảy ra lỗi không xác định. Vui lòng thử lại sau.',
});

const STATUS_NOT_FOUND_MESSAGE = 'Không tìm thấy dữ liệu hoặc chức năng được yêu cầu.';

const TECHNICAL_LEAK_PATTERNS = [
  /\b(select|insert|update|delete|drop|alter|union)\b\s+.*\b(from|into|table|where)\b/i,
  /\b(sqlstate|syntax error|pg_|ora-|mysql|jdbc|hibernate|prisma|sequelize|typeorm)\b/i,
  /\b(exception|stack\s*trace|traceback|internal server error|nullpointerexception)\b/i,
  /\b(axioserror|typeerror|referenceerror|syntaxerror|rangeerror)\b/i,
  /request failed with status code \d+/i,
  /\b(econnrefused|econnreset|etimedout|enotfound|err_network|err_canceled|econnaborted)\b/i,
  /https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)/i,
  /\bat\s+[^\s(]+\s+\([^)]+:\d+:\d+\)/i,
  /\/api\/v\d+\//i,
];

const hasTechnicalLeak = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return TECHNICAL_LEAK_PATTERNS.some((pattern) => pattern.test(trimmed));
};

const isCancellationError = (error) => {
  if (!error || typeof error !== 'object') return false;
  if (typeof axios.isCancel === 'function' && axios.isCancel(error)) {
    return true;
  }
  return (
    error.code === 'ERR_CANCELED' ||
    error.name === 'CanceledError' ||
    error.name === 'AbortError' ||
    Boolean(error.__CANCEL__)
  );
};

const isTimeoutError = (error, status, code) => {
  if (status === 408 || status === 504) return true;
  if (code === 'GATEWAY_UPSTREAM_TIMEOUT') return true;
  if (!error || typeof error !== 'object') return false;
  const errCode = typeof error.code === 'string' ? error.code.toUpperCase() : '';
  if (errCode === 'ECONNABORTED' || errCode === 'ETIMEDOUT') return true;
  const msg = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return msg.includes('timeout of ') || msg.includes('timed out');
};

const isNetworkError = (error, status) => {
  if (!error || typeof error !== 'object') return false;
  if (status && status > 0) return false;
  if (error.response) return false;
  const errCode = typeof error.code === 'string' ? error.code.toUpperCase() : '';
  if (errCode === 'ERR_NETWORK' || errCode === 'ECONNREFUSED' || errCode === 'ENOTFOUND' || errCode === 'ECONNRESET') {
    return true;
  }
  if (error.isAxiosError && error.request && !error.response) {
    return true;
  }
  const msg = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return msg === 'network error' || msg.includes('failed to fetch') || msg.includes('networkerror');
};

const extractHeaderValue = (headers, key) => {
  if (!headers) return null;
  if (typeof headers.get === 'function') {
    return headers.get(key) || null;
  }
  const lowerKey = key.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lowerKey && v) {
      return String(v);
    }
  }
  return null;
};

const extractFieldErrors = (data) => {
  const fieldErrors = {};
  if (!data || typeof data !== 'object') return fieldErrors;

  const errorObj = data.error && typeof data.error === 'object' ? data.error : data;
  const rawDetails = errorObj.details ?? errorObj.fieldErrors ?? errorObj.errors;

  if (Array.isArray(rawDetails)) {
    for (const item of rawDetails) {
      if (!item || typeof item !== 'object') continue;
      const fieldName = item.field || item.path || item.param || item.name;
      if (!fieldName || typeof fieldName !== 'string') continue;

      const candidateMsg = item.message || item.msg;
      if (typeof candidateMsg === 'string' && candidateMsg.trim() && !hasTechnicalLeak(candidateMsg)) {
        fieldErrors[fieldName] = candidateMsg.trim();
      } else if (typeof item.issue === 'string' && item.issue.trim()) {
        fieldErrors[fieldName] = 'Giá trị không hợp lệ.';
      } else {
        fieldErrors[fieldName] = 'Giá trị không hợp lệ.';
      }
    }
  } else if (rawDetails && typeof rawDetails === 'object') {
    for (const [fieldName, val] of Object.entries(rawDetails)) {
      if (!fieldName) continue;
      if (typeof val === 'string' && val.trim() && !hasTechnicalLeak(val)) {
        fieldErrors[fieldName] = val.trim();
      } else if (Array.isArray(val) && typeof val[0] === 'string' && val[0].trim() && !hasTechnicalLeak(val[0])) {
        fieldErrors[fieldName] = val[0].trim();
      } else {
        fieldErrors[fieldName] = 'Giá trị không hợp lệ.';
      }
    }
  }

  return fieldErrors;
};

const resolveCategoryFromStatus = (status, hasFieldErrors) => {
  if (status === 401) return ERROR_CATEGORIES.AUTHENTICATION;
  if (status === 403) return ERROR_CATEGORIES.PERMISSION;
  if (status === 400 || status === 422) {
    return hasFieldErrors ? ERROR_CATEGORIES.VALIDATION : ERROR_CATEGORIES.VALIDATION;
  }
  if (status === 404) return ERROR_CATEGORIES.BUSINESS;
  if (status === 409) return ERROR_CATEGORIES.CONFLICT;
  if (status === 429) return ERROR_CATEGORIES.RATE_LIMIT;
  if (status === 408 || status === 504) return ERROR_CATEGORIES.TIMEOUT;
  if (status >= 500 && status <= 599) return ERROR_CATEGORIES.SERVER;
  return ERROR_CATEGORIES.UNKNOWN;
};

const extractTechnicalMessage = (error, data) => {
  const envelopeMsg = data?.error?.message || data?.message;
  if (typeof envelopeMsg === 'string' && envelopeMsg.trim()) {
    return envelopeMsg.trim();
  }
  if (typeof error?.message === 'string' && error.message.trim()) {
    return error.message.trim();
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  return '';
};

/**
 * Normalize any frontend/API error into a consistent, safe structure.
 *
 * @param {unknown} error
 * @param {{ context?: string }} [options]
 * @returns {{
 *   category: string,
 *   status: number | null,
 *   code: string | null,
 *   userMessage: string,
 *   fieldErrors: Record<string, string>,
 *   traceId: string | null,
 *   technicalMessage: string,
 *   retryable: boolean,
 *   requiresAuth: boolean,
 *   requiresMfa: boolean,
 *   raw: unknown
 * }}
 */
export const normalizeError = (error, options = {}) => {
  if (isCancellationError(error)) {
    return {
      category: ERROR_CATEGORIES.CANCELLATION,
      status: null,
      code: error?.code || 'ERR_CANCELED',
      userMessage: '',
      fieldErrors: {},
      traceId: null,
      technicalMessage: extractTechnicalMessage(error, null) || 'Request canceled',
      retryable: false,
      requiresAuth: false,
      requiresMfa: false,
      raw: error,
    };
  }

  const response = error && typeof error === 'object' ? error.response : null;
  const rawStatus = response?.status ?? error?.status;
  const status = typeof rawStatus === 'number' && Number.isFinite(rawStatus) ? rawStatus : null;

  const rawData = response?.data;
  const isBlobData =
    rawData &&
    typeof rawData === 'object' &&
    ((typeof Blob !== 'undefined' && rawData instanceof Blob) || typeof rawData.text === 'function');
  const data = rawData && typeof rawData === 'object' && !isBlobData ? rawData : null;
  const errorEnvelope = data?.error && typeof data.error === 'object' ? data.error : null;

  const rawCode =
    errorEnvelope?.code ??
    data?.code ??
    (typeof error?.code === 'string' ? error.code : null);
  const code = typeof rawCode === 'string' && rawCode.trim() ? rawCode.trim() : null;

  const rawReason =
    errorEnvelope?.details?.reason ??
    data?.details?.reason ??
    null;
  const reason = typeof rawReason === 'string' && rawReason.trim() ? rawReason.trim() : null;

  const traceId =
    errorEnvelope?.trace_id ??
    errorEnvelope?.traceId ??
    data?.trace_id ??
    data?.traceId ??
    data?.meta?.request_id ??
    extractHeaderValue(response?.headers, 'x-trace-id') ??
    extractHeaderValue(response?.headers, 'x-request-id') ??
    null;

  const fieldErrors = extractFieldErrors(data);
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const technicalMessage = extractTechnicalMessage(error, data);

  const reasonRegistryEntry = reason ? lookupBusinessError(reason, options) : null;
  const registryEntry = reasonRegistryEntry || lookupBusinessError(code, options);
  const upperCode = code ? code.toUpperCase() : '';

  const requiresMfa = Boolean(
    registryEntry?.requiresMfa ||
    errorEnvelope?.requires_mfa === true ||
    data?.requires_mfa === true ||
    upperCode.includes('MFA_REQUIRED') ||
    upperCode.includes('STEP_UP')
  );

  // Determine category with deterministic priority:
  // 1. Timeout / Network (when no HTTP response or gateway timeout)
  // 2. Verified registry entry category
  // 3. HTTP status mapping
  let category;
  if (isTimeoutError(error, status, upperCode)) {
    category = ERROR_CATEGORIES.TIMEOUT;
  } else if (isNetworkError(error, status)) {
    category = ERROR_CATEGORIES.NETWORK;
  } else if (registryEntry?.category) {
    category = registryEntry.category;
  } else if (status !== null) {
    category = resolveCategoryFromStatus(status, hasFieldErrors);
  } else if (hasFieldErrors) {
    category = ERROR_CATEGORIES.VALIDATION;
  } else {
    category = ERROR_CATEGORIES.UNKNOWN;
  }

  const requiresAuth = Boolean(
    registryEntry?.requiresAuth ||
    category === ERROR_CATEGORIES.AUTHENTICATION ||
    status === 401
  );

  const retryable = Boolean(
    registryEntry?.retryable ??
    (category === ERROR_CATEGORIES.NETWORK ||
      category === ERROR_CATEGORIES.TIMEOUT ||
      category === ERROR_CATEGORIES.RATE_LIMIT ||
      category === ERROR_CATEGORIES.SERVER)
  );

  // Never trust raw error.message or unverified response.data.message directly.
  // Always use verified registry messages or safe category/status fallbacks.
  let userMessage;
  if (registryEntry?.message) {
    userMessage = registryEntry.message;
  } else if (status === 404 && category === ERROR_CATEGORIES.BUSINESS) {
    userMessage = STATUS_NOT_FOUND_MESSAGE;
  } else {
    userMessage = CATEGORY_FALLBACK_MESSAGES[category] || CATEGORY_FALLBACK_MESSAGES[ERROR_CATEGORIES.UNKNOWN];
  }

  return {
    category,
    status,
    code,
    reason,
    userMessage,
    fieldErrors,
    traceId: traceId ? String(traceId) : null,
    technicalMessage,
    retryable,
    requiresAuth,
    requiresMfa,
    raw: error,
  };
};

export const resolveNormalizedError = (error, options = {}) => {
  if (error?.normalizedError && !options?.context) {
    return error.normalizedError;
  }
  return normalizeError(error, options);
};

export const isCancellation = (error) => {
  const normalized = resolveNormalizedError(error);
  return normalized.category === ERROR_CATEGORIES.CANCELLATION;
};

export const getSafeErrorMessage = (error, fallbackMessage = '', options = {}) => {
  const normalized = resolveNormalizedError(error, options);
  if (normalized.category === ERROR_CATEGORIES.CANCELLATION) {
    return '';
  }
  const verifiedBusiness =
    (normalized.reason ? lookupBusinessError(normalized.reason, options) : null) ||
    lookupBusinessError(normalized.code, options);
  if (verifiedBusiness?.message) {
    return verifiedBusiness.message;
  }
  if (typeof fallbackMessage === 'string' && fallbackMessage.trim()) {
    return fallbackMessage;
  }
  return normalized.userMessage || CATEGORY_FALLBACK_MESSAGES[ERROR_CATEGORIES.UNKNOWN];
};

const FORBIDDEN_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isSafeFieldKey = (key) =>
  typeof key === 'string' && key.trim().length > 0 && !FORBIDDEN_FIELD_KEYS.has(key.trim());

const sanitizeFieldMessage = (rawValue) => {
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed) return null;
    return hasTechnicalLeak(trimmed) ? 'Giá trị không hợp lệ.' : trimmed;
  }
  if (Array.isArray(rawValue) && typeof rawValue[0] === 'string') {
    const trimmed = rawValue[0].trim();
    if (!trimmed) return null;
    return hasTechnicalLeak(trimmed) ? 'Giá trị không hợp lệ.' : trimmed;
  }
  return null;
};

const isNonEmptyPlainObject = (value) =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0);

/**
 * Extract sanitized field-level validation errors as `Record<string, string>`.
 * Applies `fieldAliasMap` strictly opt-in without heuristic key conversion.
 *
 * @param {unknown} error
 * @param {Record<string, string> | null} [fieldAliasMap]
 * @returns {Record<string, string>}
 */
export const getFieldErrors = (error, fieldAliasMap = null) => {
  if (!error || typeof error !== 'object' || Array.isArray(error)) {
    return {};
  }
  if (isCancellation(error)) {
    return {};
  }

  let rawFieldErrors = null;
  if (isNonEmptyPlainObject(error.fieldErrors)) {
    rawFieldErrors = error.fieldErrors;
  } else {
    const normalized = resolveNormalizedError(error);
    if (isNonEmptyPlainObject(normalized?.fieldErrors)) {
      rawFieldErrors = normalized.fieldErrors;
    } else if (error.response === undefined) {
      rawFieldErrors = extractFieldErrors(error);
    }
  }

  if (!rawFieldErrors || typeof rawFieldErrors !== 'object') {
    return {};
  }

  const hasAliasMap =
    fieldAliasMap && typeof fieldAliasMap === 'object' && !Array.isArray(fieldAliasMap);
  const result = {};

  for (const [rawKey, rawVal] of Object.entries(rawFieldErrors)) {
    if (!isSafeFieldKey(rawKey)) continue;
    const sourceKey = rawKey.trim();
    const safeMessage = sanitizeFieldMessage(rawVal);
    if (!safeMessage) continue;

    let targetKey = sourceKey;
    if (hasAliasMap && Object.prototype.hasOwnProperty.call(fieldAliasMap, sourceKey)) {
      const alias = fieldAliasMap[sourceKey];
      if (!isSafeFieldKey(alias)) continue;
      targetKey = alias.trim();
    }

    if (!Object.prototype.hasOwnProperty.call(result, targetKey)) {
      result[targetKey] = safeMessage;
    }
  }

  return result;
};

export default normalizeError;
