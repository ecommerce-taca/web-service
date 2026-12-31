import apiClient, { isMockMode, unwrapApiResponse } from '../../../../../../shared/utils/api-client';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const toFiniteNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const formatVndSimple = (value) =>
  `${Math.round(Math.max(0, toFiniteNumber(value, 0))).toLocaleString('vi-VN')} ₫`;

/**
 * Chuẩn hóa đối tượng voucher từ BE (voucher.md §3.1/§3.2) hoặc mock legacy về 1 shape thống nhất
 * giữ đủ cả field canonical BE lẫn alias UI cũ để không gãy các màn/test đang dùng.
 */
export const normalizeVoucher = (raw = {}) => {
  const id = String(raw.voucher_id || raw.id || raw.code || '').trim();
  const code = String(raw.code || id).trim();

  const rawScope = String(raw.scope || '').trim().toUpperCase();
  const rawType = String(raw.type || '').trim().toUpperCase();
  const rawDiscountType = String(raw.discount_type || '').trim().toUpperCase();
  const rawProvider = String(raw.provider || '').trim().toUpperCase();

  let scope = 'PLATFORM';
  if (rawScope === 'FREESHIP' || rawType === 'SHIPPING' || rawDiscountType === 'FREESHIP') {
    scope = 'FREESHIP';
  } else if (rawScope === 'SHOP' || rawProvider === 'SHOP' || Boolean(raw.shop_id)) {
    scope = 'SHOP';
  }

  let discountType = 'FIXED';
  if (
    rawDiscountType === 'PERCENT' ||
    rawDiscountType === 'PERCENTAGE' ||
    (raw.discount_percent !== undefined && raw.discount_percent !== null)
  ) {
    discountType = 'PERCENT';
  } else if (scope === 'FREESHIP' || rawDiscountType === 'FREESHIP') {
    discountType = 'FREESHIP';
  }

  const value = Math.max(
    0,
    toFiniteNumber(
      raw.value ?? raw.discount_value ?? raw.discount_percent ?? raw.discount_amount,
      0
    )
  );
  const rawMax = raw.max_discount ?? raw.max_discount_amount;
  const maxDiscount =
    rawMax !== undefined && rawMax !== null && toFiniteNumber(rawMax, 0) > 0
      ? toFiniteNumber(rawMax, 0)
      : null;
  const minOrder = Math.max(
    0,
    toFiniteNumber(raw.min_order ?? raw.min_order_value ?? raw.minOrderValue, 0)
  );
  const shopId = raw.shop_id ? String(raw.shop_id) : null;
  const expiresAt = raw.expires_at || raw.valid_until || null;

  let title = raw.title ? String(raw.title).trim() : '';
  if (!title) {
    if (scope === 'FREESHIP') {
      if (discountType === 'PERCENT' && value > 0) {
        title =
          maxDiscount !== null
            ? `Giảm ${value}% phí vận chuyển tối đa ${formatVndSimple(maxDiscount)}`
            : `Giảm ${value}% phí vận chuyển`;
      } else {
        const cap = maxDiscount ?? value;
        title = cap > 0 ? `Miễn phí vận chuyển tối đa ${formatVndSimple(cap)}` : 'Miễn phí vận chuyển';
      }
    } else if (discountType === 'PERCENT') {
      title =
        maxDiscount !== null
          ? `Giảm ${value}% tối đa ${formatVndSimple(maxDiscount)}`
          : `Giảm ${value}% đơn hàng`;
    } else {
      title = `Giảm ${formatVndSimple(value)}`;
    }
  }

  const scopeLabel =
    scope === 'FREESHIP'
      ? 'Mã vận chuyển'
      : scope === 'SHOP'
        ? raw.shop_name || 'Voucher Cửa hàng'
        : 'Voucher Toàn sàn';

  const subtitle =
    raw.subtitle ||
    raw.description ||
    (minOrder > 0 ? `Đơn tối thiểu ${formatVndSimple(minOrder)} · ${scopeLabel}` : scopeLabel);

  const serverDiscountAmount =
    raw.discount_amount !== undefined && raw.discount_amount !== null
      ? Math.max(0, toFiniteNumber(raw.discount_amount, 0))
      : null;

  return {
    ...raw,
    id,
    voucher_id: id,
    code,
    scope,
    provider: scope === 'SHOP' ? 'SHOP' : 'TACA',
    type: scope === 'FREESHIP' ? 'SHIPPING' : 'DISCOUNT',
    discount_type: discountType,
    value,
    max_discount: maxDiscount,
    min_order: minOrder,
    min_order_value: minOrder,
    shop_id: shopId,
    slotKey: scope === 'SHOP' ? `SHOP:${shopId || 'DEFAULT'}` : scope,
    title,
    subtitle,
    description: subtitle,
    expires_at: expiresAt,
    valid_until: expiresAt,
    discount_amount: serverDiscountAmount ?? (discountType === 'PERCENT' ? (maxDiscount ?? 0) : value),
    server_discount_amount: serverDiscountAmount,
    eligible: typeof raw.eligible === 'boolean' ? raw.eligible : null,
    ineligible_reason: raw.ineligible_reason
      ? String(raw.ineligible_reason).trim().toUpperCase()
      : null,
  };
};

const MOCK_VOUCHERS = [
  {
    id: 'TACA_FREESHIP_1',
    code: 'FREESHIP50K',
    title: 'Miễn phí vận chuyển',
    description: 'Giảm tối đa 50k cho đơn từ 150k',
    discount_amount: 50000,
    min_order_value: 150000,
    valid_until: '2026-12-31T23:59:59Z',
    type: 'SHIPPING',
    provider: 'TACA',
    status: 'ACTIVE'
  },
  {
    id: 'TACA_DISCOUNT_1',
    code: 'TACA10',
    title: 'Giảm 10%',
    description: 'Giảm 10% tối đa 100k cho đơn từ 500k',
    discount_percent: 10,
    max_discount_amount: 100000,
    min_order_value: 500000,
    valid_until: '2026-12-31T23:59:59Z',
    type: 'DISCOUNT',
    provider: 'TACA',
    status: 'ACTIVE'
  },
  {
    id: 'SHOP_DISCOUNT_APPLE300K',
    code: 'APPLE300K',
    title: 'Giảm 300.000 ₫',
    description: 'Đơn tối thiểu 10.000.000 ₫ (Cửa hàng)',
    discount_amount: 300000,
    min_order_value: 10000000,
    valid_until: '2026-12-31T23:59:59Z',
    type: 'DISCOUNT',
    provider: 'SHOP',
    shop_name: 'Apple Flagship Store',
    status: 'ACTIVE'
  },
  {
    id: 'TACA_DISCOUNT_TACA200K',
    code: 'TACA200K',
    title: 'Giảm 200.000 ₫ toàn sàn',
    description: 'Đơn tối thiểu 5.000.000 ₫',
    discount_amount: 200000,
    min_order_value: 5000000,
    valid_until: '2026-12-31T23:59:59Z',
    type: 'DISCOUNT',
    provider: 'TACA',
    status: 'ACTIVE'
  },
  {
    id: 'SHOP_DISCOUNT_1',
    code: 'APPLE500',
    title: 'Giảm 500k',
    description: 'Giảm 500k cho đơn từ 20 triệu (Apple Flagship Store)',
    discount_amount: 500000,
    min_order_value: 20000000,
    valid_until: '2026-10-31T23:59:59Z',
    type: 'DISCOUNT',
    provider: 'SHOP',
    shop_name: 'Apple Flagship Store',
    status: 'ACTIVE'
  },
  {
    id: 'TACA_EXPIRED_1',
    code: 'OLDCODE',
    title: 'Giảm 20k',
    description: 'Giảm 20k cho đơn từ 100k',
    discount_amount: 20000,
    min_order_value: 100000,
    valid_until: '2023-12-31T23:59:59Z',
    type: 'DISCOUNT',
    provider: 'TACA',
    status: 'EXPIRED'
  }
];

const MOCK_REDEMPTIONS = [
  {
    code: 'APPLE300K',
    scope: 'SHOP',
    shop_id: 'shop-01912f31',
    shop_name: 'Apple Flagship Store',
    order_id: 'TC-20260827-0001',
    discount_amount: 300000,
    redeemed_at: '2026-08-27T10:30:00Z'
  },
  {
    code: 'FREESHIP50K',
    scope: 'FREESHIP',
    shop_id: null,
    shop_name: 'Taca Sàn',
    order_id: 'TC-20260827-0001',
    discount_amount: 50000,
    redeemed_at: '2026-08-27T10:30:00Z'
  },
  {
    code: 'TACA10',
    scope: 'PLATFORM',
    shop_id: null,
    shop_name: 'Taca Sàn',
    order_id: 'TC-20260820-0012',
    discount_amount: 100000,
    redeemed_at: '2026-08-20T14:15:00Z'
  }
];

const isDependencyUnavailable503 = (err) => {
  const status = err?.response?.status ?? err?.status;
  const code = err?.response?.data?.error?.code || err?.response?.data?.code || err?.normalizedError?.code;
  return status === 503 || code === 'CHECKOUT_DEPENDENCY_UNAVAILABLE';
};

const extractVoucherList = (response) => {
  const rawPayload = unwrapApiResponse(response);
  const rawList = Array.isArray(rawPayload)
    ? rawPayload
    : Array.isArray(rawPayload?.items)
      ? rawPayload.items
      : [];
  return {
    items: rawList.map(normalizeVoucher),
    metaObj: response?.meta || rawPayload?.meta || {},
  };
};

export const voucherApi = {
  /**
   * Lấy danh sách voucher khả dụng: GET /vouchers
   * Spec: checkout-service BuyerVoucherController
   * @param {Object} params - { scope, shop_id, cart_id, item_ids, status, page, size }
   */
  getVouchers: async (params = {}, options = {}) => {
    if (!isMockMode()) {
      const apiParams = { ...params };
      if (apiParams.status === 'ACTIVE') {
        apiParams.status = 'AVAILABLE';
      }
      if (!apiParams.scope && apiParams.provider) {
        apiParams.scope = apiParams.provider === 'SHOP' ? 'SHOP' : 'PLATFORM';
      }
      delete apiParams.provider;
      // BE BuyerVoucherService trả 503 nếu gửi product_id ở Live mode
      delete apiParams.product_id;

      const cleanCartId = apiParams.cart_id ? String(apiParams.cart_id).trim() : '';
      if (cleanCartId) {
        apiParams.cart_id = cleanCartId;
      } else {
        delete apiParams.cart_id;
      }

      if (Array.isArray(apiParams.item_ids)) {
        apiParams.item_ids = apiParams.item_ids.map(String).filter(Boolean).join(',');
      }
      // BE yêu cầu có cart_id mới được gửi item_ids (400 CHECKOUT_INVALID_INPUT nếu thiếu cart_id)
      if (!cleanCartId || !apiParams.item_ids) {
        delete apiParams.item_ids;
      }

      try {
        const response = await apiClient.get('/vouchers', {
          params: apiParams,
          signal: options?.signal,
        });
        const { items, metaObj } = extractVoucherList(response);
        return {
          data: {
            data: items,
            total: metaObj.total || items.length,
            page: metaObj.page || apiParams.page || 1,
            size: metaObj.size || apiParams.size || 20,
          },
          meta: metaObj,
        };
      } catch (err) {
        // Fallback khi GET /vouchers (không có scope) gặp 503 do BE BuyerVoucherService có voucher FREESHIP chưa có shipment quote
        if (!apiParams.scope && isDependencyUnavailable503(err)) {
          const [platformRes, shopRes] = await Promise.allSettled([
            apiClient.get('/vouchers', {
              params: { ...apiParams, scope: 'PLATFORM' },
              signal: options?.signal,
            }),
            apiClient.get('/vouchers', {
              params: { ...apiParams, scope: 'SHOP' },
              signal: options?.signal,
            }),
          ]);
          const mergedMap = new Map();
          let anyFulfilled = false;
          [platformRes, shopRes].forEach((result) => {
            if (result.status === 'fulfilled') {
              anyFulfilled = true;
              const { items } = extractVoucherList(result.value);
              items.forEach((v) => {
                const key = String(v?.voucher_id || v?.id || v?.code || '');
                if (key && !mergedMap.has(key)) {
                  mergedMap.set(key, v);
                }
              });
            }
          });
          if (anyFulfilled) {
            const mergedItems = Array.from(mergedMap.values());
            return {
              data: {
                data: mergedItems,
                total: mergedItems.length,
                page: apiParams.page || 1,
                size: apiParams.size || 20,
              },
              meta: { total: mergedItems.length, degraded_freeship_fallback: true },
            };
          }
        }
        throw err;
      }
    }

    await delay(300);
    let data = MOCK_VOUCHERS.map(normalizeVoucher);
    
    if (params.provider) {
      data = data.filter(v => v.provider === params.provider);
    }
    if (params.scope) {
      data = data.filter(v => v.scope === String(params.scope).toUpperCase());
    }
    if (params.status && params.status !== 'AVAILABLE' && params.status !== 'ACTIVE') {
      data = data.filter(v => v.status === params.status);
    } else if (params.status === 'ACTIVE' || params.status === 'AVAILABLE') {
      data = data.filter(v => v.status === 'ACTIVE');
    }

    return {
      data: {
        data,
        total: data.length,
        page: params.page || 1,
        size: params.size || 10
      }
    };
  },

  /**
   * Kiểm tra tính hợp lệ của voucher: GET /vouchers/validate?code=&cart_id=&shop_id=&item_ids=
   * Spec: checkout-docs/docs/api/voucher.md §3.1
   * @param {string} code - Mã voucher cần kiểm tra
   * @param {string|Object} cartIdOrOptions - cartId hoặc { cartId, itemIds, shopId, signal }
   */
  validateVoucher: async (code, cartIdOrOptions = '', extraOptions = {}) => {
    const normalizedCode = String(code || '').trim().toUpperCase();
    const opts =
      typeof cartIdOrOptions === 'object' && cartIdOrOptions !== null
        ? cartIdOrOptions
        : { cartId: cartIdOrOptions, ...(extraOptions || {}) };
    const cleanCartId = opts.cartId ? String(opts.cartId).trim() : '';
    const cleanShopId = opts.shopId ? String(opts.shopId).trim() : '';
    const cleanItemIds = Array.isArray(opts.itemIds)
      ? opts.itemIds.map(String).filter(Boolean).join(',')
      : typeof opts.itemIds === 'string'
        ? opts.itemIds.trim()
        : '';

    if (!isMockMode()) {
      if (!cleanCartId) {
        return {
          data: {
            valid: false,
            code: normalizedCode,
            reason: 'CART_REQUIRED',
            message: 'Vui lòng đồng bộ giỏ hàng trước khi kiểm tra mã giảm giá.',
          },
        };
      }
      const queryParams = { code: normalizedCode, cart_id: cleanCartId };
      if (cleanShopId) queryParams.shop_id = cleanShopId;
      if (cleanItemIds) queryParams.item_ids = cleanItemIds;

      const response = await apiClient.get('/vouchers/validate', {
        params: queryParams,
        signal: opts.signal,
      });
      const payload = unwrapApiResponse(response) || {};
      if (payload.valid) {
        return {
          data: {
            ...payload,
            voucher: normalizeVoucher(payload),
          },
        };
      }
      return { data: payload };
    }

    // Mock validation logic
    await delay(300);
    const found = MOCK_VOUCHERS.find(v => v.code.toUpperCase() === normalizedCode);
    if (!found) {
      return {
        data: {
          valid: false,
          code: normalizedCode,
          reason: 'NOT_FOUND',
          message: 'Mã voucher không tồn tại trong hệ thống'
        }
      };
    }

    if (found.status === 'EXPIRED') {
      return {
        data: {
          valid: false,
          code: normalizedCode,
          reason: 'EXPIRED',
          message: 'Mã voucher đã hết hạn sử dụng'
        }
      };
    }

    const normalized = normalizeVoucher(found);
    return {
      data: {
        valid: true,
        voucher_id: normalized.voucher_id,
        code: normalized.code,
        scope: normalized.scope,
        shop_id: normalized.shop_id,
        discount_type: normalized.discount_type,
        value: normalized.value,
        max_discount: normalized.max_discount,
        discount_amount: normalized.discount_amount || 50000,
        min_order: normalized.min_order,
        expires_at: normalized.expires_at,
        warnings: [],
        voucher: normalized,
      }
    };
  },

  /**
   * Lấy lịch sử voucher đã dùng của Buyer: GET /vouchers/redemptions
   * Spec: order-commerce-docs §3.2b
   * @param {Object} params - { page, size, from, to }
   */
  getVoucherRedemptions: async (params = {}, options = {}) => {
    if (!isMockMode()) {
      const response = await apiClient.get('/vouchers/redemptions', {
        params,
        signal: options?.signal,
      });
      const rawPayload = unwrapApiResponse(response);
      const items = Array.isArray(rawPayload)
        ? rawPayload
        : Array.isArray(rawPayload?.items)
          ? rawPayload.items
          : [];
      const metaObj = response?.meta || rawPayload?.meta || {};
      return {
        data: {
          data: items,
          total: metaObj.total || items.length,
          page: metaObj.page || params.page || 1,
          size: metaObj.size || params.size || 20
        },
        meta: metaObj.total_saved !== undefined ? metaObj : { ...metaObj, total_saved: 0, currency: 'VND' }
      };
    }

    await delay(300);
    const totalSaved = MOCK_REDEMPTIONS.reduce((sum, r) => sum + (r.discount_amount || 0), 0);

    return {
      data: {
        data: MOCK_REDEMPTIONS,
        total: MOCK_REDEMPTIONS.length,
        page: params.page || 1,
        size: params.size || 10
      },
      meta: {
        page: 1,
        size: 10,
        total: MOCK_REDEMPTIONS.length,
        total_pages: 1,
        total_saved: totalSaved,
        currency: 'VND'
      }
    };
  }
};

export default voucherApi;
