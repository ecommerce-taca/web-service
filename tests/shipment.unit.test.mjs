import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks, makeAxiosHttpError } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient, unwrapApiResponse } = await import('../shared/utils/api-client.js');
const {
  SHIPMENT_STATUS_META,
  CARRIER_LABELS,
  getShipmentStatusInfo,
  getCarrierDisplayName,
  extractShipmentErrorMessage,
} = await import('../shared/utils/shipment.js');
const { shipmentApi } = await import('../apps/buyer/src/features/account/services/shipment.api.js');
const { getSellerOrderShipment } = await import('../apps/seller/src/features/orders/services/seller-order.api.js');

const SAMPLE_BE_SHIPMENT = {
  shipment_id: '01912fd0-0000-7000-8000-000000000001',
  order_id: 'ord-1001',
  order_code: 'TC-20261205-0001',
  shop_id: 'shop-01',
  carrier: 'GHN',
  tracking_code: 'GHN123456789',
  status: 'IN_TRANSIT',
  shipping_fee: 32000,
  checkout_shipping_fee: 32000,
  carrier_quoted_fee: 30000,
  carrier_quote_delta: -2000,
  currency: 'VND',
  estimated_delivery: { min_date: '2026-12-07', max_date: '2026-12-09' },
  version: 2,
  created_at: '2026-12-05T10:00:00Z',
  timeline: [
    { status: 'CREATED', occurred_at: '2026-12-05T10:00:00Z', source: 'SYSTEM', note: 'Đã tạo vận đơn' },
    { status: 'PICKED_UP', occurred_at: '2026-12-05T12:00:00Z', source: 'CARRIER', note: 'Đã lấy hàng' },
    { status: 'IN_TRANSIT', occurred_at: '2026-12-05T14:00:00Z', source: 'CARRIER', note: 'Đang trung chuyển' },
  ],
};

describe('Shipment Utils & Backend Contract', () => {
  it('maps all 7 Backend ShipmentStatus enum values', () => {
    const expectedStatuses = [
      'PENDING_RECONCILIATION',
      'CREATED',
      'PICKED_UP',
      'IN_TRANSIT',
      'DELIVERED',
      'FAILED',
      'CANCELLED',
    ];
    for (const status of expectedStatuses) {
      assert.ok(SHIPMENT_STATUS_META[status], `Missing status meta for ${status}`);
      const info = getShipmentStatusInfo(status);
      assert.ok(info.label && info.badgeClass && info.dotClass);
    }
  });

  it('maps all 4 Backend Carrier enum values (including J&T)', () => {
    assert.ok(CARRIER_LABELS.GHN);
    assert.ok(CARRIER_LABELS.SPX);
    assert.ok(CARRIER_LABELS['J&T']);
    assert.ok(CARRIER_LABELS.MOCK);
    assert.equal(getCarrierDisplayName('J&T'), 'J&T Express');
    assert.equal(getCarrierDisplayName('GHN'), 'Giao Hàng Nhanh (GHN)');
  });

  it('extracts Backend GlobalExceptionHandler error envelope correctly', () => {
    const err = makeAxiosHttpError({}, 403, {
      error: {
        code: 'SHIPMENT_FORBIDDEN',
        message: 'Shipment is outside the current user scope',
        details: null,
        trace_id: 'trace-123',
      },
    });
    assert.equal(
      extractShipmentErrorMessage(err),
      'Bạn không có quyền xem thông tin vận đơn này.'
    );
  });
});

describe('Buyer Shipment API (GET /api/v1/orders/{orderId}/shipment)', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'buyer-jwt-token');
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('fetches and unwraps Buyer shipment matching BE ShipmentCommandService.view()', async () => {
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: SAMPLE_BE_SHIPMENT, meta: { request_id: 'req-1' } },
      };
    };

    const controller = new AbortController();
    const res = await shipmentApi.getOrderShipment('ord-1001', { signal: controller.signal });
    const data = unwrapApiResponse(res);

    assert.equal(capturedConfig.method, 'get');
    assert.equal(capturedConfig.url, '/orders/ord-1001/shipment');
    assert.equal(capturedConfig.headers.Authorization, 'Bearer buyer-jwt-token');
    assert.equal(capturedConfig.signal, controller.signal);
    assert.equal(data.shipment_id, SAMPLE_BE_SHIPMENT.shipment_id);
    assert.equal(data.carrier, 'GHN');
    assert.equal(data.status, 'IN_TRANSIT');
    assert.equal(data.timeline.length, 3);
  });

  it('returns null (not { notCreated: true }) on 404 SHIPMENT_NOT_FOUND', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(config, 404, {
        error: { code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found', details: null, trace_id: 't1' },
      });
    };

    const res = await shipmentApi.getOrderShipment('ord-missing');
    const data = unwrapApiResponse(res);
    assert.equal(data, null);
  });

  it('propagates 403 SHIPMENT_FORBIDDEN instead of swallowing error', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(config, 403, {
        error: { code: 'SHIPMENT_FORBIDDEN', message: 'Forbidden', details: null, trace_id: 't2' },
      });
    };

    await assert.rejects(
      () => shipmentApi.getOrderShipment('ord-other-buyer'),
      (err) => err?.response?.status === 403 && extractShipmentErrorMessage(err).includes('không có quyền')
    );
  });

  it('returns BE-compatible shape in mock mode without carrier_name', async () => {
    storage.setItem('taca_mock_mode', 'true');
    const res = await shipmentApi.getOrderShipment('ord-mock');
    const data = unwrapApiResponse(res);
    assert.equal(data.carrier, 'GHN');
    assert.equal(data.carrier_name, undefined);
    assert.ok(Array.isArray(data.timeline));
  });
});

describe('Seller Shipment API (GET /api/v1/seller/orders/{orderId}/shipment)', () => {
  let originalAdapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'seller-jwt-token');
    originalAdapter = apiClient.defaults.adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('fetches and unwraps Seller shipment matching BE ShipmentController.seller()', async () => {
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: SAMPLE_BE_SHIPMENT, meta: { request_id: 'req-2' } },
      };
    };

    const data = await getSellerOrderShipment('ord-1001');
    assert.equal(capturedConfig.method, 'get');
    assert.equal(capturedConfig.url, '/seller/orders/ord-1001/shipment');
    assert.equal(capturedConfig.headers.Authorization, 'Bearer seller-jwt-token');
    assert.equal(data.tracking_code, 'GHN123456789');
  });

  it('returns null on 404 SHIPMENT_NOT_FOUND for Seller', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(config, 404, {
        error: { code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found', details: null, trace_id: 't3' },
      });
    };

    const data = await getSellerOrderShipment('ord-no-shipment');
    assert.equal(data, null);
  });

  it('propagates 403 SHIPMENT_FORBIDDEN for Seller outside shop scope', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosHttpError(config, 403, {
        error: { code: 'SHIPMENT_FORBIDDEN', message: 'Outside shop scope', details: null, trace_id: 't4' },
      });
    };

    await assert.rejects(
      () => getSellerOrderShipment('ord-other-shop'),
      (err) => err?.response?.status === 403
    );
  });
});
