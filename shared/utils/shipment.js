/**
 * Chuẩn hóa thông tin ShipmentStatus, Carrier và Error theo đúng Backend shipment-service
 * (ShipmentStatus.java, Carrier.java, GlobalExceptionHandler.java).
 */

import { getSafeErrorMessage, isCancellation } from './error-normalizer';

export const SHIPMENT_STATUS_META = {
  NOT_CREATED: {
    label: 'Chưa tạo vận đơn',
    badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
    dotClass: 'bg-slate-400',
    mobileBadgeVariant: 'neutral',
  },
  PENDING_RECONCILIATION: {
    label: 'Đang đối soát vận đơn',
    badgeClass: 'text-amber-700 bg-amber-50 border-amber-200',
    dotClass: 'bg-amber-500',
    mobileBadgeVariant: 'warning',
  },
  CREATED: {
    label: 'Đã tạo vận đơn',
    badgeClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    dotClass: 'bg-indigo-600',
    mobileBadgeVariant: 'info',
  },
  PICKED_UP: {
    label: 'Đã lấy hàng',
    badgeClass: 'text-blue-700 bg-blue-50 border-blue-200',
    dotClass: 'bg-blue-600',
    mobileBadgeVariant: 'info',
  },
  IN_TRANSIT: {
    label: 'Đang trung chuyển',
    badgeClass: 'text-sky-700 bg-sky-50 border-sky-200',
    dotClass: 'bg-sky-600',
    mobileBadgeVariant: 'buyer',
  },
  DELIVERED: {
    label: 'Giao thành công',
    badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    dotClass: 'bg-emerald-600',
    mobileBadgeVariant: 'success',
  },
  FAILED: {
    label: 'Giao thất bại',
    badgeClass: 'text-rose-700 bg-rose-50 border-rose-200',
    dotClass: 'bg-rose-600',
    mobileBadgeVariant: 'danger',
  },
  CANCELLED: {
    label: 'Đã hủy vận đơn',
    badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
    dotClass: 'bg-slate-400',
    mobileBadgeVariant: 'neutral',
  },
};

export const getShipmentStatusInfo = (status) => {
  const key = String(status || '').toUpperCase();
  return (
    SHIPMENT_STATUS_META[key] || {
      label: status || 'Không xác định',
      badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
      dotClass: 'bg-slate-400',
      mobileBadgeVariant: 'neutral',
    }
  );
};

export const CARRIER_LABELS = {
  GHN: 'Giao Hàng Nhanh (GHN)',
  SPX: 'Shopee Express (SPX)',
  'J&T': 'J&T Express',
  J_AND_T: 'J&T Express',
  J_AND_T_EXPRESS: 'J&T Express',
  MOCK: 'Đơn vị vận chuyển nội bộ (MOCK)',
};

export const getCarrierDisplayName = (carrier) => {
  if (!carrier) return 'Đơn vị vận chuyển';
  const key = String(carrier).trim().toUpperCase();
  return CARRIER_LABELS[key] || carrier;
};

export const CARRIER_UNAVAILABLE_REASON_LABELS = {
  ADAPTER_NOT_CONFIGURED: 'Hãng vận chuyển chưa được kích hoạt trên hệ thống',
  CARRIER_UNAVAILABLE: 'Hãng vận chuyển đang tạm ngưng phục vụ',
  QUOTE_FAILED: 'Không lấy được báo giá từ hãng vận chuyển',
  REGION_NOT_COVERED: 'Chưa phủ sóng tuyến giao hàng này',
};

export const getCarrierUnavailableReasonLabel = (reason) => {
  if (!reason) return 'Tạm không khả dụng';
  const key = String(reason).trim().toUpperCase();
  return CARRIER_UNAVAILABLE_REASON_LABELS[key] || 'Tạm không khả dụng';
};

/**
 * Sắp xếp lịch sử vận đơn giảm dần theo `occurred_at` (mốc mới nhất lên đầu).
 * BE `ShipmentController` trả `findByShipmentIdOrderByOccurredAtAsc` (ASC).
 * Không làm biến đổi mảng gốc; giữ thứ tự đảo ngược ổn định nếu cùng mốc thời gian.
 */
export const sortShipmentTimelineDesc = (timeline) => {
  if (!Array.isArray(timeline) || timeline.length === 0) return [];
  return timeline
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => {
      const timeA = a.entry?.occurred_at ? new Date(a.entry.occurred_at).getTime() : 0;
      const timeB = b.entry?.occurred_at ? new Date(b.entry.occurred_at).getTime() : 0;
      const safeA = Number.isFinite(timeA) ? timeA : 0;
      const safeB = Number.isFinite(timeB) ? timeB : 0;
      if (safeB !== safeA) return safeB - safeA;
      return b.idx - a.idx;
    })
    .map((item) => item.entry);
};

/**
 * Định dạng ngày `YYYY-MM-DD` hoặc ISO-8601 sang `dd/MM/yyyy` (tránh lệch múi giờ với chuỗi ngày thuần).
 */
export const formatShipmentDateVi = (value) => {
  if (!value) return '';
  const raw = String(value).trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[3]}/${dateOnlyMatch[2]}/${dateOnlyMatch[1]}`;
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const formatEstimatedDeliveryRange = (estimatedDelivery) => {
  if (!estimatedDelivery || typeof estimatedDelivery !== 'object') return '';
  const minText = formatShipmentDateVi(estimatedDelivery.min_date);
  const maxText = formatShipmentDateVi(estimatedDelivery.max_date);
  if (minText && maxText) {
    return minText === maxText ? minText : `${minText} – ${maxText}`;
  }
  return minText || maxText || '';
};

export const SHIPMENT_ERROR_MESSAGES = {
  SHIPMENT_INVALID_INPUT: 'Thông tin vận chuyển không hợp lệ.',
  SHIPMENT_CURRENCY_MISMATCH: 'Đơn vị tiền tệ vận chuyển không khớp với đơn hàng.',
  SHIPMENT_CARRIER_UNAVAILABLE_FOR_ORDER:
    'Đơn vị vận chuyển đã chọn hiện không khả dụng cho đơn hàng này. Vui lòng chọn hãng khác.',
  SHIPMENT_WEBHOOK_INVALID: 'Tín hiệu cập nhật từ hãng vận chuyển không hợp lệ.',
  SHIPMENT_UNAUTHENTICATED: 'Vui lòng đăng nhập để xem thông tin vận chuyển.',
  SHIPMENT_FORBIDDEN: 'Bạn không có quyền xem thông tin vận đơn này.',
  SHIPMENT_NOT_FOUND: 'Đơn hàng chưa có thông tin vận đơn.',
  SHIPMENT_STATE_INVALID: 'Trạng thái vận đơn không hợp lệ cho thao tác này.',
  SHIPMENT_ALREADY_EXISTS:
    'Đơn hàng này đã có vận đơn. Vui lòng tải lại để xem mã vận đơn mới nhất.',
  SHIPMENT_TRACKING_CONFLICT:
    'Mã vận đơn bị xung đột trên hệ thống. Vui lòng tải lại hoặc liên hệ hỗ trợ.',
  SHIPMENT_IDEMPOTENCY_CONFLICT:
    'Yêu cầu tạo vận đơn bị xung đột dữ liệu. Vui lòng kiểm tra lại và thực hiện lại.',
  SHIPMENT_CARRIER_INVALID_QUOTE:
    'Báo giá vận chuyển không hợp lệ. Vui lòng tải lại biểu phí hãng vận chuyển.',
  SHIPMENT_CARRIER_MISMATCH:
    'Hãng vận chuyển không khớp với báo giá đã chọn. Vui lòng tải lại biểu phí.',
  SHIPMENT_CARRIER_QUOTE_EXPIRED:
    'Báo giá hãng vận chuyển đã hết hạn. Vui lòng tải lại biểu phí mới nhất.',
  SHIPMENT_CARRIER_UNAVAILABLE:
    'Đơn vị vận chuyển đang tạm ngưng kết nối. Vui lòng chọn hãng khác hoặc thử lại sau.',
  SHIPMENT_CARRIER_TIMEOUT:
    'Đơn vị vận chuyển phản hồi quá thời gian quy định. Vui lòng kiểm tra trạng thái đơn trước khi thử lại.',
  SHIPMENT_INTERNAL_ERROR: 'Hệ thống vận chuyển đang gặp sự cố. Vui lòng thử lại sau.',
};

export const extractShipmentErrorMessage = (error) => {
  if (isCancellation(error)) {
    return '';
  }
  const errObj = error?.response?.data?.error;
  if (errObj?.code && SHIPMENT_ERROR_MESSAGES[errObj.code]) {
    return SHIPMENT_ERROR_MESSAGES[errObj.code];
  }
  return getSafeErrorMessage(error, 'Không thể tải thông tin vận chuyển.');
};
