/**
 * Pure validation, masking, and payload helpers for Seller Onboarding Step 1 (tax_code).
 * Ensures masked placeholders (e.g. "**********9999") are never treated as real tax codes
 * or sent to the backend API.
 */

export const TAX_CODE_REGEX = /^\d{10,14}$/;
export const MASKED_CHAR_REGEX = /[*•]/;

/**
 * Strip non-digits during direct numeric user typing and cap length at 14 digits.
 */
export const sanitizeTaxCodeInput = (value) =>
  String(value || '')
    .replace(/\D/g, '')
    .slice(0, 14);

/**
 * Strict check: a real Vietnamese tax code must be exactly 10–14 numeric digits.
 */
export const isValidTaxCode = (value) => {
  if (typeof value !== 'string') return false;
  return TAX_CODE_REGEX.test(value.trim());
};

/**
 * Detect whether a string looks like a masked tax code placeholder.
 */
export const isMaskedTaxCode = (value) => {
  if (typeof value !== 'string') return false;
  return MASKED_CHAR_REGEX.test(value);
};

/**
 * Mask a raw tax code keeping only the last 4 digits visible (never exposes full value).
 */
export const maskTaxCode = (rawValue) => {
  const digits = sanitizeTaxCodeInput(rawValue);
  if (!digits) return '';
  if (digits.length <= 4) return '*'.repeat(digits.length);
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
};

/**
 * Validate Step 1 tax_code state distinguishing:
 * - Case A: tax code already saved on backend (`taxCodeMasked` present) & not editing -> valid without sending `tax_code`.
 * - Case B: no saved tax code -> required, 10–14 numeric digits.
 * - Editing mode (`isEditingTaxCode === true`): user must supply a valid 10–14 digit replacement or cancel.
 */
export const validateOnboardingTaxCode = ({
  taxCode = '',
  taxCodeMasked = '',
  isEditingTaxCode = false,
} = {}) => {
  const raw = String(taxCode ?? '').trim();
  const hasSaved = Boolean(String(taxCodeMasked ?? '').trim());

  if (raw.length > 0) {
    if (isMaskedTaxCode(raw) || !isValidTaxCode(raw)) {
      return {
        ok: false,
        taxCodeToSend: undefined,
        error: 'Mã số thuế doanh nghiệp phải gồm 10 đến 14 chữ số.',
      };
    }
    return { ok: true, taxCodeToSend: raw };
  }

  if (isEditingTaxCode && hasSaved) {
    return {
      ok: false,
      taxCodeToSend: undefined,
      error: 'Vui lòng nhập đầy đủ mã số thuế mới (10–14 chữ số) hoặc nhấn "Hủy thay đổi" để giữ nguyên mã đã lưu.',
    };
  }

  if (hasSaved) {
    return { ok: true, taxCodeToSend: undefined };
  }

  return {
    ok: false,
    taxCodeToSend: undefined,
    error: 'Vui lòng nhập mã số thuế doanh nghiệp (10–14 chữ số).',
  };
};

/**
 * Build the PUT /seller/onboarding/profile payload.
 * Only includes `tax_code` when a genuine valid 10–14 digit value is provided.
 * Never strips mask characters into partial digits (e.g. "**********9999" -> "9999").
 */
export const buildOnboardingProfilePayload = ({
  name,
  business_name,
  tax_code,
  description,
  logo_object_key,
} = {}) => {
  const payload = {
    name,
    business_name,
    description,
  };
  if (logo_object_key !== undefined) {
    payload.logo_object_key = logo_object_key;
  }

  const rawTax = typeof tax_code === 'string' ? tax_code.trim() : '';
  if (rawTax && !isMaskedTaxCode(rawTax) && isValidTaxCode(rawTax)) {
    payload.tax_code = rawTax;
  }

  return payload;
};

/**
 * Compare editable Step 1 text fields against the last loaded/saved snapshot.
 */
export const isProfileUnchanged = (profileForm, savedSnapshot) => {
  if (!savedSnapshot || !profileForm) return false;
  return (
    String(profileForm.name || '').trim() === String(savedSnapshot.name || '').trim() &&
    String(profileForm.business_name || '').trim() === String(savedSnapshot.business_name || '').trim() &&
    String(profileForm.description || '') === String(savedSnapshot.description || '')
  );
};

/**
 * Detect whether a backend error from PUT /seller/onboarding/profile indicates that
 * the server strictly requires `tax_code` even when a masked value already exists.
 */
export const isBackendTaxCodeRequiredError = (err) => {
  const status = err?.response?.status ?? err?.status;
  if (status !== 400 && status !== 422) return false;
  const errObj = err?.response?.data?.error || err?.response?.data || {};
  const errCode = String(errObj?.code || err?.code || err?.normalizedError?.code || '').toUpperCase();
  if (errCode === 'PROFILE_INVALID') {
    return true;
  }
  const details = errObj?.details || err?.details;
  if (details && typeof details === 'object' && ('tax_code' in details || 'taxCode' in details)) {
    return true;
  }
  const msg = String(errObj?.message || err?.message || '').toLowerCase();
  return msg.includes('tax_code') || msg.includes('tax code') || msg.includes('mã số thuế');
};
