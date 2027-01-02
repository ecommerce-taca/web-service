import { apiClient, isMockMode, unwrapApiResponse } from '../../../lib/api';
import { mockDelay } from '../../../lib/mock-data';
import { appStorage, STORAGE_KEYS } from '../../../lib/storage';
import {
  normalizeNotificationItem,
  normalizeNotificationPreference,
} from '../../account/services/account-mapper';
import { hydrateNotificationPreferences } from '../../../../../shared/utils/notification-helpers';

const DEFAULT_MOCK_NOTIFICATIONS = [
  {
    notification_id: 'ntf-01912f90-0001',
    category: 'ORDER',
    template: 'order-confirmed-v1',
    title: 'Đơn hàng #ORD-8719 đang được giao',
    body: 'Đơn hàng Sạc nhanh Anker Nano 65W GaN II đang trên đường giao đến bạn trong hôm nay.',
    reference: { type: 'ORDER', id: 'ORD-8719' },
    read: false,
    created_at: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
  },
  {
    notification_id: 'ntf-01912f90-0002',
    category: 'PAYMENT',
    template: 'payment-succeeded-v1',
    title: 'Thanh toán VNPAY thành công',
    body: 'Giao dịch 890.000đ qua VNPAY QR cho đơn #ORD-8719 đã được xác nhận.',
    reference: { type: 'PAYMENT', id: 'pay-8719' },
    read: false,
    created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    notification_id: 'ntf-01912f90-0003',
    category: 'SECURITY',
    template: 'signin-alert-v1',
    title: 'Đăng nhập mới trên ứng dụng Taca',
    body: 'Tài khoản của bạn vừa đăng nhập thành công trên thiết bị di động.',
    reference: null,
    read: true,
    created_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  },
];

const DEFAULT_MOCK_PREFS = [
  { category: 'ORDER', channel: 'IN_APP', status: 'ENABLED', locked: false },
  { category: 'ORDER', channel: 'EMAIL', status: 'ENABLED', locked: false },
  { category: 'PAYMENT', channel: 'IN_APP', status: 'ENABLED', locked: false },
  { category: 'SHIPMENT', channel: 'IN_APP', status: 'ENABLED', locked: false },
  { category: 'MARKETING', channel: 'EMAIL', status: 'DISABLED', locked: false },
  { category: 'SECURITY', channel: 'EMAIL', status: 'ENABLED', locked: true },
];

const readMockNotifications = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_NOTIFICATIONS, null);
  if (Array.isArray(stored)) return stored;
  await appStorage.setJSON(STORAGE_KEYS.MOCK_NOTIFICATIONS, DEFAULT_MOCK_NOTIFICATIONS);
  return DEFAULT_MOCK_NOTIFICATIONS;
};

const readMockPrefs = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_NOTIFICATION_PREFS, null);
  if (Array.isArray(stored)) return stored;
  await appStorage.setJSON(STORAGE_KEYS.MOCK_NOTIFICATION_PREFS, DEFAULT_MOCK_PREFS);
  return DEFAULT_MOCK_PREFS;
};

/**
 * Notification Service Client (REST-only, khớp 6 Buyer endpoints của notification-service)
 */
export const notificationApi = {
  getNotifications: async (
    { page = 1, size = 20, readStatus = 'ALL', category = 'ALL' } = {},
    options = {}
  ) => {
    if (isMockMode()) {
      await mockDelay(180);
      const all = await readMockNotifications();
      const filtered = all.filter((item) => {
        if (readStatus === 'UNREAD' && item.read) return false;
        if (readStatus === 'READ' && !item.read) return false;
        if (category && category !== 'ALL' && item.category !== category) return false;
        return true;
      });
      return {
        items: filtered.map(normalizeNotificationItem),
        unreadCount: all.filter((item) => !item.read).length,
        total: filtered.length,
      };
    }

    const params = {
      page,
      size,
      ...(readStatus && readStatus !== 'ALL' ? { read_status: readStatus } : {}),
      ...(category && category !== 'ALL' ? { category } : {}),
    };
    const response = await apiClient.get('/notifications', {
      params,
      ...(options?.signal ? { signal: options.signal } : {}),
    });
    const payload = unwrapApiResponse(response);
    const list = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.data)
          ? payload.data
          : [];

    const items = list.map(normalizeNotificationItem);
    const metaUnread = response?.meta?.unread_count ?? payload?.unread_count;
    const unreadCount =
      metaUnread !== undefined && metaUnread !== null && Number.isFinite(Number(metaUnread))
        ? Number(metaUnread)
        : null;

    return {
      items,
      unreadCount,
      total: Number(response?.meta?.total ?? items.length),
    };
  },

  getUnreadCount: async (options = {}) => {
    if (isMockMode()) {
      const all = await readMockNotifications();
      return all.filter((item) => !item.read).length;
    }
    const response = await apiClient.get('/notifications/unread-count', {
      ...(options?.signal ? { signal: options.signal } : {}),
    });
    const payload = unwrapApiResponse(response);
    return Number(payload?.unread_count ?? payload?.count ?? 0);
  },

  markRead: async (notificationId, options = {}) => {
    if (!notificationId) return;
    if (isMockMode()) {
      const all = await readMockNotifications();
      const next = all.map((item) =>
        String(item.notification_id) === String(notificationId)
          ? { ...item, read: true }
          : item
      );
      await appStorage.setJSON(STORAGE_KEYS.MOCK_NOTIFICATIONS, next);
      return { notification_id: notificationId, read: true };
    }
    const response = await apiClient.patch(
      `/notifications/${encodeURIComponent(notificationId)}/read`,
      {},
      { ...(options?.signal ? { signal: options.signal } : {}) }
    );
    return unwrapApiResponse(response);
  },

  markAllRead: async (options = {}) => {
    if (isMockMode()) {
      const all = await readMockNotifications();
      const next = all.map((item) => ({ ...item, read: true }));
      await appStorage.setJSON(STORAGE_KEYS.MOCK_NOTIFICATIONS, next);
      return { unread_count: 0 };
    }
    const response = await apiClient.patch(
      '/notifications/read-all',
      {},
      { ...(options?.signal ? { signal: options.signal } : {}) }
    );
    return unwrapApiResponse(response);
  },

  getPreferences: async (options = {}) => {
    if (isMockMode()) {
      await mockDelay(140);
      const list = await readMockPrefs();
      return hydrateNotificationPreferences(list).map(normalizeNotificationPreference);
    }
    const response = await apiClient.get('/notifications/preferences', {
      ...(options?.signal ? { signal: options.signal } : {}),
    });
    const payload = unwrapApiResponse(response);
    const list = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.preferences)
        ? payload.preferences
        : [];
    return hydrateNotificationPreferences(list).map(normalizeNotificationPreference);
  },

  updatePreference: async ({ channel, category, status }, options = {}) => {
    if (isMockMode()) {
      await mockDelay(140);
      const list = await readMockPrefs();
      let updated = false;
      const next = list.map((pref) => {
        if (pref.channel === channel && pref.category === category) {
          updated = true;
          return { ...pref, status };
        }
        return pref;
      });
      if (!updated) {
        next.push({
          category,
          channel,
          status,
          locked: category === 'SECURITY',
        });
      }
      await appStorage.setJSON(STORAGE_KEYS.MOCK_NOTIFICATION_PREFS, next);
      return { channel, category, status };
    }
    const response = await apiClient.put(
      '/notifications/preferences',
      {
        channel,
        category,
        status,
      },
      options?.signal ? { signal: options.signal } : undefined
    );
    return unwrapApiResponse(response);
  },
};
