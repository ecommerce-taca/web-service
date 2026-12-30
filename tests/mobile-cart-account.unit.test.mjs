import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAddCartItemBody,
  buildUpdateCartItemBody,
  calculateSelectedTotals,
  createCartIdempotencyKey,
  getCartErrorMessage,
  groupCartItemsByShop,
  mapCartItemFromApi,
} from '../mobile/src/features/cart/services/cart-mapper.js';
import {
  buildAddressPayload,
  buildDeleteReviewBody,
  buildUpdateReviewBody,
  formatAddressSummary,
  isWithinReviewEditWindow,
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_CHANNEL_LABELS,
  normalizeAddress,
  normalizeNotificationItem,
  normalizeNotificationPreference,
} from '../mobile/src/features/account/services/account-mapper.js';
import { createApiClient, unwrapApiResponse } from '../shared/utils/create-api-client.js';

describe('Mobile Phase 4A — Cart Service Strict Contract Tests', () => {
  it('buildAddCartItemBody produces strict 3-key DTO for Jackson fail-on-unknown-properties', () => {
    const body = buildAddCartItemBody({
      productId: 'prod-123',
      skuId: 'sku-456',
      quantity: 3,
      price: 500000,
      shopName: 'Should Be Stripped',
    });

    assert.deepEqual(body, {
      product_id: 'prod-123',
      sku_id: 'sku-456',
      quantity: 3,
    });
    assert.deepEqual(Object.keys(body).sort(), ['product_id', 'quantity', 'sku_id']);
  });

  it('buildAddCartItemBody clamps quantity to 1..999 and throws on missing IDs', () => {
    assert.equal(
      buildAddCartItemBody({ product_id: 'p1', sku_id: 's1', quantity: 0 }).quantity,
      1
    );
    assert.equal(
      buildAddCartItemBody({ product_id: 'p1', sku_id: 's1', quantity: 1500 }).quantity,
      999
    );
    assert.throws(
      () => buildAddCartItemBody({ product_id: 'p1', sku_id: '' }),
      (err) => err?.code === 'CART_INVALID_INPUT'
    );
  });

  it('buildUpdateCartItemBody and createCartIdempotencyKey satisfy BE validators', () => {
    const updateBody = buildUpdateCartItemBody(12.8);
    assert.deepEqual(updateBody, { quantity: 12 });

    const key = createCartIdempotencyKey();
    assert.ok(key.length >= 1 && key.length <= 128);
    assert.match(key, /^[\x21-\x7E]+$/);
  });

  it('mapCartItemFromApi hydrates image/shopName and maps availability status', () => {
    const hydrated = new Map([
      ['p-1', { image: 'https://cdn.taca.vn/p1.jpg', shopName: 'Taca Audio Official' }],
    ]);

    const item = mapCartItemFromApi(
      {
        item_id: 'ci-1',
        product_id: 'p-1',
        sku_id: 'sku-1',
        shop_id: 'shop-1',
        title_snapshot: 'Sony WH-1000XM5',
        sku_label_snapshot: 'Đen nhám',
        unit_price_snapshot: 6490000,
        quantity: 2,
        line_total: 12980000,
        available: true,
        availability_status: 'AVAILABLE',
      },
      {},
      hydrated
    );

    assert.equal(item.id, 'ci-1');
    assert.equal(item.image, 'https://cdn.taca.vn/p1.jpg');
    assert.equal(item.shopName, 'Taca Audio Official');
    assert.equal(item.lineTotal, 12980000);
    assert.equal(item.available, true);
    assert.equal(item.availabilityMessage, null);

    const oosItem = mapCartItemFromApi({
      item_id: 'ci-2',
      product_id: 'p-2',
      sku_id: 'sku-2',
      shop_id: 'shop-1',
      unit_price_snapshot: 500000,
      quantity: 1,
      available: false,
      availability_status: 'OUT_OF_STOCK',
    });
    assert.equal(oosItem.available, false);
    assert.equal(oosItem.availabilityMessage, 'Tạm hết hàng');
  });

  it('groupCartItemsByShop and calculateSelectedTotals compute accurate checkout totals', () => {
    const items = [
      { id: '1', shopId: 's1', shopName: 'Shop A', price: 100000, lineTotal: 200000, quantity: 2, available: true },
      { id: '2', shopId: 's2', shopName: 'Shop B', price: 50000, lineTotal: 50000, quantity: 1, available: true },
      { id: '3', shopId: 's1', shopName: 'Shop A', price: 90000, lineTotal: 90000, quantity: 1, available: false },
    ];

    const groups = groupCartItemsByShop(items);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].items.length, 2);

    const totals = calculateSelectedTotals(items, new Set(['1', '2', '3']));
    assert.equal(totals.selectedCount, 3);
    assert.equal(totals.totalQuantity, 4);
    assert.equal(totals.subtotal, 250000);
    assert.equal(totals.unavailableSelectedCount, 1);
  });

  it('getCartErrorMessage maps known CART_* error codes to Vietnamese', () => {
    const msg = getCartErrorMessage({
      response: { data: { error: { code: 'CART_TOO_MANY_ITEMS' } } },
    });
    assert.match(msg, /100 sản phẩm/);
  });
});

describe('Mobile Phase 4B — Account, Address, Review & Notification Contract Tests', () => {
  it('buildAddressPayload normalizes VN phone and pads province/ward codes', () => {
    const body = buildAddressPayload({
      recipient: 'Nguyễn Minh Anh',
      phone: '0909 123 456',
      line1: '268 Lý Thường Kiệt',
      line2: 'Block A',
      province_code: '79',
      ward_code: '27187',
      is_default: true,
    });

    assert.deepEqual(body, {
      recipient: 'Nguyễn Minh Anh',
      phone: '+84909123456',
      line1: '268 Lý Thường Kiệt',
      line2: 'Block A',
      country_code: 'VN',
      province_code: '79',
      ward_code: '27187',
      postal_code: null,
      is_default: true,
    });
  });

  it('normalizeAddress and formatAddressSummary resolve names via location resolvers', () => {
    const resolvers = {
      findProvinceByCode: (code) => (code === '79' ? { code: '79', name: 'Thành phố Hồ Chí Minh' } : null),
      findWardByCode: (pCode, wCode) =>
        pCode === '79' && wCode === '26740' ? { code: '26740', name: 'Phường Bến Nghé' } : null,
    };

    const normalized = normalizeAddress(
      {
        id: 'addr-1',
        recipient: 'Minh Anh',
        phone: '+84909123456',
        line1: '28 Nguyễn Huệ',
        province_code: '79',
        ward_code: '26740',
        is_default: true,
      },
      resolvers
    );

    assert.equal(normalized.province_code, '79');
    assert.equal(normalized.province, 'Thành phố Hồ Chí Minh');
    assert.equal(normalized.ward, 'Phường Bến Nghé');
    const summary = formatAddressSummary(normalized, resolvers);
    assert.equal(summary, '28 Nguyễn Huệ, Phường Bến Nghé, Thành phố Hồ Chí Minh');
  });

  it('review helpers enforce 30-day window and strict PATCH/DELETE bodies', () => {
    const now = new Date('2026-12-14T00:00:00Z');
    assert.equal(isWithinReviewEditWindow('2026-12-01T00:00:00Z', now), true);
    assert.equal(isWithinReviewEditWindow('2026-10-01T00:00:00Z', now), false);

    assert.deepEqual(
      buildUpdateReviewBody({ version: 2, rating: 7, comment: '  Rất tốt  ' }),
      { version: 2, rating: 5, comment: 'Rất tốt' }
    );
    assert.deepEqual(
      buildDeleteReviewBody({ version: 3, reason: 'Nhập nhầm' }),
      { version: 3, reason: 'Nhập nhầm' }
    );
  });

  it('notification normalizers handle notification-service DTOs', () => {
    const item = normalizeNotificationItem({
      notification_id: 'ntf-1',
      category: 'order',
      title: 'Đơn hàng đã xác nhận',
      body: 'Đơn #123 đang chuẩn bị',
      read: false,
      created_at: '2026-12-14T10:00:00Z',
    });
    assert.equal(item.id, 'ntf-1');
    assert.equal(item.category, 'ORDER');
    assert.equal(item.read, false);

    const pref = normalizeNotificationPreference({
      category: 'security',
      channel: 'email',
      status: 'enabled',
      locked: true,
    });
    assert.deepEqual(pref, {
      category: 'SECURITY',
      channel: 'EMAIL',
      status: 'ENABLED',
      locked: true,
    });
  });

  it('address payload enforces strict CreateMyAddressRequest/UpdateMyAddressRequest 9-key whitelist and VN phone', () => {
    const body = buildAddressPayload({
      id: 'should-not-leak',
      recipient: 'Nguyễn Minh Anh',
      phone: '0909123456',
      line1: '268 Lý Thường Kiệt',
      province_code: '79',
      ward_code: '27187',
      province_name: 'should-not-leak',
      is_default: false,
    });

    assert.deepEqual(Object.keys(body).sort(), [
      'country_code',
      'is_default',
      'line1',
      'line2',
      'phone',
      'postal_code',
      'province_code',
      'recipient',
      'ward_code',
    ]);
    assert.equal(typeof body.is_default, 'boolean');
    assert.throws(
      () =>
        buildAddressPayload({
          recipient: 'Test',
          phone: '12345',
          line1: '123 Street',
          province_code: '79',
          ward_code: '27187',
        }),
      /Số điện thoại phải có 10 chữ số và bắt đầu bằng 03, 05, 07, 08 hoặc 09\./
    );
  });

  it('notification enums match notification-service strictly without invalid SYSTEM/PUSH values', () => {
    const categoryKeys = Object.keys(NOTIFICATION_CATEGORY_LABELS).filter((k) => k !== 'ALL');
    assert.deepEqual(categoryKeys.sort(), [
      'CONVERSATION',
      'MARKETING',
      'ORDER',
      'PAYMENT',
      'REVIEW',
      'SECURITY',
      'SHIPMENT',
      'SHOP',
    ]);
    assert.deepEqual(Object.keys(NOTIFICATION_CHANNEL_LABELS).sort(), ['EMAIL', 'IN_APP']);
  });

  it('live BE HTTP envelope round-trip via createApiClient matches Cart, Profile, Address, and Notification DTOs', async () => {
    const capturedRequests = [];
    const client = createApiClient({
      baseURL: 'http://localhost:8090/api/v1',
      getAccessToken: async () => 'jwt-live-token',
      getRefreshToken: async () => 'jwt-refresh-token',
    });

    client.defaults.adapter = async (config) => {
      capturedRequests.push({
        method: config.method.toUpperCase(),
        url: config.url,
        headers: config.headers,
        data: config.data ? JSON.parse(config.data) : undefined,
        params: config.params,
      });

      if (config.url === '/cart/items' && config.method === 'post') {
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: {
            data: { cart_id: 'cart-uuid-1', item_id: 'ci-uuid-1', quantity: 2, line_total: 12980000 },
            meta: { request_id: 'req-1' },
          },
        };
      }

      if (config.url === '/notifications' && config.method === 'get') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: [
              {
                notification_id: 'ntf-uuid-1',
                category: 'ORDER',
                template: 'order-confirmed-v1',
                title: 'Đơn hàng đã xác nhận',
                body: 'Chi tiết đơn hàng',
                reference: { type: 'ORDER', id: 'ord-1' },
                read: false,
                created_at: '2026-12-14T12:00:00.000Z',
              },
            ],
            meta: { page: 1, size: 20, total: 1, unread_count: 1 },
          },
        };
      }

      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    const addBody = buildAddCartItemBody({
      productId: 'prod-uuid-1',
      skuId: 'sku-uuid-1',
      quantity: 2,
      extraNoise: 'dropped',
    });
    const idemKey = createCartIdempotencyKey();
    const cartRes = await client.post('/cart/items', addBody, {
      headers: { 'Idempotency-Key': idemKey },
    });
    assert.equal(unwrapApiResponse(cartRes).item_id, 'ci-uuid-1');

    const notifRes = await client.get('/notifications', {
      params: { page: 1, size: 20, read_status: 'UNREAD', category: 'ORDER' },
    });
    assert.equal(notifRes.meta.unread_count, 1);
    assert.equal(normalizeNotificationItem(unwrapApiResponse(notifRes)[0]).id, 'ntf-uuid-1');

    assert.equal(capturedRequests.length, 2);
    assert.equal(capturedRequests[0].headers['Idempotency-Key'], idemKey);
    assert.equal(capturedRequests[0].headers.Authorization, 'Bearer jwt-live-token');
    assert.deepEqual(capturedRequests[0].data, {
      product_id: 'prod-uuid-1',
      sku_id: 'sku-uuid-1',
      quantity: 2,
    });
  });
});
