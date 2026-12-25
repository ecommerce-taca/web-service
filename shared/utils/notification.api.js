import apiClient, { isMockMode, createResponseEnvelope } from './api-client';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  hydrateNotificationPreferences,
  normalizeDateBoundaryIso,
} from './notification-helpers';

export {
  DEFAULT_NOTIFICATION_PREFERENCES,
  hydrateNotificationPreferences,
  normalizeDateBoundaryIso,
};

/**
 * Shared Notification Service Client (notification-service)
 * Khớp 100% 7 endpoints BE:
 * - GET    /api/v1/notifications
 * - GET    /api/v1/notifications/unread-count
 * - PATCH  /api/v1/notifications/:id/read
 * - PATCH  /api/v1/notifications/read-all
 * - GET    /api/v1/notifications/preferences
 * - PUT    /api/v1/notifications/preferences
 * - GET    /api/v1/admin/notifications/deliveries
 */

const MOCK_NOTIFICATIONS = [
  {
    notification_id: 'ntf-01912f90-0001',
    category: 'ORDER',
    template: 'order-confirmed-v1',
    title: 'Đơn hàng đã được xác nhận',
    body: 'Đơn hàng #TACA-202609 của bạn đã được cửa hàng xác nhận và đang chuẩn bị giao.',
    reference: { type: 'ORDER', id: 'ord-01912fa0' },
    read: false,
    created_at: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
  },
  {
    notification_id: 'ntf-01912f90-0002',
    category: 'PAYMENT',
    template: 'payment-succeeded-v1',
    title: 'Thanh toán VNPAY thành công',
    body: 'Giao dịch thanh toán qua VNPAY QR đã được ghi nhận thành công.',
    reference: { type: 'PAYMENT', id: 'payment-01912fa1' },
    read: true,
    created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
];

const MOCK_PREFERENCES = [
  { category: 'ORDER', channel: 'EMAIL', status: 'ENABLED', locked: false },
  { category: 'ORDER', channel: 'IN_APP', status: 'ENABLED', locked: false },
  { category: 'PAYMENT', channel: 'EMAIL', status: 'ENABLED', locked: false },
  { category: 'SHIPMENT', channel: 'IN_APP', status: 'ENABLED', locked: false },
  { category: 'SECURITY', channel: 'EMAIL', status: 'ENABLED', locked: true },
  { category: 'MARKETING', channel: 'EMAIL', status: 'DISABLED', locked: false },
];

const MOCK_DELIVERIES = [
  {
    notification_id: 'ntf-del-001',
    channel: 'EMAIL',
    template: 'order-confirmed-v1',
    status: 'SENT',
    attempt_count: 1,
    recipient_masked: 'm***h@example.com',
    provider_status: 'delivered',
    error_code: null,
    queued_at: new Date(Date.now() - 3600 * 1000).toISOString(),
    sent_at: new Date(Date.now() - 3595 * 1000).toISOString(),
  },
  {
    notification_id: 'ntf-del-002',
    channel: 'IN_APP',
    template: 'payment-succeeded-v1',
    status: 'SENT',
    attempt_count: 1,
    recipient_masked: 'u***921',
    provider_status: 'delivered',
    error_code: null,
    queued_at: new Date(Date.now() - 7200 * 1000).toISOString(),
    sent_at: new Date(Date.now() - 7198 * 1000).toISOString(),
  },
];

const createAbortError = () => {
  const err = new Error('canceled');
  err.name = 'AbortError';
  err.code = 'ERR_CANCELED';
  return err;
};

export const notificationApi = {
  getNotifications: async ({ page = 1, size = 20, read_status, category, signal } = {}) => {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (isMockMode()) {
      const filtered = MOCK_NOTIFICATIONS.filter((item) => {
        if (read_status === 'UNREAD' && item.read) return false;
        if (read_status === 'READ' && !item.read) return false;
        if (category && category !== 'ALL' && item.category !== category) return false;
        return true;
      });
      return createResponseEnvelope(filtered, {
        page,
        size,
        total: filtered.length,
        unread_count: MOCK_NOTIFICATIONS.filter((n) => !n.read).length,
      });
    }

    const params = {
      page,
      size,
      ...(read_status && read_status !== 'ALL' ? { read_status } : {}),
      ...(category && category !== 'ALL' ? { category } : {}),
    };
    return apiClient.get('/notifications', {
      params,
      ...(signal ? { signal } : {}),
    });
  },

  getUnreadCount: async ({ signal } = {}) => {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (isMockMode()) {
      return createResponseEnvelope({
        unread_count: MOCK_NOTIFICATIONS.filter((n) => !n.read).length,
      });
    }
    return apiClient.get('/notifications/unread-count', signal ? { signal } : undefined);
  },

  markRead: async (notificationId, { signal } = {}) => {
    if (!notificationId) throw new Error('notificationId is required');
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (isMockMode()) {
      const target = MOCK_NOTIFICATIONS.find((n) => n.notification_id === notificationId);
      if (target) target.read = true;
      return createResponseEnvelope({ notification_id: notificationId, read: true });
    }
    return apiClient.patch(
      `/notifications/${encodeURIComponent(notificationId)}/read`,
      {},
      signal ? { signal } : undefined
    );
  },

  markAllRead: async (before, options = {}) => {
    const isOptionsObject = before && typeof before === 'object' && 'signal' in before;
    const resolvedBefore = isOptionsObject ? before.before : before;
    const resolvedSignal = isOptionsObject ? before.signal : options?.signal;

    if (resolvedSignal?.aborted) {
      throw createAbortError();
    }
    if (isMockMode()) {
      let count = 0;
      MOCK_NOTIFICATIONS.forEach((n) => {
        if (!n.read) {
          n.read = true;
          count += 1;
        }
      });
      return createResponseEnvelope({ marked_count: count }, { unread_count: 0 });
    }
    return apiClient.patch(
      '/notifications/read-all',
      resolvedBefore ? { before: resolvedBefore } : {},
      resolvedSignal ? { signal: resolvedSignal } : undefined
    );
  },

  getPreferences: async () => {
    if (isMockMode()) {
      return createResponseEnvelope({ preferences: MOCK_PREFERENCES });
    }
    return apiClient.get('/notifications/preferences');
  },

  updatePreference: async ({ channel, category, status }) => {
    if (isMockMode()) {
      const existing = MOCK_PREFERENCES.find(
        (p) => p.channel === channel && p.category === category
      );
      if (existing) {
        existing.status = status;
        return createResponseEnvelope(existing);
      }
      const next = { category, channel, status, locked: false };
      MOCK_PREFERENCES.push(next);
      return createResponseEnvelope(next);
    }
    return apiClient.put('/notifications/preferences', { channel, category, status });
  },

  getAdminDeliveries: async ({
    page = 1,
    size = 20,
    status,
    channel,
    template,
    recipient_hash,
    from,
    to,
    signal,
  } = {}) => {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (isMockMode()) {
      const filtered = MOCK_DELIVERIES.filter((d) => {
        if (status && status !== 'ALL' && d.status !== status) return false;
        if (channel && channel !== 'ALL' && d.channel !== channel) return false;
        if (template && !d.template.toLowerCase().includes(template.toLowerCase())) return false;
        return true;
      });
      return createResponseEnvelope(filtered, { page, size, total: filtered.length });
    }

    const fromIso = normalizeDateBoundaryIso(from, 'start');
    const toIso = normalizeDateBoundaryIso(to, 'end');
    const params = {
      page,
      size,
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(channel && channel !== 'ALL' ? { channel } : {}),
      ...(template ? { template: template.trim() } : {}),
      ...(recipient_hash ? { recipient_hash: recipient_hash.trim() } : {}),
      ...(fromIso ? { from: fromIso } : {}),
      ...(toIso ? { to: toIso } : {}),
    };
    return apiClient.get('/admin/notifications/deliveries', {
      params,
      ...(signal ? { signal } : {}),
    });
  },
};

export default notificationApi;
