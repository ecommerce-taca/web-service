import { useState, useEffect, useCallback } from 'react';
import { notificationApi } from './notification.api';
import { getSafeErrorMessage, isCancellation } from './error-normalizer';

export const useNotifications = (enabled = false) => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchUnreadCount = useCallback(async () => {
    if (!enabled) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await notificationApi.getUnreadCount();
      const count = res?.data?.unread_count ?? res?.unread_count ?? 0;
      setUnreadCount(Number(count) || 0);
    } catch {
      // Giữ nguyên badge khi network tạm gián đoạn
    }
  }, [enabled]);

  const fetchList = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError('');
    try {
      const res = await notificationApi.getNotifications({ page: 1, size: 15 });
      const list = Array.isArray(res?.data) ? res.data : [];
      setNotifications(list);
      if (res?.meta?.unread_count != null) {
        setUnreadCount(Number(res.meta.unread_count) || 0);
      }
    } catch (err) {
      if (!isCancellation(err)) {
        setError(getSafeErrorMessage(err, 'Không thể tải danh sách thông báo.'));
      }
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchUnreadCount();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchUnreadCount]);

  const markRead = useCallback(async (notificationId) => {
    try {
      await notificationApi.markRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.notification_id === notificationId ? { ...n, read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // Ignore transient error
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await notificationApi.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch {
      // Ignore transient error
    }
  }, []);

  return {
    notifications,
    unreadCount,
    loading,
    error,
    onOpen: fetchList,
    onRetry: fetchList,
    onMarkRead: markRead,
    onMarkAllRead: markAllRead,
  };
};

export default useNotifications;
