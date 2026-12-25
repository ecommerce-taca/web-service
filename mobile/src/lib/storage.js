import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_KEYS = Object.freeze({
  ACCESS_TOKEN: 'taca_access_token',
  REFRESH_TOKEN: 'taca_refresh_token',
  USER: 'taca_user',
  LAST_ACCOUNT: 'taca_last_account',
  GUEST_CART: 'taca_guest_cart',
  CART_ID: 'taca_cart_id',
  CART_ITEM_META: 'taca_cart_item_meta',
  SEARCH_HISTORY: 'taca_search_history',
  FOLLOWING_SHOPS: 'taca_following_shops',
  FAVORITES: 'taca_favorite_products',
  MOCK_ADDRESSES: 'taca_mock_addresses',
  SUBMITTED_REVIEWS: 'taca_buyer_submitted_reviews',
  MOCK_NOTIFICATIONS: 'taca_mock_notifications',
  MOCK_NOTIFICATION_PREFS: 'taca_mock_notification_prefs',
  MOCK_ORDERS: 'taca_mock_orders',
  MOCK_PAYMENTS: 'taca_mock_payments',
  SAVED_VOUCHERS: 'taca_saved_vouchers',
});

const isWebPlatform = Platform.OS === 'web';

const secureGet = async (key) => {
  try {
    if (isWebPlatform) {
      return await AsyncStorage.getItem(key);
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
};

const secureSet = async (key, value) => {
  if (value === undefined || value === null) return;
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  if (isWebPlatform) {
    await AsyncStorage.setItem(key, serialized);
    return;
  }
  await SecureStore.setItemAsync(key, serialized);
};

const secureDelete = async (key) => {
  try {
    if (isWebPlatform) {
      await AsyncStorage.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore cleanup errors
  }
};

export const tokenStorage = {
  getAccessToken: () => secureGet(STORAGE_KEYS.ACCESS_TOKEN),
  getRefreshToken: () => secureGet(STORAGE_KEYS.REFRESH_TOKEN),
  setTokens: async ({ accessToken, refreshToken }) => {
    const tasks = [];
    if (accessToken) {
      tasks.push(secureSet(STORAGE_KEYS.ACCESS_TOKEN, accessToken));
    } else if (accessToken === null) {
      tasks.push(secureDelete(STORAGE_KEYS.ACCESS_TOKEN));
    }
    if (refreshToken) {
      tasks.push(secureSet(STORAGE_KEYS.REFRESH_TOKEN, refreshToken));
    } else if (refreshToken === null) {
      tasks.push(secureDelete(STORAGE_KEYS.REFRESH_TOKEN));
    }
    await Promise.all(tasks);
  },
  getUser: async () => {
    const raw = await secureGet(STORAGE_KEYS.USER);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  setUser: (user) => secureSet(STORAGE_KEYS.USER, user),
  clearAccountCaches: async () => {
    await Promise.all([
      AsyncStorage.removeItem(STORAGE_KEYS.SUBMITTED_REVIEWS).catch(() => {}),
      AsyncStorage.removeItem(STORAGE_KEYS.CART_ID).catch(() => {}),
      AsyncStorage.removeItem(STORAGE_KEYS.CART_ITEM_META).catch(() => {}),
      AsyncStorage.removeItem(STORAGE_KEYS.SEARCH_HISTORY).catch(() => {}),
    ]);
  },
  clearSession: async () => {
    await Promise.all([
      secureDelete(STORAGE_KEYS.ACCESS_TOKEN),
      secureDelete(STORAGE_KEYS.REFRESH_TOKEN),
      secureDelete(STORAGE_KEYS.USER),
      tokenStorage.clearAccountCaches(),
    ]);
  },
};

export const appStorage = {
  getJSON: async (key, fallback = null) => {
    try {
      const raw = await AsyncStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  setJSON: async (key, value) => {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  },
  remove: (key) => AsyncStorage.removeItem(key),
};

const MAX_RECENT_SEARCHES = 10;

export const recentSearchStorage = {
  getAll: async () => {
    const items = await appStorage.getJSON(STORAGE_KEYS.SEARCH_HISTORY, []);
    return Array.isArray(items) ? items : [];
  },
  add: async (keyword) => {
    const trimmed = String(keyword || '').trim();
    if (!trimmed) return [];
    const current = await recentSearchStorage.getAll();
    const deduped = current.filter(
      (item) => item.toLowerCase() !== trimmed.toLowerCase()
    );
    const next = [trimmed, ...deduped].slice(0, MAX_RECENT_SEARCHES);
    await appStorage.setJSON(STORAGE_KEYS.SEARCH_HISTORY, next);
    return next;
  },
  remove: async (keyword) => {
    const current = await recentSearchStorage.getAll();
    const next = current.filter(
      (item) => item.toLowerCase() !== String(keyword || '').toLowerCase()
    );
    await appStorage.setJSON(STORAGE_KEYS.SEARCH_HISTORY, next);
    return next;
  },
  clear: async () => {
    await appStorage.remove(STORAGE_KEYS.SEARCH_HISTORY);
    return [];
  },
};

export const followingShopStorage = {
  getIds: async () => {
    const ids = await appStorage.getJSON(STORAGE_KEYS.FOLLOWING_SHOPS, ['shop-taca-audio']);
    return Array.isArray(ids) ? ids : [];
  },
  follow: async (shopId) => {
    const ids = await followingShopStorage.getIds();
    if (ids.includes(shopId)) return ids;
    const next = [...ids, shopId];
    await appStorage.setJSON(STORAGE_KEYS.FOLLOWING_SHOPS, next);
    return next;
  },
  unfollow: async (shopId) => {
    const ids = await followingShopStorage.getIds();
    const next = ids.filter((id) => id !== shopId);
    await appStorage.setJSON(STORAGE_KEYS.FOLLOWING_SHOPS, next);
    return next;
  },
};
