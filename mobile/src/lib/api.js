import { Platform } from 'react-native';
import {
  createApiClient,
  createResponseEnvelope,
  unwrapApiResponse,
} from '../../../shared/utils/create-api-client';
import {
  getSafeErrorMessage,
  isCancellation,
  normalizeError,
} from '../../../shared/utils/error-normalizer';
import { tokenStorage } from './storage';

const DEFAULT_DEV_API_URL =
  Platform.OS === 'android'
    ? 'http://10.0.2.2:8081/api/v1'
    : 'http://localhost:8081/api/v1';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || DEFAULT_DEV_API_URL
).replace(/\/+$/, '');

export const isMockMode = () => {
  const flag = String(process.env.EXPO_PUBLIC_USE_MOCK || '').toLowerCase();
  return flag === 'true' || flag === '1';
};

const resolveTimeoutMs = () => {
  const raw = process.env.EXPO_PUBLIC_API_TIMEOUT;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 15000;
};

const logoutListeners = new Set();

export const registerAuthLogoutListener = (listener) => {
  if (typeof listener !== 'function') return () => {};
  logoutListeners.add(listener);
  return () => {
    logoutListeners.delete(listener);
  };
};

const notifyAuthLogout = () => {
  logoutListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore individual listener errors
    }
  });
};

export const apiClient = createApiClient({
  baseURL: API_BASE_URL,
  timeout: resolveTimeoutMs(),
  getAccessToken: () => tokenStorage.getAccessToken(),
  getRefreshToken: () => tokenStorage.getRefreshToken(),
  setTokens: (tokens) => tokenStorage.setTokens(tokens),
  clearSession: () => tokenStorage.clearSession(),
  onAuthLogout: notifyAuthLogout,
  isMockMode,
});

export {
  createResponseEnvelope,
  getSafeErrorMessage,
  isCancellation,
  normalizeError,
  unwrapApiResponse,
};

export default apiClient;
