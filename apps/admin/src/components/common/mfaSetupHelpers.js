const BASE32_SECRET_REGEX = /^[A-Z2-7]+=*$/i;

/**
 * Parse and validate an `otpauth://totp/...` provisioning URI without leaking secrets or using regex extraction.
 * Returns `{ valid: false }` for missing, malformed, non-TOTP, or secret-less URIs.
 * @param {unknown} rawUri
 */
export const parseOtpAuthUri = (rawUri) => {
  const empty = {
    valid: false,
    uri: '',
    secret: '',
    issuer: '',
    algorithm: '',
    digits: '',
    period: '',
  };

  if (typeof rawUri !== 'string') return empty;
  const trimmed = rawUri.trim();
  if (!trimmed) return empty;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return empty;
  }

  if (parsed.protocol !== 'otpauth:' || parsed.hostname.toLowerCase() !== 'totp') {
    return empty;
  }

  const secret = (parsed.searchParams.get('secret') || '').trim();
  if (!secret || !BASE32_SECRET_REGEX.test(secret)) {
    return empty;
  }

  return {
    valid: true,
    uri: trimmed,
    secret,
    issuer: (parsed.searchParams.get('issuer') || '').trim(),
    algorithm: (parsed.searchParams.get('algorithm') || '').trim().toUpperCase(),
    digits: (parsed.searchParams.get('digits') || '').trim(),
    period: (parsed.searchParams.get('period') || '').trim(),
  };
};

/**
 * Compute remaining seconds until `expiresAt`.
 * Returns `null` when `expiresAt` is missing or invalid (never invents a fallback TTL).
 * @param {unknown} expiresAt
 * @param {number} [nowMs]
 */
export const getRemainingSeconds = (expiresAt, nowMs = Date.now()) => {
  if (!expiresAt || (typeof expiresAt !== 'string' && typeof expiresAt !== 'number' && !(expiresAt instanceof Date))) {
    return null;
  }
  const expiresMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return null;
  return Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));
};

/**
 * Format remaining seconds as `mm:ss`.
 * @param {number} totalSeconds
 */
export const formatRemainingTime = (totalSeconds) => {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds)) return '';
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};
