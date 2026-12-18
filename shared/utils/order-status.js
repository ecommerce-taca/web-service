/**
 * Pure Order & Payment state machine helpers shared across Web (apps/buyer) and Mobile (mobile/).
 * Contains zero UI-framework or icon-library imports so Node tests, React Web, and React Native can share directly.
 */

export const ORDER_STATUS_VALUES = Object.freeze([
  'PENDING_INVENTORY',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
]);

export const isPendingPaymentStatus = (status) =>
  String(status || '').trim().toUpperCase() === 'PENDING_PAYMENT';

export const isDeliveredStatus = (status) => {
  const s = String(status || '').trim().toUpperCase();
  return s === 'DELIVERED' || s === 'COMPLETED';
};

export const isShippedStatus = (status) => {
  const s = String(status || '').trim().toUpperCase();
  return s === 'SHIPPED' || s === 'SHIPPING';
};

const CANCELLABLE_ORDER_STATUSES = Object.freeze(
  new Set(['PENDING_INVENTORY', 'PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING'])
);

export const isCancellableOrderStatus = (status) => {
  const s = String(status || '').trim().toUpperCase();
  if (!s) return false;
  return CANCELLABLE_ORDER_STATUSES.has(s);
};

/**
 * Chỉ cho phép thao tác thanh toán QR khi đơn không hủy, đang ở trạng thái PENDING_PAYMENT
 * và giao dịch thanh toán chưa chuyển sang SUCCESS.
 */
export const canPayOrderWithVnpay = (order) => {
  if (!order) return false;
  const status = String(order.status || '').trim().toUpperCase();
  const paymentStatus = String(order.payment?.status || order.payment_status || '')
    .trim()
    .toUpperCase();
  return status === 'PENDING_PAYMENT' && paymentStatus !== 'SUCCESS';
};

export const getOrderStatusMeta = (status) => {
  const s = String(status || '').trim().toUpperCase();
  switch (s) {
    case 'PENDING_INVENTORY':
      return { label: 'Đang kiểm tra tồn kho', variant: 'warning' };
    case 'PENDING_PAYMENT':
      return { label: 'Chờ thanh toán', variant: 'warning' };
    case 'CONFIRMED':
    case 'PENDING':
      return { label: 'Đã xác nhận', variant: 'info' };
    case 'PROCESSING':
      return { label: 'Đang chuẩn bị hàng', variant: 'info' };
    case 'SHIPPED':
    case 'SHIPPING':
      return { label: 'Đang giao hàng', variant: 'info' };
    case 'DELIVERED':
    case 'COMPLETED':
      return { label: 'Hoàn thành', variant: 'success' };
    case 'CANCELLED':
      return { label: 'Đã hủy', variant: 'neutral' };
    default:
      return { label: s || 'Đang xử lý', variant: 'neutral' };
  }
};

/**
 * Khớp đầy đủ 7 trạng thái trong PaymentStatus.java (payment-wallet-service):
 * PENDING | PENDING_COD | SUCCESS | FAILED | EXPIRED | PARTIALLY_REFUNDED | REFUNDED
 */
export const getPaymentStatusMeta = (
  paymentStatus,
  paymentMethod,
  { compactCodLabel = false } = {}
) => {
  const s = String(paymentStatus || '').trim().toUpperCase();
  const m = String(paymentMethod || '').trim().toUpperCase();
  const codLabel = compactCodLabel
    ? 'Thanh toán khi nhận hàng'
    : 'Thanh toán khi nhận hàng (COD)';
  switch (s) {
    case 'SUCCESS':
      return { label: 'Đã thanh toán', variant: 'success' };
    case 'PENDING':
      return { label: 'Chờ thanh toán VNPAY', variant: 'warning' };
    case 'PENDING_COD':
      return { label: codLabel, variant: 'neutral' };
    case 'FAILED':
      return { label: 'Thanh toán thất bại', variant: 'danger' };
    case 'EXPIRED':
      return { label: 'Hết hạn thanh toán', variant: 'neutral' };
    case 'PARTIALLY_REFUNDED':
      return { label: 'Hoàn tiền một phần', variant: 'info' };
    case 'REFUNDED':
      return { label: 'Đã hoàn tiền', variant: 'info' };
    default:
      return {
        label: m === 'COD' ? codLabel : 'Chưa thanh toán',
        variant: 'neutral',
      };
  }
};
