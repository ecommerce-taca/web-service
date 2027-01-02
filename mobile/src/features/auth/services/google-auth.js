/**
 * Wrapper an toàn cho @react-native-google-signin/google-signin trên Mobile (iOS / Android / Expo Web).
 * - Hỗ trợ Mock mode cho phát triển offline
 * - Tránh crash trên Expo Go khi native module chưa được link (trả thông báo rõ ràng)
 * - Khớp BE user-auth-service: POST /api/v1/auth/google & POST /api/v1/auth/identities/google/link
 */

import { Platform } from 'react-native';
import { isMockMode } from '../../../lib/api';

let configured = false;

const createGoogleClientError = (message) => {
  const err = new Error(message);
  err.isUserFacing = true;
  return err;
};

const getWebClientId = () =>
  String(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim();

const getIosClientId = () =>
  String(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '').trim();

export const isGoogleSignInConfigured = () => {
  if (isMockMode()) return true;
  if (Platform.OS === 'web') return false;
  if (!getWebClientId()) return false;
  if (Platform.OS === 'ios') {
    return Boolean(getIosClientId());
  }
  return true;
};

export const requestGoogleIdToken = async () => {
  if (isMockMode()) {
    return { cancelled: false, idToken: `mock-google-id-token-${Date.now()}` };
  }

  if (Platform.OS === 'web') {
    throw createGoogleClientError(
      'Đăng nhập Google trên bản Web vui lòng sử dụng trình duyệt chính của Taca.'
    );
  }

  const webClientId = getWebClientId();
  if (!webClientId) {
    throw createGoogleClientError(
      'Tính năng Đăng nhập Google chưa được cấu hình Client ID trên bản dựng này.'
    );
  }

  let GoogleSigninModule;
  try {
    GoogleSigninModule = require('@react-native-google-signin/google-signin');
  } catch {
    throw createGoogleClientError(
      'Đăng nhập Google yêu cầu bản dựng Development/Production (không khả dụng trong Expo Go).'
    );
  }

  const { GoogleSignin, statusCodes } = GoogleSigninModule || {};
  if (!GoogleSignin) {
    throw createGoogleClientError(
      'Đăng nhập Google yêu cầu bản dựng Development/Production (không khả dụng trong Expo Go).'
    );
  }

  if (!configured) {
    const iosClientId = getIosClientId();
    GoogleSignin.configure({
      webClientId,
      ...(iosClientId ? { iosClientId } : {}),
      offlineAccess: false,
    });
    configured = true;
  }

  try {
    if (Platform.OS === 'android' && typeof GoogleSignin.hasPlayServices === 'function') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const response = await GoogleSignin.signIn();
    if (response?.type === 'cancelled') {
      return { cancelled: true, idToken: null };
    }
    const idToken =
      response?.data?.idToken ||
      response?.idToken ||
      (typeof GoogleSignin.getTokens === 'function'
        ? (await GoogleSignin.getTokens())?.idToken
        : null);
    if (!idToken) {
      throw createGoogleClientError(
        'Không lấy được mã xác thực (ID token) từ Google. Vui lòng thử lại.'
      );
    }
    return { cancelled: false, idToken: String(idToken) };
  } catch (err) {
    const code = err?.code;
    if (statusCodes && code === statusCodes.SIGN_IN_CANCELLED) {
      return { cancelled: true, idToken: null };
    }
    if (statusCodes && code === statusCodes.IN_PROGRESS) {
      return { cancelled: true, idToken: null };
    }
    if (statusCodes && code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw createGoogleClientError(
        'Thiết bị chưa cài đặt hoặc cần cập nhật Google Play Services.'
      );
    }
    throw err;
  }
};
