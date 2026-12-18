/**
 * Unified, platform-agnostic status registry barrel for Order, Shipment, and KYC statuses.
 * Re-exports existing canonical helpers from order-status.js and shipment.js so Web and Mobile
 * share a single source of truth without duplicating switch/if chains.
 */

export {
  ORDER_STATUS_VALUES,
  isPendingPaymentStatus,
  isDeliveredStatus,
  isShippedStatus,
  isCancellableOrderStatus,
  canPayOrderWithVnpay,
  getOrderStatusMeta,
  getPaymentStatusMeta,
} from './order-status';

export {
  SHIPMENT_STATUS_META,
  getShipmentStatusInfo,
  CARRIER_LABELS,
  getCarrierDisplayName,
} from './shipment';

export const KYC_STATUS_META = Object.freeze({
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
  PENDING: { label: 'Chờ duyệt KYC', tone: 'warning' },
  NEEDS_INFO: { label: 'Cần bổ sung hồ sơ', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Đã từ chối', tone: 'danger' },
});

export const getKycStatusMeta = (status) => {
  const key = String(status || '').trim().toUpperCase();
  return KYC_STATUS_META[key] || { label: status || 'Không xác định', tone: 'neutral' };
};
