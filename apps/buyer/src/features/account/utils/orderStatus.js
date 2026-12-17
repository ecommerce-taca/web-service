import {
  Clock,
  PackageCheck,
  Package,
  Truck,
  CheckCircle2,
  AlertCircle,
  CreditCard,
} from 'lucide-react';

export const ORDER_STATUS_VALUES = Object.freeze([
  'PENDING_INVENTORY',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
]);

const formatTimelineTimestamp = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN');
};

export const isPendingPaymentStatus = (status) => status === 'PENDING_PAYMENT';

export const isDeliveredStatus = (status) =>
  status === 'DELIVERED' || status === 'COMPLETED';

export const isShippedStatus = (status) =>
  status === 'SHIPPED' || status === 'SHIPPING';

export const isCancellableOrderStatus = (status) => {
  const s = String(status || '').trim().toUpperCase();
  if (!s) return false;
  return s !== 'CANCELLED' && s !== 'SHIPPED' && s !== 'DELIVERED' && s !== 'COMPLETED';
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

/**
 * Chuẩn hóa ánh xạ trạng thái xử lý đơn hàng (khớp BE order-service enum + tương thích mock cũ).
 */
export const getOrderStatusInfo = (status) => {
  switch (status) {
    case 'PENDING_INVENTORY':
      return {
        label: 'Đang kiểm tra tồn kho',
        colorClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
        icon: Clock,
      };
    case 'PENDING_PAYMENT':
      return {
        label: 'Chờ thanh toán',
        colorClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
        icon: CreditCard,
      };
    case 'CONFIRMED':
      return {
        label: 'Đã xác nhận',
        colorClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
        icon: PackageCheck,
      };
    case 'PROCESSING':
      return {
        label: 'Đang chuẩn bị',
        colorClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
        icon: Package,
      };
    case 'SHIPPED':
      return {
        label: 'Đang giao hàng',
        colorClass: 'bg-blue-50 text-blue-700 border-blue-200/80',
        icon: Truck,
      };
    case 'SHIPPING':
      return {
        label: 'Đang vận chuyển',
        colorClass: 'bg-blue-50 text-blue-700 border-blue-200/80',
        icon: Truck,
      };
    case 'DELIVERED':
      return {
        label: 'Đã giao hàng',
        colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
        icon: CheckCircle2,
      };
    case 'COMPLETED':
      return {
        label: 'Giao thành công',
        colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
        icon: CheckCircle2,
      };
    case 'PENDING':
      return {
        label: 'Chờ xác nhận',
        colorClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
        icon: Clock,
      };
    case 'CANCELLED':
      return {
        label: 'Đã hủy',
        colorClass: 'bg-slate-100 text-slate-600 border-slate-200',
        icon: AlertCircle,
      };
    default:
      return {
        label: status || 'Đang xử lý',
        colorClass: 'bg-slate-50 text-slate-700 border-slate-200',
        icon: Clock,
      };
  }
};

/**
 * Phân tách rõ trạng thái thanh toán (payment.status) với trạng thái xử lý đơn hàng (order.status).
 */
export const getPaymentStatusInfo = (paymentStatus, paymentMethod) => {
  const status = String(paymentStatus || '').trim().toUpperCase();
  const method = String(paymentMethod || '').trim().toUpperCase();

  switch (status) {
    case 'SUCCESS':
      return {
        label: 'Đã thanh toán',
        colorClass: 'font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-[11px]',
      };
    case 'PENDING':
      return {
        label: 'Chờ thanh toán',
        colorClass: 'font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded text-[11px]',
      };
    case 'PENDING_COD':
      return {
        label: 'Thanh toán khi nhận hàng',
        colorClass: 'font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[11px]',
      };
    case 'FAILED':
      return {
        label: 'Thanh toán thất bại',
        colorClass: 'font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded text-[11px]',
      };
    case 'EXPIRED':
      return {
        label: 'Hết hạn thanh toán',
        colorClass: 'font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded text-[11px]',
      };
    case 'PARTIALLY_REFUNDED':
      return {
        label: 'Hoàn tiền một phần',
        colorClass: 'font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded text-[11px]',
      };
    case 'REFUNDED':
      return {
        label: 'Đã hoàn tiền',
        colorClass: 'font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded text-[11px]',
      };
    default:
      return {
        label: method === 'COD' ? 'Thanh toán khi nhận hàng' : 'Chưa thanh toán',
        colorClass: 'font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded text-[11px]',
      };
  }
};

/**
 * Xây dựng 4 mốc tiến trình fulfillment nhất quán cho cả 6 enum BE và mock schema cũ.
 * Đảm bảo PENDING_PAYMENT / PENDING KHÔNG đánh dấu nhầm "Đã xác nhận đơn" là đã qua.
 */
export const getOrderTimelineSteps = (order = {}) => {
  const status = String(order.status || '').trim().toUpperCase();
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  const findTimelineTime = (...targetStatuses) => {
    const allowed = new Set(targetStatuses.map((s) => String(s || '').toUpperCase()));
    const entry = timeline.find((item) => allowed.has(String(item?.status || '').toUpperCase()));
    return formatTimelineTimestamp(entry?.occurred_at);
  };

  const isCancelled = status === 'CANCELLED';
  const confirmedStages = new Set([
    'CONFIRMED',
    'PROCESSING',
    'SHIPPED',
    'SHIPPING',
    'DELIVERED',
    'COMPLETED',
  ]);
  const shippedStages = new Set(['SHIPPED', 'SHIPPING', 'DELIVERED', 'COMPLETED']);
  const deliveredStages = new Set(['DELIVERED', 'COMPLETED']);

  const confirmedTime =
    formatTimelineTimestamp(order.confirmedAt || order.confirmed_at) ||
    findTimelineTime('CONFIRMED');
  const processingTime = findTimelineTime('PROCESSING');
  const shippedTime =
    formatTimelineTimestamp(order.shippedAt || order.shipped_at || order.shipping_at) ||
    findTimelineTime('SHIPPED', 'SHIPPING');
  const completedTime = isCancelled
    ? formatTimelineTimestamp(order.cancelledAt || order.cancelled_at) || findTimelineTime('CANCELLED')
    : formatTimelineTimestamp(order.deliveredAt || order.delivered_at || order.completed_at) ||
      findTimelineTime('DELIVERED', 'COMPLETED');

  return [
    {
      title:
        status === 'PENDING_INVENTORY'
          ? 'Đang kiểm tra tồn kho'
          : 'Đặt hàng thành công',
      time:
        formatTimelineTimestamp(order.createdAt || order.placed_at || order.created_at) ||
        findTimelineTime('PENDING_INVENTORY') ||
        findTimelineTime('PENDING_PAYMENT'),
      isPassed: true,
      icon: Clock,
    },
    {
      title: status === 'PROCESSING' ? 'Đang chuẩn bị hàng' : 'Đã xác nhận đơn',
      time: status === 'PROCESSING' ? processingTime || confirmedTime : confirmedTime,
      isPassed: isCancelled ? Boolean(confirmedTime || processingTime) : confirmedStages.has(status),
      icon: status === 'PROCESSING' ? Package : PackageCheck,
    },
    {
      title: 'Đang vận chuyển',
      time: shippedTime,
      isPassed: isCancelled ? Boolean(shippedTime) : shippedStages.has(status),
      icon: Truck,
    },
    {
      title: isCancelled ? 'Đã hủy đơn' : 'Giao thành công',
      time: completedTime,
      isPassed: isCancelled || deliveredStages.has(status),
      icon: isCancelled ? AlertCircle : CheckCircle2,
    },
  ];
};
