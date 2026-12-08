import { useCallback, useMemo } from 'react';
import { getGlobalToastStore, TOAST_TYPES } from './toastStore';

const normalizeToastArgs = (type, messageOrOptions, options = {}) => {
  if (typeof messageOrOptions === 'string') {
    return {
      ...options,
      type,
      message: messageOrOptions,
    };
  }
  return {
    ...(messageOrOptions && typeof messageOrOptions === 'object' ? messageOrOptions : {}),
    type,
  };
};

/**
 * Hook for triggering global notifications from Shell, Buyer, Seller, or Admin.
 * Works identically in standalone mode and under Module Federation.
 */
export const useToast = () => {
  const store = getGlobalToastStore();

  const showToast = useCallback(
    (options) => store.add(options),
    [store]
  );

  const dismissToast = useCallback(
    (id) => store.dismiss(id),
    [store]
  );

  const clearToasts = useCallback(
    () => store.clear(),
    [store]
  );

  const toast = useMemo(
    () => ({
      success: (messageOrOptions, options) =>
        store.add(normalizeToastArgs(TOAST_TYPES.SUCCESS, messageOrOptions, options)),
      error: (messageOrOptions, options) =>
        store.add(normalizeToastArgs(TOAST_TYPES.ERROR, messageOrOptions, options)),
      warning: (messageOrOptions, options) =>
        store.add(normalizeToastArgs(TOAST_TYPES.WARNING, messageOrOptions, options)),
      info: (messageOrOptions, options) =>
        store.add(normalizeToastArgs(TOAST_TYPES.INFO, messageOrOptions, options)),
      dismiss: (id) => store.dismiss(id),
      clear: () => store.clear(),
    }),
    [store]
  );

  return {
    showToast,
    dismissToast,
    clearToasts,
    toast,
  };
};

export default useToast;
