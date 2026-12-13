import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_KEYS = Object.freeze({
  ACCESS_TOKEN: 'taca_access_token',
  REFRESH_TOKEN: 'taca_refresh_token',
  USER: 'taca_user',
  LAST_ACCOUNT: 'taca_last_account',
  GUEST_CART: 'taca_guest_cart',
  SEARCH_HISTORY: 'taca_search_history',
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
    }
    if (refreshToken) {
      tasks.push(secureSet(STORAGE_KEYS.REFRESH_TOKEN, refreshToken));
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
  clearSession: async () => {
    await Promise.all([
      secureDelete(STORAGE_KEYS.ACCESS_TOKEN),
      secureDelete(STORAGE_KEYS.REFRESH_TOKEN),
      secureDelete(STORAGE_KEYS.USER),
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
