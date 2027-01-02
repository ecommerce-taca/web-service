import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

export const setupQueryLifecycle = () => {
  if (Platform.OS === 'web') return () => {};

  let unsubscribeNetInfo = null;
  onlineManager.setEventListener((setOnline) => {
    unsubscribeNetInfo = NetInfo.addEventListener((state) => {
      const isOnline = Boolean(
        state.isConnected && state.isInternetReachable !== false
      );
      setOnline(isOnline);
    });
    return () => {
      unsubscribeNetInfo?.();
      unsubscribeNetInfo = null;
    };
  });

  const appStateSub = AppState.addEventListener('change', (status) => {
    focusManager.setFocused(status === 'active');
  });

  return () => {
    if (typeof unsubscribeNetInfo === 'function') {
      unsubscribeNetInfo();
      unsubscribeNetInfo = null;
    }
    appStateSub.remove();
  };
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: (failureCount, error) => {
        const status = error?.response?.status;
        if (status && NON_RETRYABLE_STATUSES.has(status)) {
          return false;
        }
        return failureCount < 1;
      },
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
    },
  },
});

export default queryClient;
