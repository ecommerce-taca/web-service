import test from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();
globalThis.__VITE_ENV__ = { VITE_API_URL: '/api/v1', VITE_USE_MOCK: 'false' };

const { default: apiClient } = await import('../shared/utils/api-client.js');
const {
  getSellerInventory,
  adjustSellerInventory,
  buildSellerInventoryQuery,
  normalizeInventoryError,
  resetMockInventoryStore,
  INVENTORY_QTY_MAX,
  INVENTORY_REASON_MAX_LENGTH,
} = await import('../apps/seller/src/features/inventory/services/seller-inventory.api.js');

const {
  getInventoryReconciliation,
  buildReconciliationQuery,
  normalizeAdminInventoryError,
} = await import('../apps/admin/src/services/admin-inventory.api.js');

const { formatCheckoutSubmitError } = await import(
  '../mobile/src/features/orders/services/order-mapper.js'
);

const SKU_1 = '01912f33-0001-7000-8000-000000000101';
const PROD_1 = '01912f31-0001-7000-8000-000000000001';
const SHOP_1 = '01912f31-7a1b-7c12-9c55-8b1c34a6d921';
const SKU_DISABLED = '01912f33-0004-7000-8000-000000000401';

const setMockMode = (enabled) => {
  if (enabled) {
    globalThis.localStorage.setItem('taca_mock_mode', 'true');
  } else {
    globalThis.localStorage.setItem('taca_mock_mode', 'false');
  }
};

test('buildSellerInventoryQuery whitelists only BE-supported params and drops unsupported ones', () => {
  const query = buildSellerInventoryQuery({
    page: 2,
    size: 50,
    status: 'disabled',
    sku_id: SKU_1,
    product_id: PROD_1,
    search: 'iphone',
    low_stock: true,
    shop_id: SHOP_1,
  });

  assert.deepEqual(query, {
    page: 2,
    size: 50,
    sku_id: SKU_1,
    product_id: PROD_1,
    status: 'DISABLED',
  });
  assert.equal('search' in query, false);
  assert.equal('low_stock' in query, false);
  assert.equal('shop_id' in query, false);
});

test('buildSellerInventoryQuery rejects invalid UUIDs and clamps page/size', () => {
  assert.throws(
    () => buildSellerInventoryQuery({ sku_id: 'not-a-uuid' }),
    (err) => err.code === 'INVENTORY_INVALID_INPUT' && err.status === 400
  );

  const clamped = buildSellerInventoryQuery({ page: 0, size: 500, status: 'OUT_OF_STOCK' });
  assert.equal(clamped.page, 1);
  assert.equal(clamped.size, 100);
  assert.equal('status' in clamped, false);
});

test('getSellerInventory (LIVE mode) preserves { data, meta } after apiClient unwraps response.data', async () => {
  setMockMode(false);
  let capturedConfig = null;

  apiClient.defaults.adapter = async (config) => {
    capturedConfig = config;
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        data: [
          {
            sku_id: SKU_1,
            product_id: PROD_1,
            seller_sku: 'IP16PM-256-NAT',
            available_qty: 42,
            reserved_qty: 5,
            status: 'ACTIVE',
            low_stock: false,
            version: 12,
            updated_at: '2026-12-01T09:00:00Z',
          },
        ],
        meta: {
          request_id: 'req-live-1',
          page: 1,
          size: 20,
          total: 84,
          total_pages: 5,
        },
      },
    };
  };

  const result = await getSellerInventory({ status: 'ACTIVE', search: 'ignored', low_stock: true });
  assert.equal(capturedConfig.url, '/seller/inventory');
  assert.deepEqual(capturedConfig.params, { page: 1, size: 20, status: 'ACTIVE' });
  assert.equal(Array.isArray(result.data), true);
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].seller_sku, 'IP16PM-256-NAT');
  assert.deepEqual(result.meta, {
    request_id: 'req-live-1',
    page: 1,
    size: 20,
    total: 84,
    total_pages: 5,
  });
});

test('adjustSellerInventory (LIVE mode) sends PATCH + Idempotency-Key + exact DTO', async () => {
  setMockMode(false);
  let capturedConfig = null;

  apiClient.defaults.adapter = async (config) => {
    capturedConfig = config;
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        data: {
          sku_id: SKU_1,
          available_qty: 52,
          reserved_qty: 5,
          version: 13,
        },
        meta: { request_id: 'req-adj-1' },
      },
    };
  };

  const res = await adjustSellerInventory(
    SKU_1,
    { delta_available: 10, reason: '  Restock #42  ', version: 12 },
    { idempotencyKey: 'idem-key-fixed-1' }
  );

  assert.equal(capturedConfig.method.toUpperCase(), 'PATCH');
  assert.equal(capturedConfig.url, `/seller/inventory/${SKU_1}/adjust`);
  assert.equal(capturedConfig.headers['Idempotency-Key'], 'idem-key-fixed-1');
  assert.deepEqual(JSON.parse(capturedConfig.data), {
    delta_available: 10,
    reason: 'Restock #42',
    version: 12,
  });
  assert.equal(res.data.available_qty, 52);
  assert.equal(res.data.version, 13);
});

test('adjustSellerInventory validates client input constraints (delta!=0, reason<=255, version>=1)', async () => {
  setMockMode(true);
  resetMockInventoryStore();

  await assert.rejects(
    () => adjustSellerInventory(SKU_1, { delta_available: 0, reason: 'No-op', version: 5 }),
    (err) => err.code === 'INVENTORY_ADJUSTMENT_INVALID'
  );

  await assert.rejects(
    () => adjustSellerInventory(SKU_1, { delta_available: 5, reason: '   ', version: 5 }),
    (err) => err.code === 'INVENTORY_ADJUSTMENT_INVALID'
  );

  await assert.rejects(
    () =>
      adjustSellerInventory(SKU_1, {
        delta_available: 5,
        reason: 'a'.repeat(INVENTORY_REASON_MAX_LENGTH + 1),
        version: 5,
      }),
    (err) => err.code === 'INVENTORY_ADJUSTMENT_INVALID'
  );

  await assert.rejects(
    () => adjustSellerInventory(SKU_1, { delta_available: 5, reason: 'Bad ver', version: 0 }),
    (err) => err.code === 'INVENTORY_ADJUSTMENT_INVALID'
  );
});

test('adjustSellerInventory (MOCK mode) enforces optimistic lock, status ACTIVE, set to 0, overflow, and idempotency', async () => {
  setMockMode(true);
  resetMockInventoryStore();

  // Set available to 0 cleanly (-38 from 38)
  const resZero = await adjustSellerInventory(
    SKU_1,
    { delta_available: -38, reason: 'Đặt về 0', version: 5 },
    { idempotencyKey: 'idem-set-zero' }
  );
  assert.equal(resZero.data.available_qty, 0);
  assert.equal(resZero.data.version, 6);

  // Replay with same key and payload returns exact same result without applying again
  const replayRes = await adjustSellerInventory(
    SKU_1,
    { delta_available: -38, reason: 'Đặt về 0', version: 5 },
    { idempotencyKey: 'idem-set-zero' }
  );
  assert.equal(replayRes.data.available_qty, 0);
  assert.equal(replayRes.data.version, 6);

  // Same key with different payload -> 409 INVENTORY_IDEMPOTENCY_CONFLICT
  await assert.rejects(
    () =>
      adjustSellerInventory(
        SKU_1,
        { delta_available: 5, reason: 'Khác nội dung', version: 6 },
        { idempotencyKey: 'idem-set-zero' }
      ),
    (err) => err.code === 'INVENTORY_IDEMPOTENCY_CONFLICT' && err.status === 409
  );

  // Stale version -> 409 INVENTORY_CONCURRENCY_CONFLICT
  await assert.rejects(
    () => adjustSellerInventory(SKU_1, { delta_available: 1, reason: 'Stale ver', version: 5 }),
    (err) => err.code === 'INVENTORY_CONCURRENCY_CONFLICT' && err.isConcurrencyConflict === true
  );

  // Underflow -> 409 INVENTORY_STOCK_INSUFFICIENT
  await assert.rejects(
    () => adjustSellerInventory(SKU_1, { delta_available: -1, reason: 'Negative', version: 6 }),
    (err) => err.code === 'INVENTORY_STOCK_INSUFFICIENT' && err.status === 409
  );

  // Overflow -> 400 INVENTORY_ADJUSTMENT_INVALID (add 1 first so available=1, then +999_999_999 exceeds 999_999_999)
  const addOne = await adjustSellerInventory(SKU_1, {
    delta_available: 1,
    reason: 'Restock 1',
    version: 6,
  });
  assert.equal(addOne.data.available_qty, 1);

  await assert.rejects(
    () =>
      adjustSellerInventory(SKU_1, {
        delta_available: INVENTORY_QTY_MAX,
        reason: 'Overflow',
        version: 7,
      }),
    (err) => err.code === 'INVENTORY_ADJUSTMENT_INVALID' && err.status === 400
  );

  // Disabled SKU -> 409 INVENTORY_SKU_DISABLED
  await assert.rejects(
    () => adjustSellerInventory(SKU_DISABLED, { delta_available: 1, reason: 'Test disabled', version: 4 }),
    (err) => err.code === 'INVENTORY_SKU_DISABLED' && err.status === 409
  );
});

test('normalizeInventoryError maps all BE ErrorCodes accurately', () => {
  const err409 = normalizeInventoryError({
    response: {
      status: 409,
      data: {
        error: {
          code: 'INVENTORY_CONCURRENCY_CONFLICT',
          message: 'Version mismatch',
          trace_id: 'trace-123',
        },
      },
    },
  });
  assert.equal(err409.code, 'INVENTORY_CONCURRENCY_CONFLICT');
  assert.equal(err409.isConcurrencyConflict, true);
  assert.equal(err409.traceId, 'trace-123');
});

test('Admin reconciliation query builder & live API contract (GET /admin/inventory/reconciliation + X-MFA-Step-Up)', async () => {
  setMockMode(false);

  // Missing stepUpToken must block before hitting network
  await assert.rejects(
    () => getInventoryReconciliation({ status: 'MISMATCH' }, { stepUpToken: '' }),
    (err) => err.code === 'INVENTORY_FORBIDDEN' && err.requiresMfa === true
  );

  // from > to rejected
  assert.throws(
    () =>
      buildReconciliationQuery({
        from: '2026-12-02T00:00:00Z',
        to: '2026-12-01T00:00:00Z',
      }),
    (err) => err.code === 'INVENTORY_INVALID_INPUT'
  );

  let capturedConfig = null;
  apiClient.defaults.adapter = async (config) => {
    capturedConfig = config;
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        data: [
          {
            sku_id: SKU_1,
            shop_id: SHOP_1,
            balance: { available_qty: 15, reserved_qty: 0 },
            movement_sum: { delta_available: 10, delta_reserved: 0 },
            active_reservations: 0,
            difference: 5,
            reconciliation_status: 'MISMATCH',
            as_of: '2026-12-01T09:00:00Z',
          },
        ],
        meta: {
          request_id: 'req-rec-1',
          page: 1,
          size: 20,
          total: 1,
          total_pages: 1,
        },
      },
    };
  };

  const res = await getInventoryReconciliation(
    { shop_id: SHOP_1, status: 'mismatch', page: 1, size: 20 },
    { stepUpToken: 'stepup-opaque-token-123' }
  );

  assert.equal(capturedConfig.url, '/admin/inventory/reconciliation');
  assert.equal(capturedConfig.headers['X-MFA-Step-Up'], 'stepup-opaque-token-123');
  assert.deepEqual(capturedConfig.params, {
    page: 1,
    size: 20,
    shop_id: SHOP_1,
    status: 'MISMATCH',
  });
  assert.equal(res.data[0].reconciliation_status, 'MISMATCH');
  assert.equal(res.data[0].difference, 5);
  assert.equal(res.meta.total, 1);

  const errMfa = normalizeAdminInventoryError({
    response: {
      status: 403,
      data: { error: { code: 'INVENTORY_FORBIDDEN', message: 'MFA step-up required' } },
    },
  });
  assert.equal(errMfa.requiresMfa, true);

  const errRbac = normalizeAdminInventoryError({
    response: {
      status: 403,
      data: { error: { code: 'INVENTORY_FORBIDDEN', message: 'Missing required admin permission' } },
    },
  });
  assert.equal(errRbac.requiresMfa, false);
  assert.match(errRbac.message, /không có quyền/);

  // stepUpVerified: true (already_verified session) allows calling reconciliation without an opaque token
  capturedConfig = null;
  await getInventoryReconciliation(
    { status: 'MATCHED', page: 1, size: 20 },
    { stepUpToken: '', stepUpVerified: true }
  );
  assert.equal(capturedConfig.url, '/admin/inventory/reconciliation');
  assert.equal(capturedConfig.headers?.['X-MFA-Step-Up'], undefined);
});

test('adjustSellerInventory (LIVE) rejects non-UUID skuId & mobile handles INVENTORY_RESERVATION_EXPIRED', async () => {
  setMockMode(false);
  await assert.rejects(
    () =>
      adjustSellerInventory('not-a-uuid', {
        delta_available: 5,
        reason: 'Restock',
        version: 1,
      }),
    (err) => err.code === 'INVENTORY_INVALID_INPUT' && err.status === 400
  );

  const expiredMsg = formatCheckoutSubmitError({
    response: {
      status: 409,
      data: { error: { code: 'INVENTORY_RESERVATION_EXPIRED', message: 'Reservation expired' } },
    },
  });
  assert.match(expiredMsg, /giữ hàng đã hết hạn/i);
});
