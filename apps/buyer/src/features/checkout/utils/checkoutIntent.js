export const CHECKOUT_INTENT_KEY = 'taca_checkout_intent';

export const CHECKOUT_INTENT_MODES = {
  BUY_NOW: 'BUY_NOW',
  CART_CHECKOUT: 'CART_CHECKOUT',
};

const CHECKOUT_INTENT_TTL_MS = 24 * 60 * 60 * 1000;

const isAnonymousAuthMarker = (key) =>
  key === '__token__' || key === '__authenticated__';

const getIntentStorage = () => {
  if (typeof window === 'undefined') return null;
  try {
    if (window.sessionStorage) return window.sessionStorage;
  } catch {
    // ignore storage access errors
  }
  try {
    if (window.localStorage) return window.localStorage;
  } catch {
    // ignore storage access errors
  }
  return null;
};

const normalizeIntentItem = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const productId = String(raw.productId || raw.product_id || '').trim();
  const skuId = String(raw.skuId || raw.sku_id || raw.sku || '').trim();
  const parsedQty = Math.trunc(Number(raw.quantity));

  if (!productId || !skuId || !Number.isFinite(parsedQty) || parsedQty < 1) {
    return null;
  }

  const quantity = Math.min(999, parsedQty);
  const price = Number(raw.price ?? raw.unit_price_snapshot ?? 0);
  const itemId = raw.itemId || raw.item_id || raw.id || null;

  return {
    itemId: itemId ? String(itemId) : null,
    productId,
    skuId,
    shopId: String(raw.shopId || raw.shop_id || ''),
    quantity,
    name: String(raw.name || raw.title_snapshot || 'Sản phẩm'),
    variant: String(raw.variant || raw.sku_label_snapshot || 'Tiêu chuẩn'),
    price: Number.isFinite(price) && price >= 0 ? price : 0,
    image: typeof raw.image === 'string' ? raw.image : '',
    shopName: typeof raw.shopName === 'string' ? raw.shopName : '',
  };
};

export const saveCheckoutIntent = ({
  mode,
  items = [],
  ownerKey = null,
  now = Date.now(),
  ttlMs = CHECKOUT_INTENT_TTL_MS,
}) => {
  if (
    mode !== CHECKOUT_INTENT_MODES.BUY_NOW &&
    mode !== CHECKOUT_INTENT_MODES.CART_CHECKOUT
  ) {
    return null;
  }

  const normalizedItems = (Array.isArray(items) ? items : [])
    .map(normalizeIntentItem)
    .filter(Boolean);

  if (normalizedItems.length === 0) {
    return null;
  }

  const finalItems =
    mode === CHECKOUT_INTENT_MODES.BUY_NOW ? [normalizedItems[0]] : normalizedItems;

  const intent = {
    mode,
    items: finalItems,
    ownerKey: ownerKey ? String(ownerKey) : null,
    createdAt: now,
    updatedAt: now,
    expiresAt: now + ttlMs,
  };

  const storage = getIntentStorage();
  if (storage) {
    try {
      storage.setItem(CHECKOUT_INTENT_KEY, JSON.stringify(intent));
    } catch {
      // ignore storage quota errors
    }
  }

  return intent;
};

const validateCheckoutIntent = (
  raw,
  { now = Date.now(), ownerKey = null } = {}
) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, intent: null, reason: 'INVALID_FORMAT' };
  }

  if (
    raw.mode !== CHECKOUT_INTENT_MODES.BUY_NOW &&
    raw.mode !== CHECKOUT_INTENT_MODES.CART_CHECKOUT
  ) {
    return { valid: false, intent: null, reason: 'INVALID_FORMAT' };
  }

  if (!Array.isArray(raw.items) || raw.items.length === 0) {
    return { valid: false, intent: null, reason: 'EMPTY_ITEMS' };
  }

  if (raw.mode === CHECKOUT_INTENT_MODES.BUY_NOW && raw.items.length !== 1) {
    return { valid: false, intent: null, reason: 'INVALID_FORMAT' };
  }

  const normalizedItems = raw.items.map(normalizeIntentItem);
  if (normalizedItems.some((item) => item === null)) {
    return { valid: false, intent: null, reason: 'INVALID_FORMAT' };
  }

  const expiresAt = Number(raw.expiresAt);
  const createdAt = Number(raw.createdAt);
  if (!Number.isFinite(expiresAt) || !Number.isFinite(createdAt) || now > expiresAt) {
    return { valid: false, intent: null, reason: 'EXPIRED' };
  }

  const intentOwner = raw.ownerKey ? String(raw.ownerKey) : null;
  const currentOwner = ownerKey ? String(ownerKey) : null;
  if (
    intentOwner &&
    currentOwner &&
    !isAnonymousAuthMarker(intentOwner) &&
    !isAnonymousAuthMarker(currentOwner) &&
    intentOwner !== currentOwner
  ) {
    return { valid: false, intent: null, reason: 'FOREIGN_OWNER' };
  }

  return {
    valid: true,
    intent: {
      mode: raw.mode,
      items: normalizedItems,
      ownerKey: intentOwner,
      createdAt,
      updatedAt: Number(raw.updatedAt) || createdAt,
      expiresAt,
    },
    reason: null,
  };
};

export const readCheckoutIntentRaw = () => {
  const storage = getIntentStorage();
  if (!storage) return null;
  try {
    return storage.getItem(CHECKOUT_INTENT_KEY) || null;
  } catch {
    return null;
  }
};

export const parseCheckoutIntentRaw = (
  rawText,
  { now = Date.now(), ownerKey = null } = {}
) => {
  if (!rawText) {
    return { valid: false, intent: null, reason: 'MISSING' };
  }

  try {
    const parsed = JSON.parse(rawText);
    return validateCheckoutIntent(parsed, { now, ownerKey });
  } catch {
    return { valid: false, intent: null, reason: 'INVALID_FORMAT' };
  }
};

export const getCheckoutIntent = ({ now = Date.now(), ownerKey = null } = {}) =>
  parseCheckoutIntentRaw(readCheckoutIntentRaw(), { now, ownerKey });

export const clearCheckoutIntent = () => {
  const storage = getIntentStorage();
  if (!storage) return;
  try {
    storage.removeItem(CHECKOUT_INTENT_KEY);
  } catch {
    // ignore storage errors
  }
};

export const promoteCheckoutIntentOwner = (prevOwner, nextOwner) => {
  if (!nextOwner) return;
  const storage = getIntentStorage();
  if (!storage) return;

  try {
    const rawText = storage.getItem(CHECKOUT_INTENT_KEY);
    if (!rawText) return;
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return;
    if (!parsed.ownerKey || parsed.ownerKey === prevOwner || isAnonymousAuthMarker(parsed.ownerKey)) {
      storage.setItem(
        CHECKOUT_INTENT_KEY,
        JSON.stringify({
          ...parsed,
          ownerKey: String(nextOwner),
          updatedAt: Date.now(),
        })
      );
    }
  } catch {
    // ignore storage errors
  }
};

export const syncCheckoutIntentServerItem = ({
  productId,
  skuId,
  itemId,
  ownerKey = null,
}) => {
  if (!productId || !skuId) return;
  const storage = getIntentStorage();
  if (!storage) return;

  try {
    const rawText = storage.getItem(CHECKOUT_INTENT_KEY);
    if (!rawText) return;
    const parsed = JSON.parse(rawText);
    if (!parsed || !Array.isArray(parsed.items)) return;

    let changed = false;
    const nextItems = parsed.items.map((item) => {
      if (
        String(item.productId) === String(productId) &&
        String(item.skuId) === String(skuId)
      ) {
        changed = true;
        return {
          ...item,
          itemId: itemId ? String(itemId) : item.itemId,
        };
      }
      return item;
    });

    if (changed || (ownerKey && !parsed.ownerKey)) {
      storage.setItem(
        CHECKOUT_INTENT_KEY,
        JSON.stringify({
          ...parsed,
          items: nextItems,
          ownerKey: parsed.ownerKey || (ownerKey ? String(ownerKey) : null),
          updatedAt: Date.now(),
        })
      );
    }
  } catch {
    // ignore storage errors
  }
};

const toCheckoutUiItemFromIntent = (intentItem) => {
  const id = intentItem.itemId || `${intentItem.productId}-${intentItem.skuId}`;
  return {
    id,
    itemId: intentItem.itemId || id,
    productId: intentItem.productId,
    skuId: intentItem.skuId,
    sku: intentItem.skuId,
    shopId: intentItem.shopId || '',
    name: intentItem.name || 'Sản phẩm',
    variant: intentItem.variant || 'Tiêu chuẩn',
    price: intentItem.price || 0,
    lineTotal: (intentItem.price || 0) * intentItem.quantity,
    quantity: intentItem.quantity,
    available: true,
    availabilityStatus: 'AVAILABLE',
    image: intentItem.image || '',
    shopName: intentItem.shopName || '',
  };
};

const findMatchingCartItem = (intentItem, cartItems) =>
  cartItems.find(
    (c) =>
      (intentItem.itemId &&
        String(c.id || c.itemId || '') === String(intentItem.itemId)) ||
      (String(c.productId || c.product_id || '') === String(intentItem.productId) &&
        String(c.skuId || c.sku_id || c.sku || '') === String(intentItem.skuId))
  );

/**
 * Khôi phục danh sách sản phẩm thanh toán từ Checkout Intent + dữ liệu giỏ hàng hiện tại:
 * - Không bao giờ fallback sang toàn bộ giỏ hàng nếu intent thiếu/không hợp lệ.
 * - BUY_NOW: chỉ trả đúng 1 sản phẩm đã chọn, giữ nguyên số lượng người dùng bấm Mua ngay,
 *   lấy giá/ảnh/tồn kho/itemId mới nhất từ server nếu đã đồng bộ.
 * - CART_CHECKOUT: chỉ trả đúng các sản phẩm đã tích chọn, lấy số lượng/giá/trạng thái mới nhất từ cart.
 */
export const resolveCheckoutItemsFromIntent = ({
  intentResult,
  cartItems = [],
  cartLoading = false,
  isAuthenticated = false,
}) => {
  if (!intentResult?.valid || !intentResult.intent) {
    return {
      mode: null,
      items: [],
      errorReason: intentResult?.reason || 'MISSING',
    };
  }

  const { mode, items: intentItems } = intentResult.intent;
  const safeCartItems = Array.isArray(cartItems) ? cartItems : [];

  if (mode === CHECKOUT_INTENT_MODES.BUY_NOW) {
    const target = intentItems[0];
    const matched = findMatchingCartItem(target, safeCartItems);
    if (matched) {
      if (matched.available === false) {
        return { mode, items: [], errorReason: 'UNAVAILABLE_ITEMS' };
      }
      const unitPrice = Number(matched.price ?? target.price ?? 0);
      const qty = target.quantity;
      return {
        mode,
        items: [
          {
            ...matched,
            quantity: qty,
            lineTotal: unitPrice * qty,
          },
        ],
        errorReason: null,
      };
    }
    return {
      mode,
      items: [toCheckoutUiItemFromIntent(target)],
      errorReason: null,
    };
  }

  // CART_CHECKOUT
  const resolved = [];
  for (const target of intentItems) {
    const matched = findMatchingCartItem(target, safeCartItems);
    if (matched) {
      if (matched.available !== false) {
        resolved.push(matched);
      }
    } else if (cartLoading || (!isAuthenticated && safeCartItems.length === 0)) {
      resolved.push(toCheckoutUiItemFromIntent(target));
    }
  }

  if (resolved.length === 0) {
    return {
      mode,
      items: [],
      errorReason: 'EMPTY_MATCHED_ITEMS',
    };
  }

  return {
    mode,
    items: resolved,
    errorReason: null,
  };
};

export const CHECKOUT_GROUP_RECOVERY_KEY = 'taca_checkout_group_recovery';
const CHECKOUT_GROUP_RECOVERY_TTL_MS = 30 * 60 * 1000;

const getSessionOnlyStorage = () => {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage || null;
  } catch {
    return null;
  }
};

export const resolveRecoveryOwnerKey = (user) => {
  if (!user || typeof user !== 'object') return null;
  const raw = user.id ?? user.user_id ?? null;
  if (raw === null || raw === undefined) return null;
  const normalized = String(raw).trim();
  if (!normalized || normalized === 'authenticated' || normalized.includes('@')) {
    return null;
  }
  return normalized;
};

export const saveCheckoutGroupRecovery = ({
  ownerKey = null,
  checkoutGroupId = null,
  paymentId = null,
  orders = [],
  status = 'PENDING',
  expiresAt = null,
  now = Date.now(),
} = {}) => {
  const safeOwnerKey = ownerKey === null || ownerKey === undefined ? '' : String(ownerKey).trim();
  if (!safeOwnerKey || safeOwnerKey === 'authenticated' || safeOwnerKey.includes('@')) return null;
  if (!checkoutGroupId && !paymentId) return null;
  const storage = getSessionOnlyStorage();
  if (!storage) return null;
  const safeOrders = (Array.isArray(orders) ? orders : [])
    .map((o) => {
      const orderId = o?.orderId ?? o?.order_id ?? o?.id ?? null;
      if (!orderId) return null;
      return {
        orderId: String(orderId),
        orderNumber: String(o?.orderNumber ?? o?.order_number ?? ''),
        shopId: o?.shopId ?? o?.shop_id ? String(o.shopId ?? o.shop_id) : null,
        status: o?.status ? String(o.status) : null,
      };
    })
    .filter(Boolean);
  const payload = {
    ownerKey: safeOwnerKey,
    checkoutGroupId: checkoutGroupId ? String(checkoutGroupId) : null,
    paymentId: paymentId ? String(paymentId) : null,
    orders: safeOrders,
    status: String(status || 'PENDING'),
    expiresAt: typeof expiresAt === 'string' ? expiresAt : null,
    updatedAt: now,
    ttlExpiresAt: now + CHECKOUT_GROUP_RECOVERY_TTL_MS,
  };
  try {
    storage.setItem(CHECKOUT_GROUP_RECOVERY_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
};

export const loadCheckoutGroupRecovery = ({ ownerKey = null, now = Date.now() } = {}) => {
  const safeOwnerKey = ownerKey === null || ownerKey === undefined ? '' : String(ownerKey).trim();
  if (!safeOwnerKey || safeOwnerKey === 'authenticated' || safeOwnerKey.includes('@')) return null;
  const storage = getSessionOnlyStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(CHECKOUT_GROUP_RECOVERY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.ttlExpiresAt && Number(parsed.ttlExpiresAt) <= now) {
      storage.removeItem(CHECKOUT_GROUP_RECOVERY_KEY);
      return null;
    }
    if (!parsed.ownerKey || String(parsed.ownerKey) !== safeOwnerKey) {
      return null;
    }
    if (!parsed.checkoutGroupId && !parsed.paymentId) return null;
    return parsed;
  } catch {
    return null;
  }
};

export const clearCheckoutGroupRecovery = (ownerKey = null) => {
  const storage = getSessionOnlyStorage();
  if (!storage) return;
  try {
    if (ownerKey !== null && ownerKey !== undefined && String(ownerKey).trim()) {
      const raw = storage.getItem(CHECKOUT_GROUP_RECOVERY_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.ownerKey && String(parsed.ownerKey) !== String(ownerKey).trim()) {
        return;
      }
    }
    storage.removeItem(CHECKOUT_GROUP_RECOVERY_KEY);
  } catch {
    // ignore storage access errors
  }
};
