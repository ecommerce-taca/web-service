import { useState, useEffect, useCallback, useRef } from 'react';
import { notificationApi } from './notification.api';
import { getSafeErrorMessage, isCancellation } from './error-normalizer';

const INITIAL_NOTIFICATION_STATE = Object.freeze({
  notifications: [],
  unreadCount: 0,
  loading: false,
  error: '',
});

const INITIAL_PAGINATION_STATE = Object.freeze({
  loadingMore: false,
  hasMore: false,
  page: 1,
});

const PAGE_SIZE = 15;
const UNREAD_POLL_INTERVAL_MS = 60_000;

/**
 * Bộ điều phối state & vòng đời request cho Notification (tách khỏi React hook để kiểm thử trực tiếp).
 * Bảo vệ chống ghi đè state từ request cũ sau khi logout hoặc đổi tài khoản thông qua epoch + AbortController.
 */
export const createNotificationSessionManager = ({
  api = notificationApi,
  onStateChange = () => {},
  onPaginationChange = () => {},
} = {}) => {
  let state = { ...INITIAL_NOTIFICATION_STATE };
  let pagination = { ...INITIAL_PAGINATION_STATE };
  let epoch = 0;
  let enabled = false;
  let accountScope;
  let unreadController = null;
  let listController = null;
  const mutationControllers = new Set();
  let pendingStateSync = false;
  let pendingUnreadFetch = false;

  const commit = (patch) => {
    state = { ...state, ...patch };
    onStateChange(state);
    return state;
  };

  const commitPagination = (patch) => {
    pagination = { ...pagination, ...patch };
    onPaginationChange(pagination);
    return pagination;
  };

  const abortInFlight = () => {
    epoch += 1;
    if (unreadController) {
      unreadController.abort();
      unreadController = null;
    }
    if (listController) {
      listController.abort();
      listController = null;
    }
    if (mutationControllers.size > 0) {
      for (const controller of mutationControllers) {
        controller.abort();
      }
      mutationControllers.clear();
    }
  };

  const resetSession = ({ nextEnabled = enabled, nextScope = accountScope } = {}) => {
    abortInFlight();
    enabled = Boolean(nextEnabled);
    accountScope = nextScope;
    pendingStateSync = false;
    pendingUnreadFetch = false;
    commitPagination({ ...INITIAL_PAGINATION_STATE });
    commit({ ...INITIAL_NOTIFICATION_STATE });
  };

  /**
   * Ghi nhận chuyển đổi phiên ngay lập tức trong body của useEffect (không gọi setState đồng bộ)
   * để cleanup `clearTimeout` không bao giờ làm mất trạng thái reset khi logout -> login nhanh.
   */
  const prepareTransition = ({ enabled: nextEnabled, accountKey } = {}) => {
    const normalizedEnabled = Boolean(nextEnabled);
    if (normalizedEnabled !== enabled || accountKey !== accountScope) {
      abortInFlight();
      enabled = normalizedEnabled;
      accountScope = accountKey;
      state = { ...INITIAL_NOTIFICATION_STATE };
      pagination = { ...INITIAL_PAGINATION_STATE };
      pendingStateSync = true;
      pendingUnreadFetch = normalizedEnabled;
      return true;
    }
    return false;
  };

  const fetchUnreadCount = async () => {
    if (!enabled) {
      resetSession({ nextEnabled: false });
      return;
    }

    if (unreadController) {
      unreadController.abort();
    }
    const controller = new AbortController();
    unreadController = controller;
    const callEpoch = epoch;

    try {
      const res = await api.getUnreadCount({ signal: controller.signal });
      if (callEpoch !== epoch || controller.signal.aborted || !enabled) return;
      const count = res?.data?.unread_count ?? res?.unread_count ?? 0;
      commit({ unreadCount: Number(count) || 0 });
    } catch {
      // Giữ nguyên badge khi network tạm gián đoạn hoặc bị hủy do logout/đổi tài khoản
    } finally {
      if (unreadController === controller) {
        unreadController = null;
      }
    }
  };

  const flushTransition = () => {
    const shouldCommitReset = pendingStateSync;
    const shouldFetch = pendingUnreadFetch && enabled;
    pendingStateSync = false;
    pendingUnreadFetch = false;

    if (shouldCommitReset) {
      onStateChange(state);
      onPaginationChange(pagination);
    }
    if (shouldFetch) {
      fetchUnreadCount();
    }
  };

  const fetchList = async () => {
    if (!enabled) {
      resetSession({ nextEnabled: false });
      return;
    }

    if (listController) {
      listController.abort();
    }
    const controller = new AbortController();
    listController = controller;
    const callEpoch = epoch;

    commit({ loading: true, error: '' });
    try {
      const res = await api.getNotifications({ page: 1, size: PAGE_SIZE, signal: controller.signal });
      if (callEpoch !== epoch || controller.signal.aborted || !enabled) return;
      const list = Array.isArray(res?.data) ? res.data : [];
      const total = Number(res?.meta?.total ?? list.length);
      const patch = {
        notifications: list,
        error: '',
      };
      if (res?.meta?.unread_count != null) {
        patch.unreadCount = Number(res.meta.unread_count) || 0;
      }
      commitPagination({
        page: 1,
        hasMore: list.length >= PAGE_SIZE && list.length < total,
        loadingMore: false,
      });
      commit(patch);
    } catch (err) {
      if (callEpoch !== epoch || controller.signal.aborted || !enabled || isCancellation(err)) {
        return;
      }
      commit({ error: getSafeErrorMessage(err, 'Không thể tải danh sách thông báo.') });
    } finally {
      if (listController === controller) {
        listController = null;
      }
      if (callEpoch === epoch && !controller.signal.aborted && enabled) {
        commit({ loading: false });
      }
    }
  };

  const loadMore = async () => {
    if (!enabled || state.loading || pagination.loadingMore || !pagination.hasMore) return;
    const nextPage = (pagination.page || 1) + 1;
    const controller = new AbortController();
    listController = controller;
    const callEpoch = epoch;

    commitPagination({ loadingMore: true });
    commit({ error: '' });
    try {
      const res = await api.getNotifications({
        page: nextPage,
        size: PAGE_SIZE,
        signal: controller.signal,
      });
      if (callEpoch !== epoch || controller.signal.aborted || !enabled) return;
      const incoming = Array.isArray(res?.data) ? res.data : [];
      const existingIds = new Set(state.notifications.map((n) => n.notification_id));
      const merged = [
        ...state.notifications,
        ...incoming.filter((n) => !existingIds.has(n.notification_id)),
      ];
      const total = Number(res?.meta?.total ?? merged.length);
      commitPagination({
        page: nextPage,
        hasMore: incoming.length >= PAGE_SIZE && merged.length < total,
      });
      commit({
        notifications: merged,
        error: '',
      });
    } catch (err) {
      if (callEpoch !== epoch || controller.signal.aborted || !enabled || isCancellation(err)) {
        return;
      }
      commit({ error: getSafeErrorMessage(err, 'Không thể tải thêm thông báo.') });
    } finally {
      if (listController === controller) {
        listController = null;
      }
      if (callEpoch === epoch && !controller.signal.aborted && enabled) {
        commitPagination({ loadingMore: false });
      }
    }
  };

  const markRead = async (notificationId) => {
    if (!enabled) return;
    const controller = new AbortController();
    mutationControllers.add(controller);
    const callEpoch = epoch;
    try {
      await api.markRead(notificationId, { signal: controller.signal });
      if (callEpoch !== epoch || controller.signal.aborted || !enabled) return;
      const target = state.notifications.find((n) => n.notification_id === notificationId);
      const shouldDecrement = target ? !target.read : state.unreadCount > 0;
      commit({
        notifications: state.notifications.map((n) =>
          n.notification_id === notificationId ? { ...n, read: true } : n
        ),
        unreadCount: shouldDecrement ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
        error: '',
      });
    } catch (err) {
      if (callEpoch === epoch && !controller.signal.aborted && enabled && !isCancellation(err)) {
        commit({ error: getSafeErrorMessage(err, 'Không thể đánh dấu đã đọc. Vui lòng thử lại.') });
      }
    } finally {
      mutationControllers.delete(controller);
    }
  };

  const markAllRead = async () => {
    if (!enabled) return;
    const controller = new AbortController();
    mutationControllers.add(controller);
    const callEpoch = epoch;
    try {
      const res = await api.markAllRead(undefined, { signal: controller.signal });
      if (callEpoch !== epoch || controller.signal.aborted || !enabled) return;
      const nextUnread =
        res?.meta?.unread_count != null ? Math.max(0, Number(res.meta.unread_count) || 0) : 0;
      commit({
        notifications: state.notifications.map((n) => ({ ...n, read: true })),
        unreadCount: nextUnread,
        error: '',
      });
    } catch (err) {
      if (callEpoch === epoch && !controller.signal.aborted && enabled && !isCancellation(err)) {
        commit({ error: getSafeErrorMessage(err, 'Không thể đánh dấu đọc tất cả. Vui lòng thử lại.') });
      }
    } finally {
      mutationControllers.delete(controller);
    }
  };

  const syncSession = ({ enabled: nextEnabled, accountKey } = {}) => {
    if (prepareTransition({ enabled: nextEnabled, accountKey })) {
      flushTransition();
    }
  };

  const dispose = () => {
    enabled = false;
    pendingStateSync = false;
    pendingUnreadFetch = false;
    abortInFlight();
  };

  return {
    getState: () => state,
    getPagination: () => pagination,
    isEnabled: () => enabled,
    abortInFlight,
    prepareTransition,
    flushTransition,
    resetSession,
    syncSession,
    fetchUnreadCount,
    fetchList,
    loadMore,
    markRead,
    markAllRead,
    dispose,
  };
};

/**
 * Gắn effect vòng đời cho hook `useNotifications` (tách riêng để kiểm thử được toàn bộ cleanup & listener).
 */
export const bindNotificationEffect = ({
  manager,
  enabled,
  accountKey,
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null,
}) => {
  manager.prepareTransition({ enabled, accountKey });
  const timer = setTimeout(() => {
    manager.flushTransition();
  }, 0);

  const pollTimer = enabled
    ? setInterval(() => {
        if (doc?.hidden) return;
        if (manager.isEnabled()) {
          manager.fetchUnreadCount();
        }
      }, UNREAD_POLL_INTERVAL_MS)
    : null;

  const handleAuthLogout = () => {
    manager.resetSession({ nextEnabled: false });
  };

  const handleAuthLogin = () => {
    if (manager.isEnabled()) {
      manager.resetSession({ nextEnabled: true, nextScope: accountKey });
      manager.fetchUnreadCount();
    }
  };

  const handleStorage = (e) => {
    if (e.key === null || (e.key === 'taca_access_token' && !e.newValue)) {
      manager.resetSession({ nextEnabled: false });
      return;
    }
    if (e.key === 'taca_user') {
      if (!e.newValue) {
        manager.resetSession({ nextEnabled: false });
      } else if (e.newValue !== e.oldValue && manager.isEnabled()) {
        manager.resetSession({ nextEnabled: true, nextScope: accountKey });
        manager.fetchUnreadCount();
      }
    }
  };

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('auth:logout', handleAuthLogout);
    win.addEventListener('auth:login', handleAuthLogin);
    win.addEventListener('storage', handleStorage);
  }

  return () => {
    clearTimeout(timer);
    if (pollTimer) clearInterval(pollTimer);
    manager.abortInFlight();
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('auth:logout', handleAuthLogout);
      win.removeEventListener('auth:login', handleAuthLogin);
      win.removeEventListener('storage', handleStorage);
    }
  };
};

export const useNotifications = (enabled = false, accountKey = undefined) => {
  const [state, setState] = useState(INITIAL_NOTIFICATION_STATE);
  const [pagination, setPagination] = useState(INITIAL_PAGINATION_STATE);
  const managerRef = useRef(null);

  useEffect(() => {
    if (!managerRef.current) {
      managerRef.current = createNotificationSessionManager({
        onStateChange: setState,
        onPaginationChange: setPagination,
      });
    }
    return bindNotificationEffect({
      manager: managerRef.current,
      enabled,
      accountKey,
    });
  }, [enabled, accountKey]);

  useEffect(() => {
    return () => {
      managerRef.current?.dispose();
    };
  }, []);

  const fetchList = useCallback(() => {
    return managerRef.current?.fetchList();
  }, []);

  const loadMore = useCallback(() => {
    return managerRef.current?.loadMore();
  }, []);

  const markRead = useCallback((notificationId) => {
    return managerRef.current?.markRead(notificationId);
  }, []);

  const markAllRead = useCallback(() => {
    return managerRef.current?.markAllRead();
  }, []);

  const isEnabled = Boolean(enabled);

  return {
    notifications: isEnabled ? state.notifications : [],
    unreadCount: isEnabled ? state.unreadCount : 0,
    loading: isEnabled ? state.loading : false,
    loadingMore: isEnabled ? pagination.loadingMore : false,
    hasMore: isEnabled ? pagination.hasMore : false,
    error: isEnabled ? state.error : '',
    onOpen: fetchList,
    onRetry: fetchList,
    onLoadMore: loadMore,
    onMarkRead: markRead,
    onMarkAllRead: markAllRead,
  };
};

export default useNotifications;
