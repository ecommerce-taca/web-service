/**
 * Shared inventory refetch & auto-refresh controller.
 * Keeps AbortController, in-flight guard, debounce coordination, throttle,
 * visibility/focus listeners, and polling lifecycle consistent across Seller and Admin.
 */

export const DEFAULT_INVENTORY_REFETCH_THROTTLE_MS = 3000;
export const DEFAULT_INVENTORY_POLL_INTERVAL_MS = 30000;

export const isAbortLikeError = (err) =>
  Boolean(err && (err.name === 'CanceledError' || err.name === 'AbortError'));

/**
 * Identify a pure RBAC 403 error using the repository's existing normalized error shape.
 * Explicitly returns false when requiresMfa is true so MFA step-up errors stay on the 2FA flow.
 */
export const isRbacForbiddenError = (err) => {
  if (!err || err.requiresMfa) return false;
  const status = Number(
    err.status ?? err.response?.status ?? err.normalizedError?.status ?? 0
  );
  const code = String(
    err.code ?? err.response?.data?.error?.code ?? err.normalizedError?.code ?? ''
  ).toUpperCase();
  return status === 403 || code === 'INVENTORY_FORBIDDEN';
};

export const createInventoryRefetchController = ({
  fetcher,
  isCancelled = isAbortLikeError,
  onLoadingChange = () => {},
  onRefreshingChange = () => {},
  throttleMs = DEFAULT_INVENTORY_REFETCH_THROTTLE_MS,
  pollIntervalMs = DEFAULT_INVENTORY_POLL_INTERVAL_MS,
  now = () => Date.now(),
  setIntervalFn = (...args) => setInterval(...args),
  clearIntervalFn = (id) => clearInterval(id),
  windowTarget = typeof window !== 'undefined' ? window : null,
  documentTarget = typeof document !== 'undefined' ? document : null,
} = {}) => {
  let activeController = null;
  let inFlight = false;
  let lastFetchAt = 0;
  let mounted = true;
  let debouncePending = false;
  let activeSilent = false;
  let cleanupListeners = null;

  const isVisible = () =>
    !documentTarget || documentTarget.visibilityState !== 'hidden';

  const mount = () => {
    mounted = true;
  };

  const setDebouncePending = (pending) => {
    debouncePending = Boolean(pending);
  };

  const stopAutoRefresh = () => {
    if (cleanupListeners) {
      cleanupListeners();
      cleanupListeners = null;
    }
  };

  const abort = () => {
    if (activeController) {
      activeController.abort();
    }
  };

  const reset = () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    inFlight = false;
    lastFetchAt = 0;
    debouncePending = false;
    activeSilent = false;
    onRefreshingChange(false);
    onLoadingChange(false);
  };

  const destroy = () => {
    mounted = false;
    stopAutoRefresh();
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    inFlight = false;
    activeSilent = false;
    debouncePending = false;
  };

  const run = async ({ silent = false, args = undefined } = {}) => {
    if (!mounted) return { status: 'unmounted' };

    if (activeController) {
      activeController.abort();
    }

    const controller = new AbortController();
    activeController = controller;
    inFlight = true;
    activeSilent = Boolean(silent);
    lastFetchAt = now();
    debouncePending = false;

    if (activeSilent) {
      onRefreshingChange(true);
    } else {
      // Clear silent refresh indicator when a non-silent request supersedes it
      // so the refresh spinner cannot stay stuck true after the old request aborts.
      onRefreshingChange(false);
      onLoadingChange(true);
    }

    try {
      const result = await fetcher({
        signal: controller.signal,
        silent: activeSilent,
        isCurrent: () =>
          mounted && !controller.signal.aborted && activeController === controller,
        args,
      });
      if (!mounted || controller.signal.aborted || activeController !== controller) {
        return { status: 'aborted' };
      }
      lastFetchAt = now();
      return { status: 'ok', result };
    } catch (err) {
      if (
        !mounted ||
        controller.signal.aborted ||
        activeController !== controller ||
        isCancelled(err)
      ) {
        return { status: 'aborted' };
      }
      lastFetchAt = now();
      return { status: 'error', error: err };
    } finally {
      if (activeController === controller) {
        activeController = null;
        inFlight = false;
        const wasSilent = activeSilent;
        activeSilent = false;
        if (mounted) {
          if (wasSilent) {
            onRefreshingChange(false);
          } else {
            onLoadingChange(false);
          }
        }
      }
    }
  };

  const maybeSilentRefetch = (canRefresh = () => true, getArgs = undefined) => {
    if (!mounted) return false;
    if (!canRefresh()) return false;
    if (!isVisible()) return false;
    // Skip silent refresh while a debounced initial/filter request is already queued.
    if (debouncePending) return false;
    if (inFlight) return false;
    if (now() - lastFetchAt < throttleMs) return false;
    const args = typeof getArgs === 'function' ? getArgs() : getArgs;
    void run({ silent: true, args });
    return true;
  };

  const startAutoRefresh = ({
    canRefresh = () => true,
    getArgs = undefined,
    onTrigger = null,
  } = {}) => {
    stopAutoRefresh();
    if (!mounted) return () => {};

    const trigger = () => {
      if (!canRefresh()) return false;
      if (onTrigger) {
        return onTrigger((guard = canRefresh) => maybeSilentRefetch(guard, getArgs));
      }
      return maybeSilentRefetch(canRefresh, getArgs);
    };

    const handleVisibilityChange = () => {
      if (isVisible()) {
        trigger();
      }
    };
    const handleWindowFocus = () => {
      trigger();
    };

    documentTarget?.addEventListener?.('visibilitychange', handleVisibilityChange);
    windowTarget?.addEventListener?.('focus', handleWindowFocus);
    const pollTimer = setIntervalFn(() => {
      if (isVisible()) {
        trigger();
      }
    }, pollIntervalMs);

    cleanupListeners = () => {
      documentTarget?.removeEventListener?.('visibilitychange', handleVisibilityChange);
      windowTarget?.removeEventListener?.('focus', handleWindowFocus);
      clearIntervalFn(pollTimer);
    };

    return stopAutoRefresh;
  };

  return {
    mount,
    run,
    abort,
    reset,
    destroy,
    setDebouncePending,
    maybeSilentRefetch,
    startAutoRefresh,
    stopAutoRefresh,
    getState: () => ({
      inFlight,
      lastFetchAt,
      debouncePending,
      activeSilent,
      mounted,
      hasActiveRequest: activeController !== null,
      autoRefreshActive: cleanupListeners !== null,
    }),
  };
};
