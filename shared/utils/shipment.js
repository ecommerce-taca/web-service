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
  },
  PENDING_RECONCILIATION: {
    label: 'Đang đối soát vận đơn',
    badgeClass: 'text-amber-700 bg-amber-50 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  CREATED: {
    label: 'Đã tạo vận đơn',
    badgeClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    dotClass: 'bg-indigo-600',
  },
  PICKED_UP: {
    label: 'Đã lấy hàng',
    badgeClass: 'text-blue-700 bg-blue-50 border-blue-200',
    dotClass: 'bg-blue-600',
  },
  IN_TRANSIT: {
    label: 'Đang trung chuyển',
    badgeClass: 'text-sky-700 bg-sky-50 border-sky-200',
    dotClass: 'bg-sky-600',
  },
  DELIVERED: {
    label: 'Giao thành công',
    badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  FAILED: {
    label: 'Giao thất bại',
    badgeClass: 'text-rose-700 bg-rose-50 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  CANCELLED: {
    label: 'Đã hủy vận đơn',
    badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
    dotClass: 'bg-slate-400',
  },
};

export const getShipmentStatusInfo = (status) => {
  const key = String(status || '').toUpperCase();
  return (
    SHIPMENT_STATUS_META[key] || {
      label: status || 'Không xác định',
      badgeClass: 'text-slate-600 bg-slate-100 border-slate-200',
      dotClass: 'bg-slate-400',
    }
  );
};

export const CARRIER_LABELS = {
  GHN: 'Giao Hàng Nhanh (GHN)',
  SPX: 'Shopee Express (SPX)',
  'J&T': 'J&T Express',
  J_AND_T: 'J&T Express',
  MOCK: 'Đơn vị vận chuyển nội bộ (MOCK)',
};

export const getCarrierDisplayName = (carrier) => {
  if (!carrier) return 'Đơn vị vận chuyển';
  const key = String(carrier).trim().toUpperCase();
  return CARRIER_LABELS[key] || carrier;
};

const SHIPMENT_ERROR_MESSAGES = {
  SHIPMENT_INVALID_INPUT: 'Thông tin vận chuyển không hợp lệ.',
  SHIPMENT_UNAUTHENTICATED: 'Vui lòng đăng nhập để xem thông tin vận chuyển.',
  SHIPMENT_FORBIDDEN: 'Bạn không có quyền xem thông tin vận đơn này.',
  SHIPMENT_NOT_FOUND: 'Đơn hàng chưa có thông tin vận đơn.',
  SHIPMENT_STATE_INVALID: 'Trạng thái vận đơn không hợp lệ cho thao tác này.',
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
