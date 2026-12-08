const TOAST_STORE_SYMBOL = Symbol.for('taca.toast.store.v1');

export const TOAST_TYPES = Object.freeze({
  SUCCESS: 'success',
  ERROR: 'error',
  WARNING: 'warning',
  INFO: 'info',
});

const DEFAULT_DURATIONS = Object.freeze({
  [TOAST_TYPES.SUCCESS]: 4000,
  [TOAST_TYPES.INFO]: 4000,
  [TOAST_TYPES.WARNING]: 5500,
  [TOAST_TYPES.ERROR]: 6500,
});

const MAX_VISIBLE_TOASTS = 5;

const createToastStore = () => {
  let toasts = [];
  let ownerId = null;
  const providers = new Set();
  const listeners = new Set();
  const timers = new Map();
  let seq = 0;

  const notify = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // Ignore listener errors
      }
    }
  };

  const clearTimer = (id) => {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
  };

  const dismiss = (id) => {
    clearTimer(id);
    const next = toasts.filter((item) => item.id !== id);
    if (next.length !== toasts.length) {
      toasts = next;
      notify();
    }
  };

  const scheduleDismiss = (id, duration) => {
    clearTimer(id);
    if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
      const timer = setTimeout(() => {
        dismiss(id);
      }, duration);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
      timers.set(id, timer);
    }
  };

  const add = (options) => {
    const normalized =
      typeof options === 'string'
        ? { message: options, type: TOAST_TYPES.INFO }
        : options && typeof options === 'object'
        ? options
        : { message: '' };

    const type = Object.values(TOAST_TYPES).includes(normalized.type)
      ? normalized.type
      : TOAST_TYPES.INFO;

    const title = typeof normalized.title === 'string' ? normalized.title.trim() : '';
    const message = typeof normalized.message === 'string' ? normalized.message.trim() : '';
    if (!title && !message) return null;

    const duration =
      normalized.duration !== undefined
        ? normalized.duration
        : DEFAULT_DURATIONS[type] ?? DEFAULT_DURATIONS[TOAST_TYPES.INFO];

    const customId = normalized.id ? String(normalized.id) : null;

    // Deduplicate identical active toast (by customId or same type+title+message)
    const duplicate = toasts.find((item) =>
      customId
        ? item.id === customId
        : item.type === type && item.title === title && item.message === message
    );

    if (duplicate) {
      scheduleDismiss(duplicate.id, duration);
      return duplicate.id;
    }

    const id = customId || `toast-${Date.now()}-${++seq}`;
    const entry = {
      id,
      type,
      title,
      message,
      duration,
      createdAt: Date.now(),
    };

    const next = [...toasts, entry];
    while (next.length > MAX_VISIBLE_TOASTS) {
      const removed = next.shift();
      if (removed) clearTimer(removed.id);
    }
    toasts = next;
    scheduleDismiss(id, duration);
    notify();
    return id;
  };

  const clear = () => {
    for (const id of timers.keys()) {
      clearTimer(id);
    }
    if (toasts.length > 0) {
      toasts = [];
      notify();
    }
  };

  const registerProvider = (providerId) => {
    providers.add(providerId);
    if (!ownerId) {
      ownerId = providerId;
      notify();
    }
    return () => {
      providers.delete(providerId);
      if (ownerId === providerId) {
        const nextOwner = providers.values().next().value || null;
        ownerId = nextOwner;
        notify();
      }
    };
  };

  const subscribe = (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const getSnapshot = () => ({
    toasts,
    ownerId,
  });

  return {
    add,
    dismiss,
    clear,
    registerProvider,
    subscribe,
    getSnapshot,
  };
};

export const getGlobalToastStore = () => {
  if (!globalThis[TOAST_STORE_SYMBOL]) {
    globalThis[TOAST_STORE_SYMBOL] = createToastStore();
  }
  return globalThis[TOAST_STORE_SYMBOL];
};
