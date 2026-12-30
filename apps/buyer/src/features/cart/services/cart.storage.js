const STORAGE_KEY = 'taca_cart_items';
const GUEST_CART_KEY = 'taca_guest_cart_items';
const CART_ID_KEY = 'taca_cart_id';
export const META_CACHE_KEY = 'taca_cart_item_meta';
const PENDING_BUY_NOW_KEY = 'taca_pending_buy_now';

export const hasAccessToken = () =>
  typeof window !== 'undefined' && Boolean(localStorage.getItem('taca_access_token'));

export const getStoredCartId = () => {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(CART_ID_KEY) || null;
  } catch {
    return null;
  }
};

export const saveStoredCartId = (cartId) => {
  if (typeof window === 'undefined') return;
  try {
    if (cartId) {
      localStorage.setItem(CART_ID_KEY, String(cartId));
    } else {
      localStorage.removeItem(CART_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

export const getStoredLocalCart = () => {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) return null;
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveStoredLocalCart = (items) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.isArray(items) ? items : []));
  } catch {
    // ignore storage errors
  }
};

export const getStoredGuestCart = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveStoredGuestCart = (items) => {
  if (typeof window === 'undefined') return;
  try {
    const list = Array.isArray(items) ? items : [];
    if (list.length === 0) {
      localStorage.removeItem(GUEST_CART_KEY);
    } else {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage errors
  }
};

export const clearStoredGuestCart = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(GUEST_CART_KEY);
  } catch {
    // ignore storage errors
  }
};

export const getItemMetaCache = () => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(META_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const getPendingBuyNow = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PENDING_BUY_NOW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

export const savePendingBuyNow = (item) => {
  if (typeof window === 'undefined') return;
  try {
    if (item && typeof item === 'object') {
      localStorage.setItem(PENDING_BUY_NOW_KEY, JSON.stringify(item));
    } else {
      localStorage.removeItem(PENDING_BUY_NOW_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

export const clearPendingBuyNow = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PENDING_BUY_NOW_KEY);
  } catch {
    // ignore storage errors
  }
};

export const saveItemMeta = (skuId, meta) => {
  if (typeof window === 'undefined' || !skuId) return;
  try {
    const current = getItemMetaCache();
    const existing = current[String(skuId)] || {};
    const nextEntry = {
      image: meta?.image || existing.image || '',
      shopName: meta?.shopName || existing.shopName || '',
      variant: meta?.variant || existing.variant || '',
    };
    const skuCode = String(meta?.skuCode || existing.skuCode || '').trim();
    if (skuCode) {
      nextEntry.skuCode = skuCode;
    }
    current[String(skuId)] = nextEntry;
    localStorage.setItem(META_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
};
