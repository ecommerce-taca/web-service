import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL &&
      !context.parentURL.includes('node_modules') &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(js|mjs|json|cjs)$/.test(specifier)
    ) {
      return nextResolve(`${specifier}.js`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('/shared/utils/api-client.js')) {
      const filePath = fileURLToPath(url);
      let source = fs.readFileSync(filePath, 'utf8');
      source = source
        .replace('import.meta.env.VITE_API_URL', '(globalThis.__VITE_ENV__?.VITE_API_URL)')
        .replace('import.meta.env.VITE_USE_MOCK', '(globalThis.__VITE_ENV__?.VITE_USE_MOCK)');
      return { format: 'module', shortCircuit: true, source };
    }
    return nextLoad(url, context);
  },
});

const storageMap = new Map();
globalThis.localStorage = {
  getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k),
  clear: () => storageMap.clear(),
};
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => {};
globalThis.__VITE_ENV__ = { VITE_API_URL: '/api/v1', VITE_USE_MOCK: 'false' };

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { sellerProductApi } = await import('../apps/seller/src/features/products/services/seller-product.api.js');
const {
  getSellerOrders,
  bulkAcceptSellerOrders,
  cancelSellerOrder,
} = await import('../apps/seller/src/features/orders/services/seller-order.api.js');
const {
  getSellerVouchers,
  createSellerVoucher,
} = await import('../apps/seller/src/features/vouchers/services/seller-voucher.api.js');
const { sellerFinanceApi } = await import('../apps/seller/src/features/finance/services/seller-finance.api.js');
const { VIETNAM_BANK_CATALOG } = await import('../apps/seller/src/services/seller-shop.api.js');

const setMockMode = (enabled) => {
  globalThis.localStorage.setItem('taca_mock_mode', enabled ? 'true' : 'false');
};

test('sellerProductApi.getProducts forwards supported BE sort strings in Live mode', async () => {
  setMockMode(false);
  const originalGet = apiClient.get;
  let capturedConfig = null;
  apiClient.get = async (_url, config) => {
    capturedConfig = config;
    return {
      data: [{ product_id: '01912f31-0001-7000-8000-000000000001', title: 'Test SP' }],
      meta: { page: 2, size: 20, total: 1, total_pages: 1 },
    };
  };

  try {
    await sellerProductApi.getProducts({ status: 'ACTIVE', q: 'iphone', sort: 'title:asc', page: 2, size: 20 });
    assert.deepEqual(capturedConfig.params, {
      status: 'ACTIVE',
      q: 'iphone',
      sort: 'title:asc',
      page: 2,
      size: 20,
    });

    await sellerProductApi.getProducts({ status: 'ALL', sort: 'updated_at:desc', page: 1, size: 20 });
    assert.deepEqual(capturedConfig.params, {
      page: 1,
      size: 20,
    });
  } finally {
    apiClient.get = originalGet;
  }
});

test('getSellerOrders normalizes live BE envelope with nested items and meta', async () => {
  setMockMode(false);
  const originalGet = apiClient.get;
  apiClient.get = async () => ({
    data: {
      items: [{ id: 'ORD-001', customer: 'Minh', status_type: 'pending' }],
      meta: { total: 45, page: 2, size: 20, total_pages: 3 },
    },
  });

  try {
    const res = await getSellerOrders({ status: 'pending', page: 2, size: 20 });
    assert.equal(res.items.length, 1);
    assert.equal(res.total, 45);
    assert.equal(res.page, 2);
    assert.equal(res.total_pages, 3);
  } finally {
    apiClient.get = originalGet;
  }
});

test('bulkAcceptSellerOrders and cancelSellerOrder attach Idempotency-Key header', async () => {
  setMockMode(false);
  const originalPost = apiClient.post;
  const captured = [];
  apiClient.post = async (url, body, config) => {
    captured.push({ url, body, headers: config?.headers });
    return { data: { success: true } };
  };

  try {
    await bulkAcceptSellerOrders(['ORD-1', 'ORD-2']);
    await cancelSellerOrder('ORD-1', { reason: 'OUT_OF_STOCK: Hết hàng kho Q1', version: 2 });

    assert.equal(captured.length, 2);
    assert.equal(captured[0].url, '/seller/orders/bulk-accept');
    assert.deepEqual(captured[0].body, { order_ids: ['ORD-1', 'ORD-2'] });
    assert.ok(captured[0].headers['Idempotency-Key']);

    assert.equal(captured[1].url, '/seller/orders/ORD-1/cancel');
    assert.deepEqual(captured[1].body, { reason: 'OUT_OF_STOCK: Hết hàng kho Q1', version: 2 });
    assert.ok(captured[1].headers['Idempotency-Key']);
  } finally {
    apiClient.post = originalPost;
  }
});

test('createSellerVoucher in mock mode respects custom usageLimit and SHIPPING discountType', async () => {
  setMockMode(true);
  globalThis.localStorage.removeItem('taca_seller_vouchers_data');
  const created = await createSellerVoucher({
    name: 'Freeship test',
    code: 'SHIPTEST',
    discountType: 'SHIPPING',
    discountValue: '30.000 ₫',
    minOrder: '99.000 ₫',
    usageLimit: 250,
    dateRange: '01/01/2027 – 10/01/2027',
  });
  assert.equal(created.total, 250);
  assert.equal(created.discount_type, 'SHIPPING');
  assert.equal(created.type, 'Hỗ trợ vận chuyển');

  const list = await getSellerVouchers({ discountType: 'SHIPPING', page: 1, size: 20 });
  assert.ok(list.items.some((v) => v.code === 'SHIPTEST'));
});

test('sellerFinanceApi forwards required revenue range/granularity and handles payout 404 gating', async () => {
  setMockMode(false);
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  let revenueParams = null;

  apiClient.get = async (url, config) => {
    if (url === '/seller/revenue') {
      revenueParams = config.params;
      return { data: { summary: { gross: 1000000, commission: 50000, tax: 10000, net: 940000 }, buckets: [] } };
    }
    return { data: [] };
  };
  apiClient.post = async () => {
    const err = new Error('Not Found');
    err.response = { status: 404 };
    throw err;
  };

  try {
    await sellerFinanceApi.getRevenue({ from: '2026-11-01', to: '2026-11-30', granularity: 'DAY' });
    assert.deepEqual(revenueParams, { from: '2026-11-01', to: '2026-11-30', granularity: 'DAY' });

    const payoutRes = await sellerFinanceApi.requestPayout({ amount: 500000, bank_account_id: 'bank-1' }, '123456');
    assert.equal(payoutRes.data.status, 'SCHEDULED_AUTOMATIC_T2');
  } finally {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
  }
});

test('VIETNAM_BANK_CATALOG includes expanded Vietnamese banks including NCB', () => {
  assert.ok(Array.isArray(VIETNAM_BANK_CATALOG));
  assert.ok(VIETNAM_BANK_CATALOG.length >= 10);
  assert.ok(VIETNAM_BANK_CATALOG.some((b) => b.code === 'NCB'));
  assert.ok(VIETNAM_BANK_CATALOG.some((b) => b.code === 'VCB'));
});
