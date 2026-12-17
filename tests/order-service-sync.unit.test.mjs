import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();
globalThis.__VITE_ENV__ = { VITE_API_URL: '/api/v1', VITE_USE_MOCK: 'false' };

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { extractProductCoverUrl } = await import('../shared/utils/adapters/product.adapter.js');
const {
  SELLER_ORDER_TABS,
  mapSellerTabToBeStatus,
  getSellerOrderStatusMeta,
  normalizeSellerOrder,
  formatExportDateToUtcIso,
  formatSellerCancelReason,
  parseInvoiceTaxBreakdown,
} = await import('../apps/seller/src/features/orders/utils/sellerOrderAdapter.js');
const {
  getSellerOrders,
  getSellerOrderById,
  getSellerOrderInvoice,
  fulfillSellerOrder,
  bulkAcceptSellerOrders,
  exportSellerOrders,
  cancelSellerOrder,
} = await import('../apps/seller/src/features/orders/services/seller-order.api.js');
const {
  ORDER_STATUS_VALUES,
  getOrderStatusInfo,
  isCancellableOrderStatus,
  getOrderTimelineSteps,
} = await import('../apps/buyer/src/features/account/utils/orderStatus.js');
const { normalizeOrder } = await import('../apps/buyer/src/features/account/utils/orderAdapter.js');
const { orderApi } = await import('../apps/buyer/src/features/account/services/order.api.js');
const {
  ORDER_STATUS_TABS: MOBILE_TABS,
  getOrderStatusMeta: getMobileOrderStatusMeta,
  isCancellableOrderStatus: isMobileCancellable,
  normalizeOrderStatusTimeline,
  normalizeInvoice,
} = await import('../mobile/src/features/orders/services/order-mapper.js');

describe('order-service@main FE Synchronization Contracts (Seller + Buyer + Mobile)', () => {
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  const originalPatch = apiClient.patch;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    apiClient.patch = originalPatch;
  });

  it('registers all order-service error codes in error-registry and extracts real product cover without fake placeholder', () => {
    for (const code of [
      'ORDER_INVALID_INPUT',
      'ORDER_UNAUTHENTICATED',
      'ORDER_NOT_FOUND',
      'ORDER_VERSION_CONFLICT',
      'ORDER_IDEMPOTENCY_CONFLICT',
      'ORDER_CANCEL_NOT_ALLOWED',
      'ORDER_STATE_INVALID',
      'ORDER_INVOICE_NOT_READY',
      'ORDER_EXPORT_TOO_LARGE',
      'ORDER_DEPENDENCY_UNAVAILABLE',
      'ORDER_INTERNAL_ERROR',
    ]) {
      const entry = lookupBusinessError(code);
      assert.ok(entry?.message, `Missing registry entry for ${code}`);
    }

    assert.equal(
      extractProductCoverUrl({
        data: {
          media: [
            { url: 'https://cdn.example/1.jpg', is_cover: false },
            { url: 'https://cdn.example/cover.jpg', is_cover: true },
          ],
        },
      }),
      'https://cdn.example/cover.jpg'
    );
    assert.equal(extractProductCoverUrl({ data: { media: [] } }), '');
  });

  it('Seller status tabs & state machine enforce strict BE rules (PENDING_INVENTORY, CONFIRMED->ACCEPT, PROCESSING->SHIP, 202 PENDING_RECONCILIATION)', () => {
    assert.ok(SELLER_ORDER_TABS.some((t) => t.id === 'PENDING_INVENTORY'));
    assert.equal(mapSellerTabToBeStatus('all'), undefined);
    assert.equal(mapSellerTabToBeStatus('ALL'), undefined);
    assert.equal(mapSellerTabToBeStatus('pending'), 'CONFIRMED');
    assert.equal(mapSellerTabToBeStatus('preparing'), 'PROCESSING');
    assert.equal(mapSellerTabToBeStatus('PENDING_INVENTORY'), 'PENDING_INVENTORY');

    const pendingInv = getSellerOrderStatusMeta('PENDING_INVENTORY');
    assert.equal(pendingInv.canAccept, false);
    assert.equal(pendingInv.canShip, false);
    assert.equal(pendingInv.canCancel, false);

    const confirmed = getSellerOrderStatusMeta('CONFIRMED');
    assert.equal(confirmed.canAccept, true);
    assert.equal(confirmed.canShip, false);
    assert.equal(confirmed.canCancel, true);

    const processing = getSellerOrderStatusMeta('PROCESSING');
    assert.equal(processing.canAccept, false);
    assert.equal(processing.canShip, true);
    assert.equal(processing.canCancel, true);

    const reconciling = getSellerOrderStatusMeta('PROCESSING', {
      reconciliationPending: true,
    });
    assert.equal(reconciling.isReconciling, true);
    assert.equal(reconciling.canShip, false);
    assert.equal(reconciling.canCancel, false);
  });

  it('Seller API sends strict BE params on /seller/orders, parses summary/detail DTO, handles 202 SHIP & partial bulk-accept', async () => {
    let listConfig = null;
    apiClient.get = async (url, config) => {
      if (url === '/seller/orders') {
        listConfig = config;
        return {
          data: [
            {
              order_id: 'ord-100',
              order_number: 'TC-20261217-0100',
              status: 'CONFIRMED',
              buyer_name_masked: 'Nguyễn V. A.',
              payment: { method: 'VNPAY', status: 'SUCCESS' },
              grand_total: 450000,
              currency: 'VND',
              placed_at: '2026-12-17T10:00:00Z',
            },
          ],
          meta: { page: 1, size: 20, total: 1, total_pages: 1 },
        };
      }
      if (url === '/seller/orders/ord-100') {
        return {
          data: {
            order_id: 'ord-100',
            order_number: 'TC-20261217-0100',
            status: 'PROCESSING',
            version: 3,
            address_snapshot: {
              recipient_name_masked: 'Nguyễn V. A.',
              phone_masked: '09****789',
              line1: '123 Lê Lợi',
              province: 'TP.HCM',
            },
            items: [
              {
                order_item_id: 'oi-1',
                product_id: 'prod-1',
                sku_id: 'sku-1',
                title_snapshot: 'Tai nghe Bluetooth',
                variant_label_snapshot: 'Đen',
                unit_price_snapshot: 450000,
                quantity: 1,
                line_total: 450000,
              },
            ],
            applied_vouchers: [{ scope: 'SHOP', code: 'SHOP50K', discount_amount: 50000 }],
            amounts: {
              subtotal: 500000,
              shop_discount: 50000,
              platform_discount: 0,
              shipping_fee: 30000,
              freeship_discount: 30000,
              discount: 50000,
              tax: 40909,
              grand_total: 450000,
            },
          },
        };
      }
      if (url === '/seller/orders/ord-100/invoice') {
        return {
          data: {
            invoice_id: 'inv-100',
            order_id: 'ord-100',
            status: 'ISSUED',
            invoice_number: 'INV-000100',
            total_amount: 450000,
            tax_breakdown: '{"vat_rate":8,"tax":36000}',
          },
        };
      }
      if (url === '/seller/orders/export') {
        return { data: { export_url: 'https://minio.local/orders.csv', format: 'csv', row_count: 1 } };
      }
      throw new Error(`Unexpected GET ${url}`);
    };

    const listRes = await getSellerOrders({
      status: 'pending',
      search: 'should-not-be-sent',
      from: '2026-12-01',
      sort: 'newest',
      page: 1,
      size: 20,
    });
    assert.deepEqual(listConfig.params, { page: 1, size: 20, status: 'CONFIRMED' });
    assert.equal(listRes.items[0].buyerNameMasked, 'Nguyễn V. A.');
    assert.equal(listRes.items[0].canAccept, true);
    assert.equal(listRes.items[0].isSummaryOnly, true);

    const detail = await getSellerOrderById('ord-100');
    assert.equal(detail.version, 3);
    assert.equal(detail.items[0].product_id, 'prod-1');
    assert.equal(detail.appliedVouchers[0].code, 'SHOP50K');
    assert.equal(detail.canShip, true);

    const invoice = await getSellerOrderInvoice('ord-100');
    assert.equal(invoice.taxBreakdownParsed.vat_rate, 8);
    assert.deepEqual(parseInvoiceTaxBreakdown('bad-json'), null);

    // Export date conversion to ISO-8601 UTC
    let capturedExportParams = null;
    const origGet = apiClient.get;
    apiClient.get = async (url, config) => {
      capturedExportParams = config.params;
      return origGet(url, config);
    };
    await exportSellerOrders({
      status: 'preparing',
      from: '2026-12-01',
      to: '2026-12-17',
      format: 'csv',
    });
    assert.equal(capturedExportParams.status, 'PROCESSING');
    assert.equal(capturedExportParams.format, 'csv');
    assert.ok(capturedExportParams.from.endsWith('Z'));
    assert.ok(capturedExportParams.to.endsWith('Z'));
    assert.doesNotThrow(() => new Date(capturedExportParams.from).toISOString());
    assert.ok(formatExportDateToUtcIso('2026-12-10', false).endsWith('Z'));

    // 202 PENDING_RECONCILIATION handling + Idempotency-Key preservation
    let fulfillPayload = null;
    let fulfillKey = null;
    apiClient.patch = async (_url, body, config) => {
      fulfillPayload = body;
      fulfillKey = config.headers['Idempotency-Key'];
      return {
        data: { order_id: 'ord-100', status: 'PENDING_RECONCILIATION', version: 3 },
      };
    };
    const shipRes = await fulfillSellerOrder('ord-100', {
      action: 'SHIP',
      carrier: 'GHN',
      version: 3,
      idempotencyKey: 'fixed-ship-key',
    });
    assert.deepEqual(fulfillPayload, { action: 'SHIP', carrier: 'GHN', version: 3 });
    assert.equal(fulfillKey, 'fixed-ship-key');
    assert.equal(shipRes.isPendingReconciliation, true);

    // Bulk accept partial result + Cancel reason cap
    apiClient.post = async () => ({
      data: {
        succeeded: [{ order_id: 'ord-1', status: 'PROCESSING', version: 2 }],
        failed: [{ order_id: 'ord-2', error_code: 'ORDER_STATE_INVALID', message: 'Không thể ACCEPT đơn' }],
      },
      meta: { requested: 2, succeeded_count: 1, failed_count: 1 },
    });
    const bulkRes = await bulkAcceptSellerOrders(['ord-1', 'ord-2']);
    assert.equal(bulkRes.succeeded.length, 1);
    assert.equal(bulkRes.failed[0].error_code, 'ORDER_STATE_INVALID');

    const longReason = formatSellerCancelReason('Hết hàng', 'a'.repeat(600));
    assert.equal(longReason.length, 500);

    let cancelBody = null;
    apiClient.post = async (_url, body) => {
      cancelBody = body;
      return { data: { order_id: 'ord-100', status: 'CANCELLED', reason: 'SELLER_REQUEST', version: 4 } };
    };
    await cancelSellerOrder('ord-100', { reason: 'Hết hàng', version: 3, idempotencyKey: 'ck-1' });
    assert.deepEqual(cancelBody, { reason: 'Hết hàng', version: 3 });

    // normalizeSellerOrder retains mock compatibility
    const mockNorm = normalizeSellerOrder({
      id: 'MOCK-1',
      customer: 'Lan',
      status_type: 'pending',
      cod_amount: '150.000 ₫',
    });
    assert.equal(mockNorm.canAccept, true);
    assert.equal(mockNorm.grandTotal, 150000);
  });

  it('Buyer Web & Mobile support PENDING_INVENTORY, expanded cancellable states, timeline, and invoice contracts', async () => {
    assert.ok(ORDER_STATUS_VALUES.includes('PENDING_INVENTORY'));
    assert.equal(getOrderStatusInfo('PENDING_INVENTORY').label, 'Đang kiểm tra tồn kho');
    assert.ok(MOBILE_TABS.some((t) => t.id === 'PENDING_INVENTORY'));
    assert.equal(getMobileOrderStatusMeta('PENDING_INVENTORY').label, 'Đang kiểm tra tồn kho');

    for (const allowed of ['PENDING_INVENTORY', 'PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING']) {
      assert.equal(isCancellableOrderStatus(allowed), true, `Web should allow cancel for ${allowed}`);
      assert.equal(isMobileCancellable(allowed), true, `Mobile should allow cancel for ${allowed}`);
    }
    for (const blocked of ['SHIPPED', 'DELIVERED', 'CANCELLED', '']) {
      assert.equal(isCancellableOrderStatus(blocked), false, `Web should block cancel for ${blocked}`);
      assert.equal(isMobileCancellable(blocked), false, `Mobile should block cancel for ${blocked}`);
    }

    const invSteps = getOrderTimelineSteps({
      status: 'PENDING_INVENTORY',
      createdAt: '2026-12-17T08:00:00Z',
    });
    assert.equal(invSteps[0].isPassed, true);
    assert.equal(invSteps[1].isPassed, false);

    const summaryOrder = normalizeOrder({
      order_id: 'ord-sum-1',
      order_number: 'TC-999',
      status: 'PENDING_INVENTORY',
      payment: { method: 'COD', status: 'PENDING_COD' },
      grand_total: 250000,
      placed_at: '2026-12-17T08:00:00Z',
    });
    assert.equal(summaryOrder.isSummaryOnly, true);
    assert.equal(summaryOrder.hasShopName, false);
    assert.equal(summaryOrder.amounts.grandTotal, 250000);

    const mobileTimeline = normalizeOrderStatusTimeline({
      timeline: [
        { status: 'PENDING_INVENTORY', occurred_at: '2026-12-17T08:00:00Z', source: 'ORDER' },
        { status: 'CONFIRMED', occurred_at: '2026-12-17T08:01:00Z', source: 'INVENTORY' },
      ],
    });
    assert.equal(mobileTimeline[0].status, 'CONFIRMED');
    assert.equal(mobileTimeline[1].status, 'PENDING_INVENTORY');

    const mobileInv = normalizeInvoice({
      invoice_id: 'inv-1',
      order_id: 'ord-sum-1',
      status: 'ISSUED',
      invoice_number: 'INV-1',
      total_amount: 250000,
      tax_breakdown: '{"vat":20000}',
    });
    assert.equal(mobileInv.taxBreakdown.vat, 20000);

    const calledUrls = [];
    apiClient.get = async (url) => {
      calledUrls.push(url);
      if (url.endsWith('/status')) {
        return { data: { order_id: 'ord-sum-1', status: 'CONFIRMED', timeline: [] } };
      }
      if (url.endsWith('/invoice')) {
        return { data: { invoice_id: 'inv-1', status: 'ISSUED', invoice_number: 'INV-1' } };
      }
      if (url.startsWith('/products/')) {
        return { data: { media: [{ url: 'https://cdn.example/cover.png', is_cover: true }] } };
      }
      return { data: {} };
    };

    await orderApi.getOrderStatusTimeline('ord-sum-1');
    await orderApi.getOrderInvoice('ord-sum-1');
    const covers = await orderApi.getProductCoverMap(['prod-abc', 'prod-abc']);
    assert.deepEqual(calledUrls, [
      '/orders/ord-sum-1/status',
      '/orders/ord-sum-1/invoice',
      '/products/prod-abc',
    ]);
    assert.equal(covers['prod-abc'], 'https://cdn.example/cover.png');
  });
});
