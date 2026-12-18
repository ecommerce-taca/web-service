import { appStorage, STORAGE_KEYS } from '../../../lib/storage';

// Fixture chuẩn hóa theo MOBILE_UX_BEHAVIOR_SPEC.md (DATA-01)
export const DEFAULT_MOCK_VOUCHERS = [
  {
    voucher_id: 'vch-freeship-35',
    code: 'FREESHIP35',
    title: 'Miễn phí vận chuyển tối đa 35.000đ',
    subtitle: 'Đơn từ 300.000đ · Áp dụng toàn sàn',
    scope: 'FREESHIP',
    discount_type: 'FREESHIP',
    value: 35000,
    max_discount: 35000,
    min_order: 300000,
    expires_at: '2027-12-31T23:59:59Z',
  },
  {
    voucher_id: 'vch-taca-1212',
    code: 'TACA1212',
    title: 'Giảm 150.000đ cho đơn từ 2.000.000đ',
    subtitle: 'Voucher Taca Sàn · Áp dụng mọi ngành hàng',
    scope: 'PLATFORM',
    discount_type: 'FIXED',
    value: 150000,
    max_discount: 150000,
    min_order: 2000000,
    expires_at: '2027-12-31T23:59:59Z',
  },
  {
    voucher_id: 'vch-taca-10pct',
    code: 'TACA10P',
    title: 'Giảm 10% tối đa 500.000đ',
    subtitle: 'Đơn từ 5.000.000đ · Thanh toán VNPAY / COD',
    scope: 'PLATFORM',
    discount_type: 'PERCENT',
    value: 10,
    max_discount: 500000,
    min_order: 5000000,
    expires_at: '2027-12-31T23:59:59Z',
  },
  {
    voucher_id: 'vch-shop-audio-100',
    code: 'AUDIO100K',
    title: 'Giảm 100.000đ cho đơn Shop từ 1.000.000đ',
    subtitle: 'Voucher Taca Audio Official · Cộng dồn với Voucher Sàn',
    scope: 'SHOP',
    shop_id: 'shop-taca-audio',
    shop_name: 'Taca Audio Official',
    discount_type: 'FIXED',
    value: 100000,
    min_order: 1000000,
    expires_at: '2027-12-31T23:59:59Z',
  },
];

export const DEFAULT_MOCK_ORDERS = [
  {
    order_id: 'ORD-8719',
    order_number: 'ORD-8719',
    status: 'SHIPPED',
    version: 2,
    shop_id: 'shop-anker-vn',
    shop_name: 'Anker Vietnam Flagship',
    payment: {
      method: 'VNPAY',
      status: 'SUCCESS',
      payment_id: 'pay-8719',
      paid_at: '2026-12-13T07:15:00Z',
    },
    amounts: {
      subtotal: 890000,
      shipping_fee: 35000,
      freeship_discount: 35000,
      discount: 0,
      grand_total: 890000,
    },
    address_snapshot: {
      recipient_name: 'Nguyễn Minh Anh',
      phone: '+84909123456',
      detail_address: '268 Lý Thường Kiệt, Phường 14, Quận 10, TP. Hồ Chí Minh',
    },
    items: [
      {
        order_item_id: 'oi-8719-1',
        product_id: 'prod-anker-65w',
        sku_id: 'sku-anker-65w-wht',
        title_snapshot: 'Sạc nhanh Anker Nano 65W GaN II 3 cổng USB-C',
        variant_label_snapshot: 'Trắng · 3 cổng USB-C',
        unit_price_snapshot: 890000,
        quantity: 1,
        line_total: 890000,
        image_url:
          'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=400&auto=format&fit=crop&q=80',
      },
    ],
    placed_at: '2026-12-13T07:12:00Z',
  },
  {
    order_id: 'ORD-8502',
    order_number: 'ORD-8502',
    status: 'DELIVERED',
    version: 3,
    shop_id: 'shop-keychron-vn',
    shop_name: 'Keychron Official VN',
    payment: {
      method: 'COD',
      status: 'SUCCESS',
      payment_id: null,
      paid_at: '2026-12-10T10:20:00Z',
    },
    amounts: {
      subtotal: 2190000,
      shipping_fee: 35000,
      freeship_discount: 35000,
      discount: 100000,
      grand_total: 2090000,
    },
    address_snapshot: {
      recipient_name: 'Nguyễn Minh Anh',
      phone: '+84909123456',
      detail_address: '268 Lý Thường Kiệt, Phường 14, Quận 10, TP. Hồ Chí Minh',
    },
    items: [
      {
        order_item_id: 'oi-8502-1',
        product_id: 'prod-keychron-k2-pro',
        sku_id: 'sku-kc-k2pro-brown',
        title_snapshot: 'Bàn phím cơ Keychron K2 Pro QMK/VIA',
        variant_label_snapshot: 'Brown Switch · Nhôm đen',
        unit_price_snapshot: 2190000,
        quantity: 1,
        line_total: 2190000,
        image_url:
          'https://images.unsplash.com/photo-1595225476474-87563907a212?w=400&auto=format&fit=crop&q=80',
      },
    ],
    placed_at: '2026-12-08T09:00:00Z',
  },
];

export const readMockOrders = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_ORDERS, null);
  if (Array.isArray(stored)) return stored;
  await appStorage.setJSON(STORAGE_KEYS.MOCK_ORDERS, DEFAULT_MOCK_ORDERS);
  return DEFAULT_MOCK_ORDERS;
};

export const writeMockOrders = async (list) => {
  await appStorage.setJSON(STORAGE_KEYS.MOCK_ORDERS, list);
  return list;
};

export const readMockPayments = async () => {
  const stored = await appStorage.getJSON(STORAGE_KEYS.MOCK_PAYMENTS, {});
  return stored && typeof stored === 'object' ? stored : {};
};

export const saveMockPayment = async (paymentId, data) => {
  const current = await readMockPayments();
  current[paymentId] = { ...(current[paymentId] || {}), ...data };
  await appStorage.setJSON(STORAGE_KEYS.MOCK_PAYMENTS, current);
  return current[paymentId];
};
