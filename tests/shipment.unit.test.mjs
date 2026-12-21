import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AxiosError } from 'axios';
import { setupBrowserMocks, makeAxiosHttpError } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient, unwrapApiResponse } = await import('../shared/utils/api-client.js');
const {
  SHIPMENT_STATUS_META,
  CARRIER_LABELS,
  SHIPMENT_ERROR_MESSAGES,
  getShipmentStatusInfo,
  getCarrierDisplayName,
  getCarrierUnavailableReasonLabel,
  sortShipmentTimelineDesc,
  formatShipmentDateVi,
  formatEstimatedDeliveryRange,
  extractShipmentErrorMessage,
} = await import('../shared/utils/shipment.js');
const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const { shipmentApi } = await import('../apps/buyer/src/features/account/services/shipment.api.js');
const { getSellerOrderShipment } = await import('../apps/seller/src/features/orders/services/seller-order.api.js');
const { normalizeShipment } = await import('../mobile/src/features/orders/services/order-mapper.js');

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
  it('maps all 7 Backend ShipmentStatus enum values with mobileBadgeVariant', () => {
    const expectedVariants = {
      PENDING_RECONCILIATION: 'warning',
      CREATED: 'info',
      PICKED_UP: 'info',
      IN_TRANSIT: 'buyer',
      DELIVERED: 'success',
      FAILED: 'danger',
      CANCELLED: 'neutral',
    };
    for (const [status, variant] of Object.entries(expectedVariants)) {
      assert.ok(SHIPMENT_STATUS_META[status], `Missing status meta for ${status}`);
      const info = getShipmentStatusInfo(status);
      assert.ok(info.label && info.badgeClass && info.dotClass);
      assert.equal(info.mobileBadgeVariant, variant);
    }
  });

  it('maps all 4 Backend Carrier enum values including J&T and J_AND_T_EXPRESS aliases', () => {
    assert.ok(CARRIER_LABELS.GHN);
    assert.ok(CARRIER_LABELS.SPX);
    assert.ok(CARRIER_LABELS['J&T']);
    assert.ok(CARRIER_LABELS.J_AND_T);
    assert.ok(CARRIER_LABELS.J_AND_T_EXPRESS);
    assert.ok(CARRIER_LABELS.MOCK);
    assert.equal(getCarrierDisplayName('J&T'), 'J&T Express');
    assert.equal(getCarrierDisplayName('J_AND_T_EXPRESS'), 'J&T Express');
    assert.equal(getCarrierDisplayName('GHN'), 'Giao Hàng Nhanh (GHN)');
  });

  it('maps all 17 Backend SHIPMENT_* error codes in both shipment.js and error-registry.js', () => {
    const allBeCodes = [
      'SHIPMENT_INVALID_INPUT',
      'SHIPMENT_CURRENCY_MISMATCH',
      'SHIPMENT_CARRIER_UNAVAILABLE_FOR_ORDER',
      'SHIPMENT_WEBHOOK_INVALID',
      'SHIPMENT_UNAUTHENTICATED',
      'SHIPMENT_FORBIDDEN',
      'SHIPMENT_NOT_FOUND',
      'SHIPMENT_STATE_INVALID',
      'SHIPMENT_ALREADY_EXISTS',
      'SHIPMENT_TRACKING_CONFLICT',
      'SHIPMENT_IDEMPOTENCY_CONFLICT',
      'SHIPMENT_CARRIER_INVALID_QUOTE',
      'SHIPMENT_CARRIER_MISMATCH',
      'SHIPMENT_CARRIER_QUOTE_EXPIRED',
      'SHIPMENT_CARRIER_UNAVAILABLE',
      'SHIPMENT_CARRIER_TIMEOUT',
      'SHIPMENT_INTERNAL_ERROR',
    ];
    for (const code of allBeCodes) {
      assert.ok(SHIPMENT_ERROR_MESSAGES[code], `Missing SHIPMENT_ERROR_MESSAGES[${code}]`);
      const err = makeAxiosHttpError({}, 400, { error: { code, message: 'raw' } });
      assert.equal(extractShipmentErrorMessage(err), SHIPMENT_ERROR_MESSAGES[code]);
      const registryEntry = lookupBusinessError(code);
      assert.ok(registryEntry?.message, `Missing error-registry entry for ${code}`);
    }
  });

  it('maps BE carrier unavailable_reason enums to user-friendly Vietnamese labels', () => {
    assert.match(getCarrierUnavailableReasonLabel('ADAPTER_NOT_CONFIGURED'), /chưa được kích hoạt/i);
    assert.match(getCarrierUnavailableReasonLabel('CARRIER_UNAVAILABLE'), /tạm ngưng/i);
    assert.match(getCarrierUnavailableReasonLabel('QUOTE_FAILED'), /báo giá/i);
    assert.match(getCarrierUnavailableReasonLabel('REGION_NOT_COVERED'), /phủ sóng/i);
    assert.equal(getCarrierUnavailableReasonLabel('UNKNOWN_REASON'), 'Tạm không khả dụng');
  });

  it('sorts BE ASC timeline descending without mutating original array and preserves reverse tie-break', () => {
    const asc = [
      { status: 'CREATED', occurred_at: '2026-12-05T10:00:00Z' },
      { status: 'PICKED_UP', occurred_at: '2026-12-05T12:00:00Z' },
      { status: 'IN_TRANSIT', occurred_at: '2026-12-05T12:00:00Z' },
      { status: 'DELIVERED', occurred_at: '2026-12-06T09:00:00Z' },
    ];
    const sorted = sortShipmentTimelineDesc(asc);
    assert.deepEqual(
      sorted.map((s) => s.status),
      ['DELIVERED', 'IN_TRANSIT', 'PICKED_UP', 'CREATED']
    );
    assert.equal(asc[0].status, 'CREATED');

    const normalized = normalizeShipment({ ...SAMPLE_BE_SHIPMENT, timeline: asc });
    assert.deepEqual(
      normalized.timeline.map((s) => s.status),
      ['DELIVERED', 'IN_TRANSIT', 'PICKED_UP', 'CREATED']
    );
  });

  it('formats YYYY-MM-DD estimated_delivery cleanly to dd/MM/yyyy without timezone shift', () => {
    assert.equal(formatShipmentDateVi('2026-12-07'), '07/12/2026');
    assert.equal(
      formatEstimatedDeliveryRange({ min_date: '2026-12-07', max_date: '2026-12-09' }),
      '07/12/2026 – 09/12/2026'
    );
    assert.equal(
      formatEstimatedDeliveryRange({ min_date: '2026-12-07', max_date: '2026-12-07' }),
      '07/12/2026'
    );
    assert.equal(formatEstimatedDeliveryRange(null), '');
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

  it('FINAL-01: never leaks raw backend, response.data.message, network, or plain Error messages', () => {
    const unknownEnvelopeErr = Object.freeze(
      makeAxiosHttpError({}, 500, {
        error: {
          code: 'SHIPMENT_UNKNOWN_DB_ERR',
          message: 'SQLSTATE[42P01]: relation "shipments" does not exist at ShipmentRepo.java:42',
        },
      })
    );
    const msg1 = extractShipmentErrorMessage(unknownEnvelopeErr);
    assert.equal(msg1, 'Không thể tải thông tin vận chuyển.');
    assert.doesNotMatch(msg1, /SQLSTATE|shipments|ShipmentRepo/i);

    const rawResponseMessageErr = makeAxiosHttpError({}, 502, {
      message: 'Bad Gateway from http://10.0.0.12:8085/internal/shipment',
    });
    const msg2 = extractShipmentErrorMessage(rawResponseMessageErr);
    assert.equal(msg2, 'Không thể tải thông tin vận chuyển.');
    assert.doesNotMatch(msg2, /Bad Gateway|10\.0\.0\.12|internal/i);

    const networkErr = new AxiosError('Network Error', 'ERR_NETWORK', {}, {});
    const msg3 = extractShipmentErrorMessage(networkErr);
    assert.equal(msg3, 'Không thể tải thông tin vận chuyển.');
    assert.doesNotMatch(msg3, /Network Error/i);

    const plainTechErr = new Error('Request failed with status code 500; NullPointerException');
    const msg4 = extractShipmentErrorMessage(plainTechErr);
    assert.equal(msg4, 'Không thể tải thông tin vận chuyển.');
    assert.doesNotMatch(msg4, /Request failed|NullPointerException/i);
  });

  it('FINAL-01: returns empty string for cancellations without emitting error message', () => {
    const axiosCancel = new AxiosError('canceled', 'ERR_CANCELED');
    assert.equal(extractShipmentErrorMessage(axiosCancel), '');

    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    assert.equal(extractShipmentErrorMessage(abortErr), '');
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
