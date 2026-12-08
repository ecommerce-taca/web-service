import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { default: adminCatalogApi } = await import(
  '../apps/admin/src/services/admin-catalog.api.js'
);
const { sellerFinanceApi } = await import(
  '../apps/seller/src/features/finance/services/seller-finance.api.js'
);
const { getSafeErrorMessage, isCancellation } = await import(
  '../shared/utils/error-normalizer.js'
);
const { getGlobalToastStore } = await import(
  '../shared/ui-components/src/components/toastStore.js'
);

const makeAxiosRejection = (config, status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0
      ? {
          status,
          statusText: String(status),
          headers: {},
          config,
          data,
        }
      : undefined
  );

describe('Follow-up Batch 1 – FINAL-02 & FINAL-03', () => {
  const originalAdapter = apiClient.defaults.adapter;
  const toastStore = getGlobalToastStore();

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
    storage.setItem('taca_access_token', 'test-jwt');
    toastStore.clear();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
    toastStore.clear();
  });

  it('FINAL-02: handles category success, failure without raw leak, retry recovery, product independence, and cancellation', async () => {
    let failCategories = true;
    apiClient.defaults.adapter = async (config) => {
      if (config.url?.includes('/categories')) {
        if (failCategories) {
          throw makeAxiosRejection(config, 500, {
            error: {
              code: 'CAT_DB_DOWN',
              message: 'SQLSTATE[08006]: connection to catalog DB failed',
            },
          });
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: [{ category_id: 'cat-1', name: 'Điện tử' }] },
        };
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: [{ product_id: 'prod-1', title: 'Tai nghe' }], meta: { total: 1, total_pages: 1 } },
      };
    };

    let categories = [];
    let categoriesError = null;
    let products = [];

    const loadCategories = async () => {
      try {
        const res = await adminCatalogApi.getAdminCategories({ size: 100 });
        categories = Array.isArray(res?.data) ? res.data : [];
        categoriesError = null;
      } catch (err) {
        if (!isCancellation(err)) {
          categoriesError = getSafeErrorMessage(err, 'Không thể tải danh mục cho bộ lọc sản phẩm.');
        }
      }
    };

    const loadProducts = async () => {
      const res = await adminCatalogApi.getAdminProducts({ page: 1, size: 20 });
      products = Array.isArray(res?.data) ? res.data : [];
    };

    // 1. Category fails while products succeed independently
    await Promise.all([loadCategories(), loadProducts()]);
    assert.equal(categories.length, 0);
    assert.ok(categoriesError);
    assert.doesNotMatch(categoriesError, /SQLSTATE|catalog DB/i);
    assert.equal(products.length, 1);
    assert.equal(products[0].product_id, 'prod-1');

    // 2. Retry succeeds and clears error
    failCategories = false;
    await loadCategories();
    assert.equal(categoriesError, null);
    assert.equal(categories.length, 1);
    assert.equal(categories[0].name, 'Điện tử');

    // 3. Cancellation does not set error
    apiClient.defaults.adapter = async () => {
      throw new AxiosError('canceled', 'ERR_CANCELED');
    };
    await loadCategories();
    assert.equal(categoriesError, null);
  });

  it('FINAL-03: Dashboard report export emits 1 success toast on success, safe error toast on failure, and 0 on cancellation', async () => {
    let capturedRequest = null;
    apiClient.defaults.adapter = async (config) => {
      capturedRequest = config;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { data: { export_url: 'https://cdn.example.com/rev.csv' } },
      };
    };

    const runExport = async () => {
      try {
        const res = await sellerFinanceApi.exportRevenue({
          from: '2026-12-01',
          to: '2026-12-07',
          format: 'csv',
        });
        toastStore.add({ type: 'success', message: 'Đã tải báo cáo doanh thu (.csv)' });
        return res;
      } catch (err) {
        if (!isCancellation(err)) {
          toastStore.add({
            type: 'error',
            message: getSafeErrorMessage(err, 'Không thể xuất báo cáo lúc này. Vui lòng thử lại.'),
          });
        }
        return null;
      }
    };

    // 1. Success -> 1 success toast & exact CSV params preserved
    const okRes = await runExport();
    assert.equal(okRes?.data?.export_url, 'https://cdn.example.com/rev.csv');
    assert.equal(capturedRequest.params.format, 'csv');
    let toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'success');

    // 2. Failure -> 1 safe error toast, no raw leak
    toastStore.clear();
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, {
        error: { code: 'EXPORT_ERR', message: 'NullPointerException at CsvExporter.java:99' },
      });
    };
    await runExport();
    toasts = toastStore.getSnapshot().toasts;
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, 'error');
    assert.doesNotMatch(toasts[0].message, /NullPointerException|CsvExporter/i);

    // 3. Cancellation -> 0 toasts
    toastStore.clear();
    apiClient.defaults.adapter = async () => {
      throw new AxiosError('canceled', 'ERR_CANCELED');
    };
    await runExport();
    assert.equal(toastStore.getSnapshot().toasts.length, 0);
  });

  it('source wiring: AdminProductsPage handles category errors and DashboardPage uses useToast without reportTimerRef', () => {
    const adminSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/admin/src/features/products/pages/AdminProductsPage.jsx'),
      'utf8'
    );
    assert.match(adminSrc, /AlertBanner/);
    assert.match(adminSrc, /categoriesError/);
    assert.match(adminSrc, /handleRetryCategories/);
    assert.doesNotMatch(adminSrc, /getAdminCategories\([^)]*\)[\s\S]{0,120}\.catch\(\(\)\s*=>\s*\{\}\)/);

    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/seller/src/features/dashboard/pages/DashboardPage.jsx'),
      'utf8'
    );
    assert.match(dashSrc, /useToast/);
    assert.match(dashSrc, /getSafeErrorMessage/);
    assert.match(dashSrc, /isCancellation/);
    assert.doesNotMatch(dashSrc, /reportMessage|reportTimerRef/);
  });
});
