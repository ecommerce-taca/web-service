import { Alert, Platform } from 'react-native';

/**
 * Hiển thị thông báo ngắn tương thích cả iOS/Android lẫn Expo Web
 * (react-native-web stub Alert.alert thành no-op).
 */
export const showAlert = (title, message = '') => {
  const safeTitle = String(title || '').trim();
  const safeMessage = String(message || '').trim();

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      const text =
        safeTitle && safeMessage
          ? `${safeTitle}\n${safeMessage}`
          : safeMessage || safeTitle;
      if (text) {
        window.alert(text);
      }
    }
    return;
  }

  Alert.alert(safeTitle || 'Thông báo', safeMessage || undefined);
};
