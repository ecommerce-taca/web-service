const defaultKeyGenerator = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
};

/**
 * Tạo fingerprint ổn định cho payload checkout để biết khi nào retry là cùng một thao tác.
 * session_id chỉ dùng để phân tách fingerprint giữa các user/phiên trên client (không chứa token/PII).
 */
export const buildCheckoutFingerprint = (payload = {}) => {
  const itemIds = Array.isArray(payload.selected_item_ids)
    ? [...payload.selected_item_ids.map(String)].sort()
    : [];
  const voucherIds = Array.isArray(payload.voucher_ids)
    ? [...payload.voucher_ids.map(String)].sort()
    : [];
  const itemsDigest = Array.isArray(payload.items_digest)
    ? [...payload.items_digest]
        .map((item) => ({
          id: String(item?.id || item?.item_id || item?.sku_id || ''),
          quantity: Number(item?.quantity ?? 1),
          price: Number(item?.price ?? item?.unitPrice ?? item?.unit_price_snapshot ?? 0),
        }))
        .sort((a, b) => a.id.localeCompare(b.id) || a.quantity - b.quantity || a.price - b.price)
    : [];

  return JSON.stringify({
    session_id: payload.session_id ? String(payload.session_id) : '',
    cart_id: payload.cart_id ? String(payload.cart_id) : '',
    selected_item_ids: itemIds,
    items_digest: itemsDigest,
    address_id: payload.address_id ? String(payload.address_id) : '',
    payment_method: payload.payment_method ? String(payload.payment_method).toUpperCase() : '',
    voucher_ids: voucherIds,
    quote_token: payload.quote_token ? String(payload.quote_token).trim() : '',
    note: payload.note ? String(payload.note) : '',
  });
};

/**
 * Giữ nguyên Idempotency-Key khi kết quả request trước chưa rõ ràng (timeout, network error, 5xx, CHECKOUT_IN_PROGRESS).
 * Trả false khi lỗi nghiệp vụ rõ ràng (400, 404, 422, CHECKOUT_IDEMPOTENCY_CONFLICT...) để lần submit sau tạo key mới.
 */
export const shouldPreserveIdempotencyKey = (err) => {
  if (!err?.response) return true;
  const status = Number(err.response.status);
  const errorCode = err.response?.data?.error?.code || err.response?.data?.code;
  if (status >= 500 || status === 429) return true;
  if (status === 409 && errorCode === 'CHECKOUT_IN_PROGRESS') return true;
  return false;
};

/**
 * Theo dõi Idempotency-Key theo payload và user/session identity của một phiên thử checkout.
 */
export const createCheckoutAttemptTracker = (keyGenerator = defaultKeyGenerator) => {
  let activeSessionId = null;
  let activeFingerprint = null;
  let activeKey = null;

  const clear = () => {
    activeFingerprint = null;
    activeKey = null;
  };

  const syncSession = (sessionId) => {
    const normalized = sessionId ? String(sessionId) : null;
    if (!normalized) {
      activeSessionId = null;
      clear();
      return;
    }
    if (activeSessionId !== normalized) {
      activeSessionId = normalized;
      clear();
    }
  };

  return {
    syncSession,
    getKeyForPayload(payload = {}) {
      if (payload && 'session_id' in payload) {
        syncSession(payload.session_id);
      }
      const fingerprint = buildCheckoutFingerprint({
        ...payload,
        session_id: payload?.session_id ?? activeSessionId ?? '',
      });
      if (activeKey && activeFingerprint === fingerprint) {
        return activeKey;
      }
      activeFingerprint = fingerprint;
      activeKey = keyGenerator();
      return activeKey;
    },
    clear,
    getCurrentState() {
      return {
        sessionId: activeSessionId,
        fingerprint: activeFingerprint,
        key: activeKey,
      };
    },
  };
};
