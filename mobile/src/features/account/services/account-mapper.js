/**
 * Pure mappers & strict DTO builders cho Tài khoản, Địa chỉ, Đánh giá và Thông báo.
 * Tách thuần JS (không import React Native) để chạy Node unit tests trực tiếp.
 */

import {
  isValidVietnamesePhone,
  toBackendPhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../../../../../shared/utils/phone';

export const REVIEW_EDIT_WINDOW_DAYS = 30;
export const REVIEW_COMMENT_MAX_LENGTH = 5000;

// Khớp 100% enum NotificationCategory (notification-service/src/domain/enums/category.enum.ts)
export const NOTIFICATION_CATEGORY_LABELS = Object.freeze({
  ALL: 'Tất cả',
  ORDER: 'Đơn hàng',
  SHIPMENT: 'Vận chuyển',
  PAYMENT: 'Thanh toán',
  REVIEW: 'Đánh giá',
  CONVERSATION: 'Tin nhắn',
  SHOP: 'Cửa hàng',
  SECURITY: 'Bảo mật',
  MARKETING: 'Ưu đãi',
});

// Khớp 100% enum Channel (notification-service/src/domain/enums/channel.enum.ts)
export const NOTIFICATION_CHANNEL_LABELS = Object.freeze({
  IN_APP: 'Trong ứng dụng',
  EMAIL: 'Email',
});

/**
 * Chuẩn hóa payload thêm/sửa địa chỉ khớp BE user-auth-service:
 * { recipient, phone, line1, line2, country_code: 'VN', province_code, ward_code, postal_code, is_default }
 */
export const buildAddressPayload = (input = {}) => {
  const recipient = String(input.recipient || '').trim();
  const rawPhone = String(input.phone || '').trim();
  const line1 = String(input.line1 || '').trim();
  const provinceCode = String(input.province_code ?? input.provinceCode ?? '').trim();
  const wardCode = String(input.ward_code ?? input.wardCode ?? '').trim();

  if (!recipient) throw new Error('Vui lòng nhập tên người nhận.');
  if (recipient.length > 120) throw new Error('Tên người nhận không được vượt quá 120 ký tự.');
  if (!rawPhone) throw new Error('Vui lòng nhập số điện thoại nhận hàng.');
  if (!isValidVietnamesePhone(rawPhone)) {
    throw new Error(VN_PHONE_ERROR_MESSAGE);
  }
  if (!line1) throw new Error('Vui lòng nhập địa chỉ chi tiết (số nhà, tên đường).');
  if (line1.length > 255) throw new Error('Địa chỉ chi tiết không được vượt quá 255 ký tự.');
  if (!provinceCode) throw new Error('Vui lòng chọn Tỉnh / Thành phố.');
  if (!wardCode) throw new Error('Vui lòng chọn Phường / Xã.');

  const line2 = String(input.line2 || '').trim();
  if (line2.length > 255) throw new Error('Thông tin bổ sung địa chỉ không được vượt quá 255 ký tự.');
  const postalCode = String(input.postal_code ?? input.postalCode ?? '').trim();
  if (postalCode.length > 12) throw new Error('Mã bưu chính không được vượt quá 12 ký tự.');

  return {
    recipient,
    phone: toBackendPhone(rawPhone),
    line1,
    line2: line2 || null,
    country_code: 'VN',
    province_code: provinceCode.padStart(2, '0'),
    ward_code: wardCode.padStart(5, '0'),
    postal_code: postalCode || null,
    is_default: Boolean(input.is_default ?? input.isDefault),
  };
};

/**
 * Chuẩn hóa 1 bản ghi địa chỉ trả về từ BE hoặc mock
 */
export const normalizeAddress = (raw = {}, resolvers = {}) => {
  const provinceCode = raw.province_code ? String(raw.province_code).padStart(2, '0') : '';
  const wardCode = raw.ward_code ? String(raw.ward_code).padStart(5, '0') : '';
  const provinceObj =
    provinceCode && typeof resolvers.findProvinceByCode === 'function'
      ? resolvers.findProvinceByCode(provinceCode)
      : null;
  const wardObj =
    provinceCode && wardCode && typeof resolvers.findWardByCode === 'function'
      ? resolvers.findWardByCode(provinceCode, wardCode)
      : null;

  return {
    id: String(raw.id || raw.address_id || ''),
    recipient: raw.recipient || raw.full_name || '',
    phone: raw.phone || '',
    line1: raw.line1 || '',
    line2: raw.line2 || '',
    country_code: raw.country_code || 'VN',
    province_code: provinceCode,
    province: raw.province || provinceObj?.name || '',
    ward_code: wardCode,
    ward: raw.ward || wardObj?.name || '',
    district: raw.district || '',
    postal_code: raw.postal_code || '',
    is_default: Boolean(raw.is_default),
    created_at: raw.created_at || '',
    updated_at: raw.updated_at || '',
  };
};

export const formatAddressSummary = (addr = {}, resolvers = {}) => {
  if (!addr) return '';
  if (addr.detail_address) return addr.detail_address;
  const normalized = normalizeAddress(addr, resolvers);
  return [
    normalized.line1,
    normalized.line2,
    normalized.ward,
    normalized.district,
    normalized.province,
  ]
    .filter(Boolean)
    .join(', ');
};

export const isWithinReviewEditWindow = (createdAt, now = new Date()) => {
  if (!createdAt) return false;
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return false;
  const deadline = new Date(created.getTime());
  deadline.setDate(deadline.getDate() + REVIEW_EDIT_WINDOW_DAYS);
  return now <= deadline;
};

/**
 * Strict body cho PATCH /api/v1/reviews/{reviewId}
 */
export const buildUpdateReviewBody = ({ version, rating, comment } = {}) => {
  const payload = {
    version: Math.max(1, Math.trunc(Number(version) || 1)),
  };
  if (rating !== undefined && rating !== null) {
    payload.rating = Math.min(5, Math.max(1, Math.round(Number(rating))));
  }
  if (comment !== undefined) {
    payload.comment = String(comment).trim().slice(0, REVIEW_COMMENT_MAX_LENGTH);
  }
  return payload;
};

/**
 * Strict body cho DELETE /api/v1/reviews/{reviewId}
 */
export const buildDeleteReviewBody = ({ version, reason } = {}) => {
  const payload = {
    version: Math.max(1, Math.trunc(Number(version) || 1)),
  };
  const cleanReason = String(reason || '').trim();
  if (cleanReason) {
    payload.reason = cleanReason;
  }
  return payload;
};

/**
 * Chuẩn hóa thông báo từ notification-service
 */
export const normalizeNotificationItem = (raw = {}) => ({
  id: String(raw.notification_id || raw.id || ''),
  category: String(raw.category || 'ORDER').toUpperCase(),
  template: raw.template || '',
  title: raw.title || 'Thông báo từ Taca',
  body: raw.body || raw.message || '',
  reference: raw.reference || null,
  read: Boolean(raw.read ?? raw.is_read ?? false),
  created_at: raw.created_at || raw.createdAt || '',
});

export const normalizeNotificationPreference = (raw = {}) => ({
  category: String(raw.category || 'ORDER').toUpperCase(),
  channel: String(raw.channel || 'IN_APP').toUpperCase(),
  status: String(raw.status || 'ENABLED').toUpperCase(),
  locked: Boolean(raw.locked),
});
