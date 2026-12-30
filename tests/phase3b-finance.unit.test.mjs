import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxiosError } from 'axios';
import { setupBrowserMocks } from './test-env.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const storage = setupBrowserMocks();

const { default: apiClient, unwrapApiResponse } = await import('../shared/utils/api-client.js');
const { getSafeErrorMessage } = await import('../shared/utils/error-normalizer.js');
const { lookupBusinessError } = await import('../shared/utils/error-registry.js');
const {
  evaluateAdminFinanceSettledResults,
  normalizeSettlementBatch,
  normalizeSettlementDetail,
} = await import(
  '../apps/admin/src/features/finance/utils/adminFinanceState.js'
);
const { adminFinanceApi } = await import('../apps/admin/src/services/admin-finance.api.js');
const {
  evaluateSellerFinanceSettledResults,
  formatOrderCountText,
  formatWalletBalances,
  isWalletNotInitializedError,
  normalizeBankSummary,
  WALLET_NOT_INITIALIZED_MESSAGE,
} = await import(
  '../apps/seller/src/features/finance/utils/sellerFinanceState.js'
);
const { sellerFinanceApi } = await import(
  '../apps/seller/src/features/finance/services/seller-finance.api.js'
);

const makeAxiosResponse = (config, status, data) => ({
  status,
  statusText: String(status),
  headers: {},
  config,
  data,
});

const makeAxiosRejection = (config, status, data, code = 'ERR_BAD_REQUEST') =>
  new AxiosError(
    `Request failed with status code ${status}`,
    code,
    config,
    {},
    status > 0 ? makeAxiosResponse(config, status, data) : undefined
  );

describe('Phase 3B – Admin Finance Correctness', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('handles all-fulfilled settled results and unwraps both live (already unwrapped) and mock ({ data }) payloads without double .data loss', () => {
    const liveEval = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: { gmv: 1000000000 } },
      reconRes: { status: 'fulfilled', value: [{ payment_id: 'p1', match: true }] },
      setRes: { status: 'fulfilled', value: [{ batch_id: 'SET-1' }] },
    });
    assert.equal(liveEval.status, 'success');
    assert.equal(liveEval.errorMessage, '');
    assert.equal(liveEval.summary.gmv, 1000000000);
    assert.equal(liveEval.reconciliation.length, 1);
    assert.equal(liveEval.settlements.length, 1);

    const mockEval = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: { data: { gmv: 2000000000 } } },
      reconRes: { status: 'fulfilled', value: { data: [{ payment_id: 'p2', match: false }] } },
      setRes: { status: 'fulfilled', value: { data: [{ batch_id: 'SET-2' }] } },
    });
    assert.equal(mockEval.status, 'success');
    assert.equal(mockEval.summary.gmv, 2000000000);
    assert.equal(mockEval.reconciliation[0].payment_id, 'p2');
    assert.equal(mockEval.settlements[0].batch_id, 'SET-2');
  });

  it('handles single failure and multiple failures as partial without discarding fulfilled sections', () => {
    const oneFailed = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: { gmv: 500 } },
      reconRes: { status: 'rejected', reason: new Error('500') },
      setRes: { status: 'fulfilled', value: [{ batch_id: 'SET-1' }] },
    });
    assert.equal(oneFailed.status, 'partial');
    assert.equal(oneFailed.summary.gmv, 500);
    assert.equal(oneFailed.reconciliation, undefined);
    assert.equal(oneFailed.settlements.length, 1);
    assert.match(oneFailed.errorMessage, /đối soát VNPAY/);

    const twoFailed = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'rejected', reason: new Error('503') },
      reconRes: { status: 'rejected', reason: new Error('503') },
      setRes: { status: 'fulfilled', value: [{ batch_id: 'SET-1' }] },
    });
    assert.equal(twoFailed.status, 'partial');
    assert.equal(twoFailed.settlements.length, 1);
    assert.match(twoFailed.errorMessage, /tổng quan tài chính/);
    assert.match(twoFailed.errorMessage, /đối soát VNPAY/);
  });

  it('handles all-rejected settled results as error with safe Vietnamese message', () => {
    const rawErr = makeAxiosRejection({ url: '/admin/finance/summary' }, 500, {
      message: 'JDBC SQLSTATE 42P01 raw DB error',
    });
    const allFailed = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'rejected', reason: rawErr },
      reconRes: { status: 'rejected', reason: rawErr },
      setRes: { status: 'rejected', reason: rawErr },
    });
    assert.equal(allFailed.status, 'error');
    assert.doesNotMatch(allFailed.errorMessage, /JDBC|SQLSTATE|42P01/i);
    assert.ok(allFailed.errorMessage.length > 0);
  });

  it('Admin: flags fulfilled null/invalid payloads as partial or error while accepting valid empty arrays', () => {
    const partialInvalid = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: null },
      reconRes: { status: 'fulfilled', value: { data: [] } },
      setRes: { status: 'fulfilled', value: { data: { notAnArray: true } } },
    });
    assert.equal(partialInvalid.status, 'partial');
    assert.equal(partialInvalid.summary, undefined);
    assert.deepEqual(partialInvalid.reconciliation, []);
    assert.equal(partialInvalid.settlements, undefined);
    assert.match(partialInvalid.errorMessage, /tổng quan tài chính/);
    assert.match(partialInvalid.errorMessage, /đợt quyết toán/);

    const allInvalid = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: [] },
      reconRes: { status: 'fulfilled', value: null },
      setRes: { status: 'fulfilled', value: 'bad-payload' },
    });
    assert.equal(allInvalid.status, 'error');
    assert.ok(allInvalid.errorMessage.length > 0);

    const validEmpty = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: { data: { gmv: 0 } } },
      reconRes: { status: 'fulfilled', value: { data: [] } },
      setRes: { status: 'fulfilled', value: { data: [] } },
    });
    assert.equal(validEmpty.status, 'success');
    assert.deepEqual(validEmpty.reconciliation, []);
    assert.deepEqual(validEmpty.settlements, []);
  });

  it('adminFinanceApi.exportFinanceSummary returns export_url on success and rejects on failure', async () => {
    apiClient.defaults.adapter = async (config) =>
      makeAxiosResponse(config, 200, {
        data: { export_url: 'https://cdn.taca.vn/exports/admin-summary.xlsx' },
      });

    const ok = await adminFinanceApi.exportFinanceSummary({ format: 'xlsx' });
    assert.equal(unwrapApiResponse(ok).export_url, 'https://cdn.taca.vn/exports/admin-summary.xlsx');

    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 500, { error: { message: 'Export failed' } });
    };

    await assert.rejects(
      () => adminFinanceApi.exportFinanceSummary({ format: 'xlsx' }),
      (err) => err?.response?.status === 500
    );
  });
});

describe('Phase 3B – Seller Finance Correctness & Export', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storage.clear();
    storage.setItem('taca_mock_mode', 'false');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    storage.clear();
  });

  it('detects partial failure when ledger succeeds & payouts fails, or payouts succeeds & bank fails', () => {
    const ledgerOkPayoutsFail = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: { data: { available_balance: 1000 } } },
      revenueRes: { status: 'fulfilled', value: { data: { summary: { gross: 5000 } } } },
      ledgerRes: { status: 'fulfilled', value: { data: [{ entry_id: 'e1' }], meta: { total: 1 } } },
      payoutsRes: { status: 'rejected', reason: new Error('503') },
      bankRes: { status: 'fulfilled', value: { bank_name: 'VCB' } },
    });
    assert.equal(ledgerOkPayoutsFail.status, 'partial');
    assert.deepEqual(ledgerOkPayoutsFail.failedKeys, ['payouts']);
    assert.equal(ledgerOkPayoutsFail.ledger.length, 1);
    assert.equal(ledgerOkPayoutsFail.wallet.available_balance, 1000);

    const payoutsOkBankFail = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: { data: { available_balance: 1000 } } },
      revenueRes: { status: 'fulfilled', value: { data: { summary: { gross: 5000 } } } },
      ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
      payoutsRes: { status: 'fulfilled', value: { data: [{ id: 'p1' }] } },
      bankRes: { status: 'rejected', reason: new Error('500') },
    });
    assert.equal(payoutsOkBankFail.status, 'partial');
    assert.deepEqual(payoutsOkBankFail.failedKeys, ['bank']);
    assert.equal(payoutsOkBankFail.payouts.length, 1);
  });

  it('handles multiple and total failures cleanly in Seller Finance', () => {
    const multiFail = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'rejected', reason: new Error('500') },
      revenueRes: { status: 'rejected', reason: new Error('500') },
      ledgerRes: { status: 'fulfilled', value: { data: [{ entry_id: 'e1' }], meta: { total: 1 } } },
      payoutsRes: { status: 'rejected', reason: new Error('500') },
      bankRes: { status: 'fulfilled', value: { bank_name: 'VCB' } },
    });
    assert.equal(multiFail.status, 'partial');
    assert.equal(multiFail.failedKeys.length, 3);
    assert.equal(multiFail.ledger.length, 1);

    const allFail = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'rejected', reason: new Error('503') },
      revenueRes: { status: 'rejected', reason: new Error('503') },
      ledgerRes: { status: 'rejected', reason: new Error('503') },
      payoutsRes: { status: 'rejected', reason: new Error('503') },
      bankRes: { status: 'rejected', reason: new Error('503') },
    });
    assert.equal(allFail.status, 'error');
    assert.equal(allFail.failedKeys.length, 5);
    assert.ok(allFail.errorMessage.length > 0);
  });

  it('Seller: returns partial when revenue is rejected and formats null/undefined/valid orderCount safely', () => {
    const revRejected = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: { data: { available_balance: 250000 } } },
      revenueRes: { status: 'rejected', reason: new Error('503') },
      ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
      payoutsRes: { status: 'fulfilled', value: { data: [] } },
      bankRes: { status: 'fulfilled', value: { id: 'shop-1', bank_summary: null } },
    });
    assert.equal(revRejected.status, 'partial');
    assert.deepEqual(revRejected.failedKeys, ['revenue']);
    assert.equal(revRejected.revenue, undefined);
    assert.equal(revRejected.wallet.available_balance, 250000);
    assert.deepEqual(revRejected.ledger, []);
    assert.deepEqual(revRejected.payouts, []);

    assert.equal(formatOrderCountText(null, 'đơn hàng'), '— đơn hàng');
    assert.equal(formatOrderCountText(null, 'đơn hoàn tất'), '— đơn hoàn tất');
    assert.equal(formatOrderCountText(undefined, 'đơn hoàn tất'), '— đơn hoàn tất');
    assert.equal(formatOrderCountText(0, 'đơn hoàn tất'), '0 đơn hoàn tất');
    assert.equal(formatOrderCountText(1250, 'đơn hàng'), '1.250 đơn hàng');
    assert.equal(formatOrderCountText(1250, 'đơn hoàn tất'), '1.250 đơn hoàn tất');
  });

  it('Seller: flags fulfilled null/invalid payloads across 5 sources while accepting valid empty lists and unlinked bank', () => {
    const invalidPayloads = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: null },
      revenueRes: { status: 'fulfilled', value: [] },
      ledgerRes: { status: 'fulfilled', value: { data: 'invalid' } },
      payoutsRes: { status: 'fulfilled', value: null },
      bankRes: { status: 'fulfilled', value: null },
    });
    assert.equal(invalidPayloads.status, 'error');
    assert.deepEqual(invalidPayloads.failedKeys, ['wallet', 'revenue', 'ledger', 'payouts', 'bank']);

    const validEmptyShop = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: { data: { available_balance: 0 } } },
      revenueRes: { status: 'fulfilled', value: { data: { summary: {} } } },
      ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
      payoutsRes: { status: 'fulfilled', value: { data: [] } },
      bankRes: { status: 'fulfilled', value: { id: 'shop-1', name: 'No Bank Yet', bank_summary: null } },
    });
    assert.equal(validEmptyShop.status, 'success');
    assert.deepEqual(validEmptyShop.failedKeys, []);
    assert.equal(validEmptyShop.bankAccount, undefined);
  });

  it('Withdraw error normalization uses verified WALLET_* mapping and never leaks raw backend text', () => {
    const walletErr = makeAxiosRejection({ url: '/seller/payouts' }, 400, {
      error: { code: 'WALLET_INSUFFICIENT_BALANCE', message: 'Raw DB balance < amount' },
    });
    const safeMsg = getSafeErrorMessage(walletErr, 'Không thể gửi yêu cầu rút tiền.');
    assert.match(safeMsg, /Số dư khả dụng trong ví không đủ/i);
    assert.doesNotMatch(safeMsg, /Raw DB/i);
  });

  it('preserves ADR-003 404 gating for POST /seller/payouts and GET /seller/payouts', async () => {
    apiClient.defaults.adapter = async (config) => {
      throw makeAxiosRejection(config, 404, { error: { message: 'Not Found' } });
    };

    await assert.rejects(
      () => sellerFinanceApi.requestPayout({ amount: 100000 }, ''),
      (err) => err?.response?.status === 404
    );

    const listRes = await sellerFinanceApi.getPayouts({ page: 1, size: 20 });
    assert.ok(Array.isArray(listRes.data));
  });

  it('exportRevenue live mode: returns real export_url on success and rejects without fake CSV on failure', async () => {
    let fakeCsvCreated = false;
    const prevDoc = globalThis.document;
    globalThis.document = {
      createElement: () => {
        fakeCsvCreated = true;
        return { setAttribute() {}, click() {} };
      },
      body: { appendChild() {}, removeChild() {} },
    };

    try {
      // 1. Success with real export_url
      apiClient.defaults.adapter = async (config) => {
        assert.equal(config.url, '/seller/revenue/export');
        return makeAxiosResponse(config, 200, {
          data: { export_url: 'https://cdn.taca.vn/exports/seller-rev.xlsx', format: 'xlsx' },
        });
      };
      const okRes = await sellerFinanceApi.exportRevenue({ format: 'xlsx' });
      assert.equal(unwrapApiResponse(okRes).export_url, 'https://cdn.taca.vn/exports/seller-rev.xlsx');
      assert.equal(fakeCsvCreated, false);

      // 2. Failure (500 / 404) -> must reject, must NOT create fake August 2026 CSV
      apiClient.defaults.adapter = async (config) => {
        throw makeAxiosRejection(config, 500, { error: { message: 'Export service down' } });
      };
      await assert.rejects(
        () => sellerFinanceApi.exportRevenue({ format: 'xlsx' }),
        (err) => err?.response?.status === 500
      );
      assert.equal(fakeCsvCreated, false);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it('exportRevenue mock mode: preserves mock CSV download', async () => {
    storage.setItem('taca_mock_mode', 'true');
    const prevDoc = globalThis.document;
    const prevCreateObjUrl = globalThis.URL.createObjectURL;
    let downloaded = false;

    globalThis.URL.createObjectURL = () => 'blob:mock-csv-url';
    globalThis.document = {
      createElement: () => ({
        setAttribute() {},
        click() {
          downloaded = true;
        },
      }),
      body: { appendChild() {}, removeChild() {} },
    };

    try {
      const res = await sellerFinanceApi.exportRevenue({ format: 'csv' });
      assert.equal(downloaded, true);
      assert.equal(unwrapApiResponse(res).export_url, 'blob:mock-csv-url');
    } finally {
      globalThis.document = prevDoc;
      globalThis.URL.createObjectURL = prevCreateObjUrl;
    }
  });

  it('payment-wallet@main P0/P1: normalizes Live AdminSettlementBatchData, AdminSettlementDetailData (items[]), and reconciliation meta', () => {
    const liveBatch = normalizeSettlementBatch({
      id: '01912fa1-0000-7000-8000-000000000001',
      period_start: '2026-12-01T00:00:00Z',
      period_end: '2026-12-07T23:59:59Z',
      shop_count: 14,
      total_gross: 55000000,
      total_commission: 2750000,
      total_tax: 550000,
      total_net: 51700000,
      status: 'FAILED',
      last_error: 'Timeout posting ledger',
    });
    assert.equal(liveBatch.batch_id, '01912fa1-0000-7000-8000-000000000001');
    assert.equal(liveBatch.sellers_count, 14);
    assert.ok(liveBatch.period.includes('–'));

    const liveDetail = normalizeSettlementDetail({
      id: '01912fa1-0000-7000-8000-000000000001',
      period_start: '2026-12-01T00:00:00Z',
      period_end: '2026-12-07T23:59:59Z',
      status: 'COMPLETED',
      total_gross: 1000000,
      total_commission: 50000,
      total_net: 950000,
      items: [
        {
          id: 'item-1',
          shop_id: 'shop-uuid-1',
          wallet_id: 'wallet-uuid-1',
          gross: 1000000,
          commission: 50000,
          tax: 10000,
          net: 940000,
          released_amount: 940000,
          held_amount: 0,
          status: 'COMPLETED',
        },
      ],
    });
    assert.equal(liveDetail.batch_id, '01912fa1-0000-7000-8000-000000000001');
    assert.equal(liveDetail.items.length, 1);
    assert.equal(liveDetail.shops.length, 1);
    assert.equal(liveDetail.items[0].shop_id, 'shop-uuid-1');

    const evaluated = evaluateAdminFinanceSettledResults({
      sumRes: { status: 'fulfilled', value: { data: { gross_amount: 1000 } } },
      reconRes: {
        status: 'fulfilled',
        value: {
          data: [{ payment_id: 'p1', match: false }],
          meta: { page: 2, size: 20, total: 45, total_pages: 3, mismatch_count: 2 },
        },
      },
      setRes: { status: 'fulfilled', value: { data: [liveBatch] } },
      reconPage: 2,
    });
    assert.equal(evaluated.status, 'success');
    assert.equal(evaluated.reconciliationMeta.total_pages, 3);
    assert.equal(evaluated.reconciliationMeta.mismatch_count, 2);
    assert.equal(evaluated.settlements[0].batch_id, '01912fa1-0000-7000-8000-000000000001');
  });

  it('payment-wallet@main P0-04: downloadFinanceExport fetches protected /api/v1 export path via apiClient with responseType blob', async () => {
    let capturedConfig = null;
    apiClient.defaults.adapter = async (config) => {
      capturedConfig = config;
      return {
        status: 200,
        statusText: '200',
        headers: { 'content-disposition': 'attachment; filename="finance-summary-2026.csv"' },
        config,
        data: new Blob(['col1,col2\n1,2'], { type: 'text/csv' }),
      };
    };

    const result = await adminFinanceApi.downloadFinanceExport(
      '/api/v1/admin/finance/summary/exports/tok-123'
    );
    assert.equal(capturedConfig.url, '/admin/finance/summary/exports/tok-123');
    assert.equal(capturedConfig.responseType, 'blob');
    assert.match(result.filename, /^bao-cao-tai-chinh-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.ok(result.blob instanceof Blob);
    assert.equal(await result.blob.text(), 'col1,col2\n1,2');
  });

  it('payment-wallet@main P1-02: sellerFinanceApi forwards AbortSignal on getWallet, getRevenue, and getLedger', async () => {
    const controller = new AbortController();
    const capturedSignals = [];
    apiClient.defaults.adapter = async (config) => {
      capturedSignals.push({ url: config.url, signal: config.signal });
      return makeAxiosResponse(config, 200, { data: config.url.includes('ledger') ? [] : {} });
    };

    await sellerFinanceApi.getWallet({ signal: controller.signal });
    await sellerFinanceApi.getRevenue(
      { from: '2026-12-01', to: '2026-12-20', granularity: 'DAY' },
      { signal: controller.signal }
    );
    await sellerFinanceApi.getLedger({ page: 1, size: 20 }, { signal: controller.signal });

    assert.equal(capturedSignals.length, 3);
    assert.ok(capturedSignals.every((entry) => entry.signal === controller.signal));
  });

  it('payment-wallet@main P1-01: registers BE payment/refund/settlement/MFA error codes in shared error-registry', () => {
    const mfaEntry = lookupBusinessError('AUTH_MFA_REQUIRED');
    assert.ok(mfaEntry);
    assert.equal(mfaEntry.requiresMfa, true);

    for (const code of [
      'PAYMENT_FORBIDDEN',
      'REFUND_AMOUNT_INVALID',
      'REFUND_STATE_INVALID',
      'SETTLEMENT_BATCH_INVALID_STATE',
      'FINANCE_EXPORT_NOT_FOUND',
    ]) {
      const entry = lookupBusinessError(code);
      assert.ok(entry, `Missing error-registry entry for ${code}`);
      assert.ok(entry.message.length > 5);
    }
  });

  it('derives ACTIVE / SCHEDULED / SUPERSEDED statuses per scope+category from effective_from', async () => {
    const { computeVersionStatuses, flattenCategoryOptions } = await import(
      '../apps/admin/src/features/finance/utils/feeTaxVersioning.js'
    );
    const nowMs = Date.parse('2026-06-15T00:00:00Z');
    const result = computeVersionStatuses(
      [
        { id: 'p-old', scope: 'PLATFORM', category_id: null, rate_bps: 400, effective_from: '2025-01-01T00:00:00Z' },
        { id: 'p-now', scope: 'PLATFORM', category_id: null, rate_bps: 500, effective_from: '2026-01-01T00:00:00Z' },
        { id: 'p-fut', scope: 'PLATFORM', category_id: null, rate_bps: 600, effective_from: '2027-01-01T00:00:00Z' },
        { id: 'c-now', scope: 'CATEGORY', category_id: 'cat-1', rate_bps: 450, effective_from: '2026-03-01T00:00:00Z' },
      ],
      nowMs
    );
    const statusById = Object.fromEntries(result.map((r) => [r.id, r.version_status]));
    assert.deepEqual(statusById, {
      'p-old': 'SUPERSEDED',
      'p-now': 'ACTIVE',
      'p-fut': 'SCHEDULED',
      'c-now': 'ACTIVE',
    });

    const flat = flattenCategoryOptions([
      { id: 'c1', name: 'Điện tử', children: [{ category_id: 'c2', name: 'Điện thoại' }] },
    ]);
    assert.deepEqual(flat, [
      { id: 'c1', name: 'Điện tử' },
      { id: 'c2', name: 'Điện tử › Điện thoại' },
    ]);
  });
});

describe('Batch 5C — Seller Wallet (#19) & Bank Summary (#21)', () => {
  it('#19: detects only HTTP 404 with exact error.code WALLET_NOT_FOUND', () => {
    const walletNotFound = makeAxiosRejection({ url: '/seller/wallet' }, 404, {
      error: { code: 'WALLET_NOT_FOUND', message: 'Wallet not found' },
    });
    assert.equal(isWalletNotInitializedError(walletNotFound), true);

    const other404 = makeAxiosRejection({ url: '/seller/wallet' }, 404, {
      error: { code: 'SHOP_NOT_FOUND', message: 'Shop not found' },
    });
    assert.equal(isWalletNotInitializedError(other404), false);

    const bare404 = makeAxiosRejection({ url: '/seller/wallet' }, 404, {
      error: { message: 'Not Found' },
    });
    assert.equal(isWalletNotInitializedError(bare404), false);

    for (const status of [401, 403, 500]) {
      const err = makeAxiosRejection({ url: '/seller/wallet' }, status, {
        error: { code: 'WALLET_NOT_FOUND', message: 'Unexpected status' },
      });
      assert.equal(isWalletNotInitializedError(err), false, `status ${status} must not match`);
    }

    const networkErr = makeAxiosRejection({ url: '/seller/wallet' }, 0, null, 'ERR_NETWORK');
    assert.equal(isWalletNotInitializedError(networkErr), false);
  });

  it('#19: shows clear uninitialized wallet message and keeps balances as em dash instead of 0', () => {
    const walletNotFound = makeAxiosRejection({ url: '/seller/wallet' }, 404, {
      error: { code: 'WALLET_NOT_FOUND', message: 'Wallet not found for shop' },
    });

    const evaluated = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'rejected', reason: walletNotFound },
      revenueRes: { status: 'fulfilled', value: { data: { summary: { gross: 500000 } } } },
      ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
      payoutsRes: { status: 'fulfilled', value: { data: [] } },
      bankRes: { status: 'fulfilled', value: { id: 'shop-1', kyc_status: 'APPROVED', bank_summary: null } },
    });

    assert.equal(evaluated.status, 'partial');
    assert.equal(evaluated.wallet, null);
    assert.equal(evaluated.walletNotInitialized, true);
    assert.ok(evaluated.errorMessage.includes(WALLET_NOT_INITIALIZED_MESSAGE));

    const balances = formatWalletBalances(evaluated.wallet, evaluated.walletNotInitialized);
    assert.deepEqual(balances, { available: '—', pending: '—' });

    const realZeroBalances = formatWalletBalances({ available_balance: 0, pending_balance: 0 }, false);
    assert.deepEqual(realZeroBalances, { available: '0 ₫', pending: '0 ₫' });
  });

  it('#19: treats other 404, 401, 403, 500 and network errors on wallet as generic load failures', () => {
    for (const reason of [
      makeAxiosRejection({ url: '/seller/wallet' }, 404, { error: { code: 'OTHER_404' } }),
      makeAxiosRejection({ url: '/seller/wallet' }, 401, { error: { code: 'PAYMENT_UNAUTHENTICATED' } }),
      makeAxiosRejection({ url: '/seller/wallet' }, 403, { error: { code: 'PAYMENT_FORBIDDEN' } }),
      makeAxiosRejection({ url: '/seller/wallet' }, 500, { error: { code: 'INTERNAL_ERROR' } }),
      makeAxiosRejection({ url: '/seller/wallet' }, 0, null, 'ERR_NETWORK'),
    ]) {
      const evaluated = evaluateSellerFinanceSettledResults({
        walletRes: { status: 'rejected', reason },
        revenueRes: { status: 'fulfilled', value: { data: { summary: {} } } },
        ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
        payoutsRes: { status: 'fulfilled', value: { data: [] } },
        bankRes: { status: 'fulfilled', value: { id: 'shop-1', bank_summary: null } },
      });
      assert.equal(evaluated.walletNotInitialized, false);
      assert.equal(evaluated.status, 'partial');
      assert.ok(evaluated.failedSections.includes('thông tin ví'));
      assert.doesNotMatch(evaluated.errorMessage, /Ví gian hàng chưa được khởi tạo/);
    }
  });

  it('#21: maps canonical bank_summary.masked_account and preserves legacy field backward compatibility', () => {
    const canonical = normalizeBankSummary({
      bank_name: 'Vietcombank',
      masked_account: '********2198',
      verified: true,
    });
    assert.equal(canonical.bank_name, 'Vietcombank');
    assert.equal(canonical.masked_account, '********2198');
    assert.equal(canonical.account_number, '********2198');
    assert.equal(canonical.verified, true);

    const canonicalWins = normalizeBankSummary({
      bank_name: 'Vietcombank',
      masked_account: '********9999',
      account_number_masked: '********0000',
    });
    assert.equal(canonicalWins.account_number, '********9999');

    for (const [legacyField, val] of [
      ['account_number', '**** 1111'],
      ['account_number_masked', '********2222'],
      ['masked_account_number', '********3333'],
    ]) {
      const legacy = normalizeBankSummary({ bank_name: 'ACB', [legacyField]: val });
      assert.equal(legacy.account_number, val);
    }

    assert.equal(normalizeBankSummary(null), null);
    assert.equal(normalizeBankSummary({ bank_name: '   ', masked_account: '  ' }), null);
  });

  it('#21: handles APPROVED shop with bank_summary null (no fake error) and with bank_summary data', () => {
    const approvedNull = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: { data: { available_balance: 1000, pending_balance: 0 } } },
      revenueRes: { status: 'fulfilled', value: { data: { summary: {} } } },
      ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
      payoutsRes: { status: 'fulfilled', value: { data: [] } },
      bankRes: { status: 'fulfilled', value: { id: 'shop-1', kyc_status: 'APPROVED', bank_summary: null } },
    });
    assert.equal(approvedNull.status, 'success');
    assert.equal(approvedNull.bankAccount, undefined);
    assert.equal(approvedNull.bankShopKycStatus, 'APPROVED');

    const approvedWithBank = evaluateSellerFinanceSettledResults({
      walletRes: { status: 'fulfilled', value: { data: { available_balance: 1000, pending_balance: 0 } } },
      revenueRes: { status: 'fulfilled', value: { data: { summary: {} } } },
      ledgerRes: { status: 'fulfilled', value: { data: [], meta: { total: 0 } } },
      payoutsRes: { status: 'fulfilled', value: { data: [] } },
      bankRes: {
        status: 'fulfilled',
        value: {
          id: 'shop-1',
          kyc_status: 'APPROVED',
          bank_summary: { bank_name: 'Vietcombank', masked_account: '********4838', verified: true },
        },
      },
    });
    assert.equal(approvedWithBank.status, 'success');
    assert.equal(approvedWithBank.bankAccount.bank_name, 'Vietcombank');
    assert.equal(approvedWithBank.bankAccount.masked_account, '********4838');
    assert.equal(approvedWithBank.bankAccount.account_number, '********4838');
  });

  it('#21: PaymentTab keeps post-approval bank editing locked and explains missing bank_summary clearly', () => {
    const paymentTabSrc = readRepoFile(
      'apps/seller/src/features/settings/components/tabs/PaymentTab.jsx'
    );
    const financePageSrc = readRepoFile(
      'apps/seller/src/features/finance/pages/FinancePage.jsx'
    );
    const settingsPageSrc = readRepoFile(
      'apps/seller/src/features/settings/pages/SettingsPage.jsx'
    );

    assert.match(paymentTabSrc, /Chưa có thông tin ngân hàng được cung cấp/);
    assert.match(paymentTabSrc, /không thể chỉnh sửa qua luồng onboarding sau khi hồ sơ đã được duyệt/);
    assert.match(paymentTabSrc, /masked_account:\s*PropTypes\.string/);
    assert.match(settingsPageSrc, /setBankSummary\(null\)/);
    assert.match(financePageSrc, /formatWalletBalances\(/);
    assert.match(financePageSrc, /walletNotInitialized/);
  });
});
