import { getStoredLocalCart } from '../../cart/services/cart.api';

const STORAGE_KEY = 'taca_user_orders';

export const getStoredOrders = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to parse orders from localStorage', e);
    return [];
  }
};

export const saveStoredOrders = (orders) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch (e) {
    console.error('Failed to save orders to localStorage', e);
  }
};

// Default initial demo orders (dữ liệu mẫu dùng trong Mock Mode)
export const INITIAL_DEMO_ORDERS = [
  {
    id: 'TACA2408271',
    order_number: 'TC-20260827-0001',
    status: 'COMPLETED',
    total_amount: 29490000,
    shipping_fee: 0,
    discount_amount: 0,
    created_at: '2026-08-27T10:30:00Z',
    shop: { name: 'Taca Apple Flagship Store' },
    shipping_address: {
      name: 'Khách hàng Demo (Mock)',
      phone: '0900 000 001',
      detail_address: 'Địa chỉ mẫu (Mock Mode)'
    },
    order_items: [
      {
        product_id: '1',
        sku_id: 'IP16PM-256-NAT',
        product_name: 'iPhone 16 Pro Max 256GB',
        variant_name: 'Titan tự nhiên - SKU IP16PM-256-NAT',
        unit_price: 29490000,
        quantity: 1,
        product_image: 'https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=300&auto=format&fit=crop&q=80'
      }
    ]
  },
  {
    id: 'TACA2408272',
    order_number: 'TC-20260828-0002',
    status: 'SHIPPING',
    total_amount: 7490000,
    shipping_fee: 30000,
    discount_amount: 10000,
    created_at: '2026-08-28T14:15:00Z',
    shop: { name: 'Sony Official Store' },
    shipping_address: {
      name: 'Khách hàng Demo (Mock)',
      phone: '0900 000 001',
      detail_address: 'Địa chỉ mẫu (Mock Mode)'
    },
    order_items: [
      {
        product_id: '2',
        sku_id: 'SONY-XM5-BLK',
        product_name: 'Tai nghe chụp tai Sony WH-1000XM5',
        variant_name: 'Đen - SKU SONY-XM5-BLK',
        unit_price: 7490000,
        quantity: 1,
        product_image: 'https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=300&auto=format&fit=crop&q=80'
      }
    ]
  }
];

const MOCK_PREVIEW_SHIPPING_FEE = 30000;

const parseStrictMockNumber = (value, { allowZero = true } = {}) => {
  let num;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    num = Number(trimmed);
  } else {
    return null;
  }

  if (!Number.isFinite(num)) return null;
  return allowZero ? (num >= 0 ? num : null) : (num > 0 ? num : null);
};

const resolveStrictMockItemPrice = (item) => {
  if (!item || typeof item !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(item, 'price') && item.price !== undefined) {
    return parseStrictMockNumber(item.price, { allowZero: true });
  }
  if (
    Object.prototype.hasOwnProperty.call(item, 'unit_price_snapshot') &&
    item.unit_price_snapshot !== undefined
  ) {
    return parseStrictMockNumber(item.unit_price_snapshot, { allowZero: true });
  }
  return null;
};

const resolveStrictMockItemQuantity = (item) => {
  if (!item || typeof item !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(item, 'quantity') || item.quantity === undefined) {
    return null;
  }
  return parseStrictMockNumber(item.quantity, { allowZero: false });
};

const getMockItemCandidateIds = (item) => {
  if (!item || typeof item !== 'object') return [];
  return [
    item.item_id,
    item.itemId,
    item.id,
    item.sku_id,
    item.skuId,
    item.product_id,
    item.productId,
  ]
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    .map((v) => String(v).trim());
};

export const calculateMockPreviewSummary = (previewPayload = {}) => {
  const uniqueSelectedIds = Array.isArray(previewPayload?.selected_item_ids)
    ? Array.from(
        new Set(
          previewPayload.selected_item_ids
            .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
            .map((v) => String(v).trim())
        )
      )
    : [];

  if (uniqueSelectedIds.length === 0) {
    return {
      subtotal: 0,
      shipping_fee: 0,
      discount: 0,
      tax: 0,
      grand_total: 0,
      currency: 'VND',
    };
  }

  const storedItems = getStoredLocalCart();
  const safeCartItems = Array.isArray(storedItems) ? storedItems : [];

  if (safeCartItems.length === 0) {
    return null;
  }

  // Khớp nghiêm ngặt 1-1 cho mọi selected ID duy nhất; từ chối nếu thiếu bất kỳ item nào hoặc cart có duplicate ID
  const matchedItems = [];
  const seenItemObjects = new Set();

  for (const selectedId of uniqueSelectedIds) {
    const matches = safeCartItems.filter((item) =>
      getMockItemCandidateIds(item).includes(selectedId)
    );
    if (matches.length !== 1) {
      return null;
    }
    const matchedItem = matches[0];
    if (!seenItemObjects.has(matchedItem)) {
      seenItemObjects.add(matchedItem);
      matchedItems.push(matchedItem);
    }
  }

  let subtotal = 0;
  for (const item of matchedItems) {
    const price = resolveStrictMockItemPrice(item);
    const qty = resolveStrictMockItemQuantity(item);
    if (price === null || qty === null) {
      return null;
    }
    subtotal += price * qty;
  }

  // Quy tắc mock cố định: 30.000 ₫/đơn có hàng (khớp INITIAL_DEMO_ORDERS & ApplyVoucherModal default 30000)
  const shippingFee = subtotal > 0 ? MOCK_PREVIEW_SHIPPING_FEE : 0;
  const voucherIds = Array.isArray(previewPayload?.voucher_ids)
    ? previewPayload.voucher_ids.map((v) => String(v).trim().toUpperCase())
    : [];

  let shopDiscount = 0;
  let platformDiscount = 0;
  let freeshipDiscount = 0;

  for (const vKey of voucherIds) {
    if ((vKey === 'SHOP_DISCOUNT_APPLE300K' || vKey === 'APPLE300K') && subtotal >= 10000000) {
      shopDiscount = Math.max(shopDiscount, 300000);
    } else if ((vKey === 'SHOP_DISCOUNT_1' || vKey === 'APPLE500') && subtotal >= 20000000) {
      shopDiscount = Math.max(shopDiscount, 500000);
    } else if ((vKey === 'TACA_DISCOUNT_TACA200K' || vKey === 'TACA200K') && subtotal >= 5000000) {
      platformDiscount = Math.max(platformDiscount, 200000);
    } else if ((vKey === 'TACA_DISCOUNT_1' || vKey === 'TACA10') && subtotal >= 500000) {
      platformDiscount = Math.max(platformDiscount, Math.min(Math.floor(subtotal * 0.1), 100000));
    } else if ((vKey === 'TACA_FREESHIP_1' || vKey === 'FREESHIP50K') && subtotal >= 150000) {
      freeshipDiscount = Math.max(freeshipDiscount, Math.min(shippingFee, 50000));
    }
  }

  const cappedProductDiscount = Math.min(subtotal, shopDiscount + platformDiscount);
  const totalDiscount = cappedProductDiscount + freeshipDiscount;
  const grandTotal = Math.max(0, subtotal + shippingFee - totalDiscount);

  return {
    subtotal,
    shipping_fee: shippingFee,
    discount: totalDiscount,
    tax: 0,
    grand_total: grandTotal,
    currency: 'VND',
  };
};
