import { formatPhoneDisplay } from '../../../../../../shared/utils/phone';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import { parseOptionalFiniteNumber } from '../../../../../../shared/utils/format';

const toFiniteNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const normalizePaymentMethod = (method) => {
  if (!method) return '';
  const upper = String(method).trim().toUpperCase();
  if (upper === 'VNPAY QR' || upper === 'VNPAY_QR') return 'VNPAY';
  return upper;
};

/**
 * Chuẩn hóa từng item trong đơn hàng từ cả live contract (items[]) và mock schema (order_items[]).
 */
export const normalizeOrderItem = (raw = {}) => {
  const unitPrice = toFiniteNumber(
    raw.unit_price_snapshot ?? raw.unit_price ?? raw.unitPrice ?? raw.price,
    0
  );
  const quantity = Math.max(1, toFiniteNumber(raw.quantity, 1));
  const lineTotal = toFiniteNumber(raw.line_total ?? raw.lineTotal, unitPrice * quantity);

  return {
    id: raw.order_item_id || raw.id || raw.sku_id || raw.product_id || '',
    order_item_id: raw.order_item_id || '',
    product_id: raw.product_id || raw.productId || '',
    sku_id: raw.sku_id || raw.skuId || raw.sku || '',
    name: raw.title_snapshot || raw.product_name || raw.name || raw.title || 'Sản phẩm',
    variant: raw.variant_label_snapshot || raw.variant_name || raw.variant || raw.sku_label_snapshot || '',
    unitPrice,
    price: unitPrice,
    quantity,
    lineTotal,
    image: sanitizeMediaUrl(raw.product_image || raw.image_url || raw.image),
  };
};

/**
 * Chuẩn hóa địa chỉ nhận hàng từ address_snapshot (live) hoặc shipping_address (legacy/mock).
 * Không bao giờ bịa địa chỉ hoặc số điện thoại giả khi dữ liệu thiếu.
 */
export const normalizeAddressSnapshot = (rawOrder = {}) => {
  const rawAddress =
    rawOrder.address_snapshot ||
    rawOrder.shipping_address ||
    rawOrder.address ||
    null;

  if (!rawAddress || typeof rawAddress !== 'object') {
    return {
      recipientName: '',
      phoneDisplay: '',
      fullAddress: '',
      hasAddress: false,
    };
  }

  const recipientName = String(
    rawAddress.recipient_name || rawAddress.recipient || rawAddress.name || rawAddress.recipientName || ''
  ).trim();

  const rawPhone = rawAddress.phone_masked || rawAddress.phone || rawAddress.phoneDisplay || '';
  const phoneStr = String(rawPhone).trim();
  const phoneDisplay = phoneStr
    ? phoneStr.includes('*')
      ? phoneStr
      : formatPhoneDisplay(phoneStr)
    : '';

  const composedAddress = [
    rawAddress.line1 || rawAddress.address,
    rawAddress.line2,
    rawAddress.ward || rawAddress.ward_name,
    rawAddress.district || rawAddress.district_name,
    rawAddress.province || rawAddress.province_name,
  ]
    .filter(Boolean)
    .map((part) => String(part).trim())
    .join(', ');

  const fullAddress = String(
    rawAddress.detail_address || rawAddress.fullAddress || composedAddress || ''
  ).trim();

  return {
    recipientName,
    phoneDisplay,
    fullAddress,
    hasAddress: Boolean(recipientName || phoneDisplay || fullAddress),
  };
};

/**
 * Chuẩn hóa thông tin thanh toán từ order.payment.* (live) hoặc các field phẳng cũ.
 * Không tự sinh payment_id giả.
 */
export const normalizePaymentInfo = (rawOrder = {}) => {
  const paymentObj = rawOrder.payment && typeof rawOrder.payment === 'object' ? rawOrder.payment : {};
  const method = normalizePaymentMethod(paymentObj.method || rawOrder.payment_method);
  const status = String(paymentObj.status || rawOrder.payment_status || '').trim().toUpperCase();
  const paymentId = paymentObj.payment_id || paymentObj.paymentId || rawOrder.payment_id || null;
  const paidAt = paymentObj.paid_at || paymentObj.paidAt || rawOrder.paid_at || null;
  const qrPayload = paymentObj.qr_payload || paymentObj.qrPayload || rawOrder.qr_payload || '';
  const paymentUrl = paymentObj.payment_url || paymentObj.paymentUrl || rawOrder.payment_url || '';
  const amount = parseOptionalFiniteNumber(
    paymentObj.amount ?? paymentObj.total_amount ?? rawOrder.payment_amount
  );

  return {
    method,
    status,
    paymentId,
    paidAt,
    amount,
    qrPayload,
    paymentUrl,
  };
};

/**
 * Chuẩn hóa các khoản tiền đơn hàng theo contract checkout/order (amounts.* hoặc legacy fields).
 */
const normalizeOrderAmounts = (rawOrder = {}) => {
  const amounts = rawOrder.amounts && typeof rawOrder.amounts === 'object' ? rawOrder.amounts : {};
  const parsedGrossShipping = parseOptionalFiniteNumber(
    amounts.gross_shipping_fee ??
      amounts.shipping_fee ??
      amounts.shippingFee ??
      rawOrder.gross_shipping_fee ??
      rawOrder.shipping_fee ??
      rawOrder.shippingFee
  );
  const parsedNetShipping = parseOptionalFiniteNumber(
    amounts.net_shipping_fee ??
      amounts.netShippingFee ??
      rawOrder.net_shipping_fee ??
      rawOrder.netShippingFee
  );
  const parsedSubtotal = parseOptionalFiniteNumber(amounts.subtotal ?? rawOrder.subtotal);
  const hasRawShippingFee = parsedGrossShipping !== null || parsedNetShipping !== null;
  const hasRawSubtotal = parsedSubtotal !== null;
  const shopDiscount = toFiniteNumber(amounts.shop_discount ?? amounts.shopDiscount, 0);
  const platformDiscount = toFiniteNumber(amounts.platform_discount ?? amounts.platformDiscount, 0);
  const freeshipDiscount = toFiniteNumber(
    amounts.freeship_discount ?? amounts.freeshipDiscount ?? rawOrder.freeship_discount,
    0
  );
  const shippingFee = parsedGrossShipping ?? parsedNetShipping ?? 0;
  const netShippingFee =
    parsedNetShipping !== null
      ? parsedNetShipping
      : hasRawShippingFee
        ? Math.max(0, shippingFee - freeshipDiscount)
        : 0;
  const parsedGoodsDiscount = parseOptionalFiniteNumber(
    amounts.goods_discount ?? amounts.goodsDiscount ?? rawOrder.goods_discount
  );
  const parsedTotalDiscount = parseOptionalFiniteNumber(
    amounts.total_discount ?? amounts.totalDiscount ?? rawOrder.total_discount
  );
  const discount = toFiniteNumber(
    amounts.discount ?? rawOrder.discount ?? rawOrder.discount_amount,
    parsedGoodsDiscount ?? shopDiscount + platformDiscount
  );
  const subtotal = parsedSubtotal ?? 0;
  const tax = toFiniteNumber(amounts.tax, 0);
  // Prefer explicit goods_discount; otherwise avoid subtracting freeshipDiscount twice when discount bundled it
  const goodsDiscount =
    parsedGoodsDiscount !== null
      ? parsedGoodsDiscount
      : freeshipDiscount > 0 && discount >= freeshipDiscount && discount === shopDiscount + platformDiscount + freeshipDiscount
        ? shopDiscount + platformDiscount
        : discount;
  const totalDiscount =
    parsedTotalDiscount !== null ? parsedTotalDiscount : goodsDiscount + freeshipDiscount;
  const fallbackTotal = hasRawSubtotal
    ? Math.max(0, subtotal + shippingFee - freeshipDiscount - goodsDiscount)
    : 0;
  const grandTotal = toFiniteNumber(
    amounts.grand_total ?? amounts.grandTotal ?? rawOrder.grand_total ?? rawOrder.totalPrice ?? rawOrder.total_amount,
    fallbackTotal
  );

  return {
    subtotal,
    hasSubtotal: hasRawSubtotal,
    shippingFee,
    hasShippingFee: hasRawShippingFee,
    netShippingFee,
    freeshipDiscount,
    shopDiscount,
    platformDiscount,
    goodsDiscount,
    totalDiscount,
    discount,
    tax,
    grandTotal,
    currency: amounts.currency || rawOrder.currency || 'VND',
  };
};

/**
 * Adapter thống nhất cho Order trên cả danh sách (/orders) và chi tiết (/orders/{id}).
 */
export const normalizeOrder = (raw = {}) => {
  const id = raw.order_id || raw.id || '';
  const orderNumber = raw.order_number || raw.orderNumber || id || '';
  const rawItems = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.order_items)
      ? raw.order_items
      : [];
  const items = rawItems.map(normalizeOrderItem);
  const address = normalizeAddressSnapshot(raw);
  const payment = normalizePaymentInfo(raw);
  const amounts = normalizeOrderAmounts(raw);
  const status = String(raw.status || '').trim().toUpperCase();

  const rawShopName =
    raw.shop?.shop_name ||
    raw.shop?.name ||
    raw.storeName ||
    raw.shop_name ||
    '';
  const hasShopName = Boolean(rawShopName);
  const isSummaryOnly =
    !Array.isArray(raw.items) &&
    !Array.isArray(raw.order_items) &&
    !raw.address_snapshot &&
    !raw.amounts;

  return {
    id,
    order_id: id,
    orderNumber,
    order_number: raw.order_number || '',
    checkoutGroupId: raw.checkout_group_id || null,
    status,
    version: raw.version ?? 1,
    hasShopName,
    isSummaryOnly,
    storeName: rawShopName || 'Gian hàng đối tác',
    shopId: raw.shop?.shop_id || raw.shop_id || null,
    items,
    address,
    payment,
    amounts,
    shipmentSummary: raw.shipment && typeof raw.shipment === 'object' ? raw.shipment : null,
    appliedVouchers: Array.isArray(raw.applied_vouchers)
      ? raw.applied_vouchers.map((v) => ({
          scope: String(v?.scope || '').toUpperCase(),
          code: v?.code || '',
          discountAmount: toFiniteNumber(v?.discount_amount, 0),
        }))
      : [],
    timeline: Array.isArray(raw.timeline) ? raw.timeline : [],
    createdAt: raw.placed_at || raw.createdAt || raw.created_at || null,
    confirmedAt: raw.confirmed_at || null,
    shippedAt: raw.shipped_at || raw.shipping_at || null,
    deliveredAt: raw.delivered_at || raw.completed_at || null,
    cancelledAt: raw.cancelled_at || null,
    expiresAt: raw.reservation_expires_at || raw.expires_at || null,
    totalPrice: amounts.grandTotal,
  };
};

/**
 * Kiểm tra đơn hàng có tối thiểu 1 item đủ định danh (product_id & sku_id) để thực hiện Mua lại.
 */
export const hasValidReorderItems = (items) =>
  Array.isArray(items) &&
  items.length > 0 &&
  items.every((item) => Boolean((item?.product_id || item?.id) && (item?.sku_id || item?.id)));
