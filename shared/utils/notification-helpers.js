/**
 * Pure Notification Service helpers (zero browser/Vite dependencies, safe for Web + Mobile + Node tests).
 */

const DEFAULT_NOTIFICATION_CATEGORIES = [
  'ORDER',
  'PAYMENT',
  'SHIPMENT',
  'REVIEW',
  'CONVERSATION',
  'SHOP',
  'MARKETING',
  'SECURITY',
];

const DEFAULT_NOTIFICATION_CHANNELS = ['IN_APP', 'EMAIL'];

export const DEFAULT_NOTIFICATION_PREFERENCES = DEFAULT_NOTIFICATION_CATEGORIES.flatMap(
  (category) =>
    DEFAULT_NOTIFICATION_CHANNELS.map((channel) => ({
      category,
      channel,
      status: 'ENABLED',
      locked: category === 'SECURITY',
    }))
);

/**
 * BE notification-service chỉ trả về các dòng preference đã từng được người dùng ghi đè.
 * Với user mới (BE trả []), dựng đủ ma trận mặc định ENABLED (khóa SECURITY).
 */
export const hydrateNotificationPreferences = (rawPreferences = []) => {
  const byKey = new Map();
  DEFAULT_NOTIFICATION_PREFERENCES.forEach((pref) => {
    byKey.set(`${pref.category}:${pref.channel}`, { ...pref });
  });

  if (Array.isArray(rawPreferences)) {
    rawPreferences.forEach((pref) => {
      if (!pref || typeof pref !== 'object') return;
      const category = String(pref.category || '').trim().toUpperCase();
      const channel = String(pref.channel || '').trim().toUpperCase();
      if (!category || !channel) return;
      const key = `${category}:${channel}`;
      const existing = byKey.get(key);
      byKey.set(key, {
        category,
        channel,
        status: String(pref.status || existing?.status || 'ENABLED').toUpperCase(),
        locked: Boolean(pref.locked ?? existing?.locked ?? category === 'SECURITY'),
      });
    });
  }

  return Array.from(byKey.values());
};

/**
 * Chuẩn hóa chuỗi ngày (YYYY-MM-DD theo múi giờ cục bộ hoặc ISO-8601 sẵn có) sang ISO-8601 UTC hợp lệ cho BE.
 */
export const normalizeDateBoundaryIso = (value, boundary = 'start') => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return undefined;

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const localDate =
      boundary === 'end'
        ? new Date(year, month - 1, day, 23, 59, 59, 999)
        : new Date(year, month - 1, day, 0, 0, 0, 0);
    return Number.isFinite(localDate.getTime()) ? localDate.toISOString() : undefined;
  }

  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
};
