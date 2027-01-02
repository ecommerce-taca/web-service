/**
 * Adapter & State Machine chuẩn cho Seller Orders theo `order-service@main`:
 * - OrderStatus enum: PENDING_INVENTORY | PENDING_PAYMENT | CONFIRMED | PROCESSING | SHIPPED | DELIVERED | CANCELLED
 * - Hỗ trợ song song Live DTO (`OrderReadService`) và Mock Data (`SELLER_MOCK_DATA.orders.items`)
 */

export const SELLER_ORDER_TABS = Object.freeze([
  { id: 'ALL', label: 'Tất cả' },
  { id: 'CONFIRMED', label: 'Chờ xác nhận' },
  { id: 'PROCESSING', label: 'Đang chuẩn bị' },
  { id: 'SHIPPED', label: 'Đang giao' },
  { id: 'DELIVERED', label: 'Đã giao' },
  { id: 'PENDING_INVENTORY', label: 'Đang giữ kho' },
  { id: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { id: 'CANCELLED', label: 'Đã hủy' },
]);

const VALID_BE_ORDER_STATUSES = new Set([
  'PENDING_INVENTORY',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
]);

const LEGACY_TAB_TO_BE_STATUS = Object.freeze({
  pending: 'CONFIRMED',
  preparing: 'PROCESSING',
  processing: 'PROCESSING',
  shipping: 'SHIPPED',
  shipped: 'SHIPPED',
  completed: 'DELIVERED',
  delivered: 'DELIVERED',
  cancelled: 'CANCELLED',
});

export const normalizeSellerTabKey = (tab) => {
  if (!tab) return 'ALL';
  const raw = String(tab).trim();
  const upper = raw.toUpperCase();
  if (upper === 'ALL') return 'ALL';
  if (VALID_BE_ORDER_STATUSES.has(upper)) return upper;
  const legacy = LEGACY_TAB_TO_BE_STATUS[raw.toLowerCase()];
  return legacy || 'ALL';
};

export const mapSellerTabToBeStatus = (tab) => {
  const normalized = normalizeSellerTabKey(tab);
  return normalized === 'ALL' ? undefined : normalized;
};

const toFiniteNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseLegacyMoney = (val) => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const digits = val.replace(/\D/g, '');
    return digits ? Number(digits) : 0;
  }
  return 0;
};

/**
 * Ánh xạ trạng thái đơn hàng & quyền thao tác của Seller đúng 100% theo `FulfillmentService` & `OrderCancellationService`:
 * - ACCEPT: chỉ CONFIRMED -> PROCESSING
 * - SHIP: chỉ PROCESSING -> SHIPPED (hoặc 202 PENDING_RECONCILIATION)
 * - CANCEL (Seller): chỉ CONFIRMED hoặc PROCESSING
 */
export const getSellerOrderStatusMeta = (
  status,
  { shipmentStatus, reconciliationPending = false, legacyStatusType } = {}
) => {
  let code = String(status || '').trim().toUpperCase();

  if (!VALID_BE_ORDER_STATUSES.has(code) && code !== 'PENDING_RECONCILIATION') {
    const mapped = LEGACY_TAB_TO_BE_STATUS[String(legacyStatusType || '').toLowerCase()];
    if (mapped) code = mapped;
  }

  const normalizedShipment = String(shipmentStatus || '').trim().toUpperCase();
  if (
    reconciliationPending ||
    code === 'PENDING_RECONCILIATION' ||
    (code === 'PROCESSING' && normalizedShipment === 'PENDING_RECONCILIATION')
  ) {
    return {
      code: 'PENDING_RECONCILIATION',
      label: 'Chờ đối soát vận đơn',
      badgeType: 'warning',
      canAccept: false,
      canShip: false,
      canCancel: false,
      isReconciling: true,
    };
  }

  switch (code) {
    case 'PENDING_INVENTORY':
      return {
        code,
        label: 'Đang giữ tồn kho',
        badgeType: 'pending',
        canAccept: false,
        canShip: false,
        canCancel: false,
        isReconciling: false,
      };
    case 'PENDING_PAYMENT':
      return {
        code,
        label: 'Chờ thanh toán',
        badgeType: 'pending',
        canAccept: false,
        canShip: false,
        canCancel: false,
        isReconciling: false,
      };
    case 'CONFIRMED':
      return {
        code,
        label: 'Chờ xác nhận',
        badgeType: 'pending',
        canAccept: true,
        canShip: false,
        canCancel: true,
        isReconciling: false,
      };
    case 'PROCESSING':
      return {
        code,
        label: 'Đang chuẩn bị hàng',
        badgeType: 'preparing',
        canAccept: false,
        canShip: true,
        canCancel: true,
        isReconciling: false,
      };
    case 'SHIPPED':
      return {
        code,
        label: 'Đang giao hàng',
        badgeType: 'shipping',
        canAccept: false,
        canShip: false,
        canCancel: false,
        isReconciling: false,
      };
    case 'DELIVERED':
      return {
        code,
        label: 'Đã giao hàng',
        badgeType: 'completed',
        canAccept: false,
        canShip: false,
        canCancel: false,
        isReconciling: false,
      };
    case 'CANCELLED':
      return {
        code,
        label: 'Đã hủy',
        badgeType: 'out_of_stock',
        canAccept: false,
        canShip: false,
        canCancel: false,
        isReconciling: false,
      };
    default:
      return {
        code: code || 'UNKNOWN',
        label: 'Chưa xác định',
        badgeType: 'draft',
        canAccept: false,
        canShip: false,
        canCancel: false,
        isReconciling: false,
      };
  }
};

const getSellerPaymentMeta = (paymentMethod, paymentStatus) => {
  const method = String(paymentMethod || '').trim().toUpperCase();
  const status = String(paymentStatus || '').trim().toUpperCase();

  const methodLabel = method === 'VNPAY' ? 'VNPAY QR' : method === 'COD' ? 'COD' : method || '—';

  let statusLabel = 'Chưa thanh toán';
  let statusClass = 'bg-slate-100 text-slate-600';

  switch (status) {
    case 'SUCCESS':
      statusLabel = 'Đã thanh toán';
      statusClass = 'bg-emerald-50 text-emerald-700';
      break;
    case 'PENDING':
      statusLabel = 'Chờ thanh toán';
      statusClass = 'bg-amber-50 text-amber-700';
      break;
    case 'PENDING_COD':
      statusLabel = 'Thu hộ (COD)';
      statusClass = 'bg-slate-100 text-slate-700';
      break;
    case 'FAILED':
      statusLabel = 'Thất bại';
      statusClass = 'bg-rose-50 text-rose-700';
      break;
    case 'EXPIRED':
      statusLabel = 'Hết hạn';
      statusClass = 'bg-slate-100 text-slate-500';
      break;
    case 'PARTIALLY_REFUNDED':
      statusLabel = 'Hoàn một phần';
      statusClass = 'bg-indigo-50 text-indigo-700';
      break;
    case 'REFUNDED':
      statusLabel = 'Đã hoàn tiền';
      statusClass = 'bg-indigo-50 text-indigo-700';
      break;
    default:
      if (method === 'COD') {
        statusLabel = 'Thu hộ (COD)';
      }
      break;
  }

  return { method, methodLabel, status, statusLabel, statusClass };
};

const composeAddressText = (addr) => {
  if (!addr) return '';
  if (typeof addr === 'string') return addr.trim();
  if (typeof addr !== 'object') return '';
  const parts = [
    addr.line1 || addr.address,
    addr.line2,
    addr.ward || addr.ward_name,
    addr.district || addr.district_name,
    addr.province || addr.province_name,
  ]
    .filter(Boolean)
    .map((p) => String(p).trim());
  return String(addr.detail_address || addr.full_address || parts.join(', ')).trim();
};

/**
 * Chuẩn hóa từng item đơn hàng (Live BE `items[]` hoặc Mock).
 */
const normalizeSellerOrderItem = (raw = {}) => {
  const quantity = Math.max(1, toFiniteNumber(raw.quantity, 1));
  const unitPrice = toFiniteNumber(
    raw.unit_price_snapshot ?? raw.unit_price ?? raw.price,
    0
  );
  const parsedAmount = raw.amount !== undefined ? parseLegacyMoney(raw.amount) : null;
  const lineTotal = toFiniteNumber(
    raw.line_total ?? parsedAmount,
    unitPrice * quantity
  );

  return {
    id: raw.order_item_id || raw.id || raw.sku_id || raw.product_id || '',
    order_item_id: raw.order_item_id || '',
    product_id: raw.product_id || raw.productId || '',
    sku_id: raw.sku_id || raw.skuId || raw.sku || '',
    name: raw.title_snapshot || raw.product_name || raw.name || raw.title || 'Sản phẩm',
    variant: raw.variant_label_snapshot || raw.variant_name || raw.variant || '',
    sku: raw.sku_id || raw.sku || raw.seller_sku || '',
    unitPrice,
    quantity,
    lineTotal,
    image: raw.product_image || raw.image_url || raw.image || '',
  };
};

/**
 * Chuẩn hóa Order Summary (list) & Order Detail cho Seller Portal.
 */
export const normalizeSellerOrder = (raw = {}) => {
  const id = String(raw.order_id || raw.id || '');
  const orderNumber = String(raw.order_number || raw.orderNumber || id || '');

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems.map(normalizeSellerOrderItem);
  const isSummaryOnly =
    !Array.isArray(raw.items) && !raw.address_snapshot && !raw.amounts && !raw.product;

  const paymentObj = raw.payment && typeof raw.payment === 'object' ? raw.payment : {};
  const paymentMeta = getSellerPaymentMeta(
    paymentObj.method || raw.payment_method,
    paymentObj.status || raw.payment_status
  );

  const shipmentObj = raw.shipment && typeof raw.shipment === 'object' ? raw.shipment : null;
  const shipmentStatus = shipmentObj?.status || raw.shipment_status || null;
  const statusMeta = getSellerOrderStatusMeta(raw.status, {
    shipmentStatus,
    reconciliationPending: Boolean(raw.reconciliationPending),
    legacyStatusType: raw.status_type || raw.statusType,
  });

  const addrObj =
    raw.address_snapshot && typeof raw.address_snapshot === 'object'
      ? raw.address_snapshot
      : null;

  const buyerNameMasked = String(
    raw.buyer_name_masked ||
      addrObj?.recipient_name_masked ||
      addrObj?.recipient_name ||
      raw.customer ||
      'Khách hàng'
  ).trim();

  const phoneMasked = String(addrObj?.phone_masked || raw.phone || '').trim();
  const addressText = composeAddressText(addrObj || raw.shipping_address || raw.address);

  const toOptionalNum = (val) => {
    if (val === null || val === undefined || typeof val === 'boolean') return null;
    if (typeof val === 'string' && val.trim() === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };
  const amountsRaw = raw.amounts && typeof raw.amounts === 'object' ? raw.amounts : {};
  const parsedGrossShipping = toOptionalNum(
    amountsRaw.gross_shipping_fee ??
      amountsRaw.shipping_fee ??
      amountsRaw.shippingFee ??
      raw.gross_shipping_fee ??
      raw.shipping_fee ??
      raw.shippingFee
  );
  const parsedNetShipping = toOptionalNum(
    amountsRaw.net_shipping_fee ??
      amountsRaw.netShippingFee ??
      raw.net_shipping_fee ??
      raw.netShippingFee
  );
  const parsedSubtotal = toOptionalNum(amountsRaw.subtotal ?? raw.subtotal);
  const hasRawShippingFee = parsedGrossShipping !== null || parsedNetShipping !== null;
  const hasRawSubtotal = parsedSubtotal !== null;
  const parsedGrandTotal = toOptionalNum(amountsRaw.grand_total ?? raw.grand_total);
  const grandTotal =
    parsedGrandTotal !== null
      ? parsedGrandTotal
      : toFiniteNumber(
          parseLegacyMoney(
            typeof raw.cod_amount === 'string' ? raw.cod_amount : raw.amount
          ),
          0
        );
  const subtotal = parsedSubtotal ?? 0;
  const shopDiscount = toFiniteNumber(amountsRaw.shop_discount, 0);
  const platformDiscount = toFiniteNumber(amountsRaw.platform_discount, 0);
  const parsedGoodsDiscount = toOptionalNum(amountsRaw.goods_discount ?? raw.goods_discount);
  const parsedTotalDiscount = toOptionalNum(amountsRaw.total_discount ?? raw.total_discount);
  const shippingFee = parsedGrossShipping ?? parsedNetShipping ?? 0;
  const freeshipDiscount = toFiniteNumber(amountsRaw.freeship_discount ?? raw.freeship_discount, 0);
  const netShippingFee =
    parsedNetShipping !== null
      ? parsedNetShipping
      : hasRawShippingFee
        ? Math.max(0, shippingFee - freeshipDiscount)
        : 0;
  const discount = toFiniteNumber(
    amountsRaw.discount ?? raw.discount,
    parsedGoodsDiscount ?? shopDiscount + platformDiscount
  );
  const goodsDiscount = parsedGoodsDiscount !== null ? parsedGoodsDiscount : discount;
  const totalDiscount =
    parsedTotalDiscount !== null ? parsedTotalDiscount : goodsDiscount + freeshipDiscount;
  const tax = toFiniteNumber(amountsRaw.tax, 0);

  const appliedVouchers = Array.isArray(raw.applied_vouchers)
    ? raw.applied_vouchers.map((v) => ({
        scope: String(v?.scope || '').toUpperCase(),
        code: v?.code || '',
        discountAmount: toFiniteNumber(v?.discount_amount, 0),
      }))
    : [];

  const carrier = shipmentObj?.carrier || raw.carrier || null;
  const trackingCode = shipmentObj?.tracking_code || raw.tracking_code || null;

  return {
    id,
    order_id: id,
    orderNumber,
    order_number: raw.order_number || orderNumber,
    checkoutGroupId: raw.checkout_group_id || null,
    version: raw.version ?? 1,
    status: statusMeta.code,
    statusLabel: statusMeta.label,
    status_type: statusMeta.badgeType,
    badgeType: statusMeta.badgeType,
    canAccept: statusMeta.canAccept,
    canShip: statusMeta.canShip,
    canCancel: statusMeta.canCancel,
    isReconciling: statusMeta.isReconciling,
    isSummaryOnly,
    buyerNameMasked,
    customer: buyerNameMasked,
    phoneMasked,
    phone: phoneMasked,
    addressText,
    address: addressText,
    payment: {
      method: paymentMeta.method,
      methodLabel: paymentMeta.methodLabel,
      status: paymentMeta.status,
      statusLabel: paymentMeta.statusLabel,
      statusClass: paymentMeta.statusClass,
      paymentId: paymentObj.payment_id || null,
    },
    payment_method: paymentMeta.methodLabel,
    shipmentSummary: shipmentObj,
    shipmentStatus,
    carrier,
    trackingCode,
    items,
    product: raw.product || items[0]?.name || '',
    sku: raw.sku || items[0]?.sku || '',
    quantity: raw.quantity ?? (items.reduce((sum, i) => sum + i.quantity, 0) || 1),
    appliedVouchers,
    amounts: {
      subtotal,
      hasSubtotal: hasRawSubtotal,
      shopDiscount,
      platformDiscount,
      shippingFee,
      hasShippingFee: hasRawShippingFee,
      netShippingFee,
      freeshipDiscount,
      goodsDiscount,
      totalDiscount,
      discount,
      tax,
      grandTotal,
      hasGrandTotal: parsedGrandTotal !== null,
      currency: amountsRaw.currency || raw.currency || 'VND',
    },
    grandTotal,
    cod_amount: raw.cod_amount,
    amount: raw.amount,
    sla: raw.sla || null,
    placedAt: raw.placed_at || raw.created_at || null,
    createdAt: raw.created_at || raw.placed_at || null,
    created_at: raw.created_at || raw.placed_at || null,
  };
};

/**
 * Chuyển ngày `YYYY-MM-DD` sang ISO-8601 UTC (`Instant.parse` trong `OrderExportService.java`).
 */
export const formatExportDateToUtcIso = (dateStr, isEndOfDay = false) => {
  if (!dateStr) return undefined;
  const trimmed = String(dateStr).trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const localDate = new Date(
      isEndOfDay ? `${trimmed}T23:59:59.999` : `${trimmed}T00:00:00.000`
    );
    return Number.isNaN(localDate.getTime()) ? undefined : localDate.toISOString();
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
};

/**
 * Ghép lý do hủy đơn hợp lệ (`<= 500` ký tự) đúng contract `POST /seller/orders/{id}/cancel` (`{ reason, version }`).
 */
export const formatSellerCancelReason = (selectedLabel, customNote = '') => {
  const base = String(selectedLabel || 'SELLER_REQUEST').trim();
  const note = String(customNote || '').trim();
  const combined = note ? `${base}: ${note}` : base;
  return combined.slice(0, 500);
};

/**
 * Parse `tax_breakdown` từ `GET /seller/orders/{id}/invoice` (BE lưu dạng JSON string).
 */
export const parseInvoiceTaxBreakdown = (raw) => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
};
