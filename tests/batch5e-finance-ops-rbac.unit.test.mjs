import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

const storage = setupBrowserMocks();

const {
  hasFinanceOpsRole,
  canAccessAdminPath,
  getDefaultAdminPath,
  getAdminSessionKey,
  canReadSystemAuditLogs,
  canReadInventoryReconciliation,
  canManageAdminVouchers,
} = await import('../apps/admin/src/services/admin-auth.api.js');

const {
  FINANCE_OPS_FORBIDDEN_MESSAGE,
  deriveAdminFinanceViewState,
  deriveAdminFeesTaxesViewState,
  loadAdminFinanceBundle,
  loadAdminFeesAndTaxesBundle,
  runFinanceExport,
  runFinanceOpsMfaMutation,
  canRenderSettlementBatchDetailModal,
} = await import('../apps/admin/src/features/finance/utils/adminFinanceState.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (relPath) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('Batch 5E — Admin FinanceOps RBAC alignment (PR #169)', () => {
  beforeEach(() => {
    storage.clear();
  });

  afterEach(() => {
    storage.clear();
  });

  it('enforces Finance/Fees access for FINANCE_OPS and SUPER_ADMIN', () => {
    const cases = [
      { label: 'FINANCE_OPS only', user: { roles: ['FINANCE_OPS'] }, expected: true },
      { label: 'SUPER_ADMIN only', user: { roles: ['SUPER_ADMIN'] }, expected: true },
      { label: 'ADMIN only', user: { roles: ['ADMIN'] }, expected: false },
      { label: 'SUPER_ADMIN + FINANCE_OPS', user: { roles: ['SUPER_ADMIN', 'FINANCE_OPS'] }, expected: true },
      { label: 'ADMIN + FINANCE_OPS', user: { roles: ['ADMIN', 'FINANCE_OPS'] }, expected: true },
      { label: 'no roles', user: { roles: [] }, expected: false },
      { label: 'SUPER_ADMIN with MFA verified', user: { roles: ['SUPER_ADMIN'], two_factor_enabled: true }, expected: true },
      { label: 'ADMIN with FINANCE_OPS in permissions only', user: { roles: ['ADMIN'], permissions: ['FINANCE_OPS'] }, expected: false },
      { label: 'object role shape SUPER_ADMIN', user: { roles: [{ role: 'SUPER_ADMIN' }] }, expected: true },
      { label: 'object role shape FINANCE_OPS', user: { roles: [{ role: 'FINANCE_OPS' }] }, expected: true },
      { label: 'null user', user: null, expected: false },
    ];

    const financePaths = [
      '/finance',
      '/finance/',
      '/admin/finance',
      '/admin/finance?tab=recon',
      '/fees',
      '/fees/',
      '/admin/fees',
      '/admin/fees?view=tax',
    ];

    for (const tc of cases) {
      assert.equal(hasFinanceOpsRole(tc.user), tc.expected, `hasFinanceOpsRole failed for ${tc.label}`);
      for (const p of financePaths) {
        assert.equal(
          canAccessAdminPath(tc.user, p),
          tc.expected,
          `canAccessAdminPath(${tc.label}, ${p}) expected ${tc.expected}`
        );
      }
    }
  });

  it('enforces case-insensitive FINANCE_OPS matching without false positives', () => {
    const superAdmin = { roles: ['SUPER_ADMIN'] };
    const admin = { roles: ['ADMIN'] };
    const financeOps = { roles: ['FINANCE_OPS'] };
    const multiRole = { roles: ['SUPER_ADMIN', 'FINANCE_OPS'] };

    for (const p of [
      '/admin/finance',
      '/admin/Finance',
      '/admin/FINANCE',
      '/admin/fees',
      '/admin/Fees',
      '/admin/FEES',
      '/Finance/summary',
      '/FEES?view=tax',
    ]) {
      assert.equal(canAccessAdminPath(superAdmin, p), true, `SUPER_ADMIN must be allowed on ${p}`);
      assert.equal(canAccessAdminPath(admin, p), false, `ADMIN must be denied on ${p}`);
      assert.equal(canAccessAdminPath(financeOps, p), true, `FINANCE_OPS must be allowed on ${p}`);
      assert.equal(canAccessAdminPath(multiRole, p), true, `multi-role with FINANCE_OPS must be allowed on ${p}`);
    }

    assert.equal(canAccessAdminPath(superAdmin, '/admin/feedback'), true);
    assert.equal(canAccessAdminPath(superAdmin, '/admin/finance-unrelated'), true);
    assert.equal(canAccessAdminPath(superAdmin, '/admin/fees-unrelated'), true);
  });

  it('preserves existing permissions for non-Finance Admin modules and avoids redirect loops', () => {
    const superAdmin = { roles: ['SUPER_ADMIN'] };
    const admin = { roles: ['ADMIN'] };
    const financeOps = { roles: ['FINANCE_OPS'] };
    const catalogAdmin = { roles: ['CATALOG_ADMIN'] };
    const riskManager = { roles: ['RISK_MANAGER'] };
    const supportViewer = { roles: ['SUPPORT_VIEWER'] };
    const searchAdmin = { roles: ['SEARCH_ADMIN'] };

    // Dashboard
    for (const u of [superAdmin, admin, financeOps, catalogAdmin, riskManager, supportViewer, searchAdmin]) {
      assert.equal(canAccessAdminPath(u, '/admin/dashboard'), true);
      const fallback = getDefaultAdminPath(u, '/admin');
      assert.equal(canAccessAdminPath(u, fallback), true, `redirect target must be accessible for ${u.roles}`);
    }

    // Other modules unchanged
    assert.equal(canAccessAdminPath(superAdmin, '/admin/users/roles'), true);
    assert.equal(canAccessAdminPath(superAdmin, '/admin/products'), true);
    assert.equal(canAccessAdminPath(superAdmin, '/admin/orders'), true);
    assert.equal(canAccessAdminPath(superAdmin, '/admin/shops/kyc'), true);
    assert.equal(canAccessAdminPath(admin, '/admin/shops/kyc'), true);
    assert.equal(canAccessAdminPath(admin, '/admin/inventory'), true);
    assert.equal(canAccessAdminPath(financeOps, '/admin/orders'), true);
    assert.equal(canAccessAdminPath(financeOps, '/admin/inventory'), false);
    assert.equal(canAccessAdminPath(catalogAdmin, '/admin/products'), true);
    assert.equal(canReadSystemAuditLogs(superAdmin), true);
    assert.equal(canReadSystemAuditLogs(financeOps), false);
    assert.equal(canReadInventoryReconciliation(admin), true);
    assert.equal(canReadInventoryReconciliation(financeOps), false);
    assert.equal(canManageAdminVouchers(superAdmin), true);
    assert.equal(canManageAdminVouchers(admin), true);
    assert.equal(canManageAdminVouchers(financeOps), true);
  });

  it('produces distinct session keys for account switch and role change', () => {
    const keyA = getAdminSessionKey({ id: 'u-1', roles: ['FINANCE_OPS', 'SUPER_ADMIN'] });
    const keyAReordered = getAdminSessionKey({ id: 'u-1', roles: ['SUPER_ADMIN', 'FINANCE_OPS'] });
    const keyARevoked = getAdminSessionKey({ id: 'u-1', roles: ['SUPER_ADMIN'] });
    const keyB = getAdminSessionKey({ id: 'u-2', roles: ['FINANCE_OPS'] });

    assert.equal(keyA, keyAReordered);
    assert.notEqual(keyA, keyARevoked);
    assert.notEqual(keyA, keyB);
    assert.equal(getAdminSessionKey(null), '');
  });

  it('loadAdminFinanceBundle fires ZERO API calls when user lacks FINANCE_OPS', async () => {
    let calls = 0;
    const mockApi = {
      getFinanceSummary: async () => { calls += 1; return { data: {} }; },
      getPaymentReconciliation: async () => { calls += 1; return { data: [], meta: {} }; },
      getSettlements: async () => { calls += 1; return { data: [] }; },
    };

    for (const user of [
      null,
      { roles: [] },
      { roles: ['ADMIN'] },
      { roles: ['SUPPORT_VIEWER'], two_factor_enabled: true },
    ]) {
      const result = await loadAdminFinanceBundle({ user, api: mockApi, reconPage: 1 });
      assert.equal(result.status, 'forbidden');
      assert.equal(result.stale, false);
      assert.equal(result.summary, null);
      assert.deepEqual(result.reconciliation, []);
      assert.deepEqual(result.settlements, []);
      assert.equal(result.errorMessage, FINANCE_OPS_FORBIDDEN_MESSAGE);
    }

    assert.equal(calls, 0);
  });

  it('loadAdminFinanceBundle fetches all endpoints for FINANCE_OPS and drops stale responses on user switch/logout', async () => {
    const sumDef = createDeferred();
    const reconDef = createDeferred();
    const setDef = createDeferred();
    let callCount = 0;

    const mockApi = {
      getFinanceSummary: () => { callCount += 1; return sumDef.promise; },
      getPaymentReconciliation: () => { callCount += 1; return reconDef.promise; },
      getSettlements: () => { callCount += 1; return setDef.promise; },
    };

    let sessionEpoch = 0;
    const reqEpoch = sessionEpoch;
    const pending = loadAdminFinanceBundle({
      user: { id: 'fin-a', roles: ['FINANCE_OPS'] },
      api: mockApi,
      reconPage: 1,
      isStale: () => reqEpoch !== sessionEpoch,
    });

    assert.equal(callCount, 3);

    // Simulate logout or switch to another user while requests are in flight
    sessionEpoch += 1;
    sumDef.resolve({ data: { gross_amount: 999999 } });
    reconDef.resolve({ data: [{ payment_id: 'p1', match: true }], meta: { total: 1 } });
    setDef.resolve({ data: [{ id: 'batch-a', status: 'COMPLETED' }] });

    const staleResult = await pending;
    assert.equal(staleResult.stale, true);
    assert.equal(staleResult.status, 'stale');
    assert.equal(staleResult.summary, undefined);
    assert.equal(staleResult.settlements, undefined);
  });

  it('loadAdminFinanceBundle returns normalized data for SUPER_ADMIN + FINANCE_OPS multi-role user', async () => {
    const mockApi = {
      getFinanceSummary: async () => ({ data: { gross_amount: 1200000, completed_payout_amount: 800000 } }),
      getPaymentReconciliation: async () => ({
        data: [{ payment_id: 'p-1', match: true }],
        meta: { page: 1, size: 20, total: 1, total_pages: 1 },
      }),
      getSettlements: async () => ({ data: [{ id: 'set-1', status: 'COMPLETED' }] }),
    };

    const res = await loadAdminFinanceBundle({
      user: { id: 'sa-fin', roles: ['SUPER_ADMIN', 'FINANCE_OPS'] },
      api: mockApi,
      reconPage: 1,
    });

    assert.equal(res.status, 'success');
    assert.equal(res.stale, false);
    assert.equal(res.summary.gross_amount, 1200000);
    assert.equal(res.reconciliation.length, 1);
    assert.equal(res.settlements.length, 1);
  });

  it('loadAdminFeesAndTaxesBundle fires ZERO API calls without FINANCE_OPS and drops stale results', async () => {
    let calls = 0;
    const mockApi = {
      getFees: async () => { calls += 1; return { data: [] }; },
      getTaxes: async () => { calls += 1; return { data: [] }; },
    };
    const fetchCategories = async () => { calls += 1; return { data: [] }; };

    const denied = await loadAdminFeesAndTaxesBundle({
      user: { roles: ['ADMIN'] },
      api: mockApi,
      fetchCategories,
    });
    assert.equal(denied.status, 'forbidden');
    assert.deepEqual(denied.fees, []);
    assert.deepEqual(denied.taxes, []);
    assert.equal(calls, 0);

    // Multi-role allowed but invalidated mid-flight
    const feeDef = createDeferred();
    const taxDef = createDeferred();
    let epoch = 0;
    const reqEpoch = epoch;
    const inflight = loadAdminFeesAndTaxesBundle({
      user: { roles: ['ADMIN', 'FINANCE_OPS'] },
      api: {
        getFees: () => feeDef.promise,
        getTaxes: () => taxDef.promise,
      },
      fetchCategories: async () => ({ data: [{ id: 'c1', name: 'Cat' }] }),
      isStale: () => reqEpoch !== epoch,
    });

    epoch += 1;
    feeDef.resolve({ data: [{ id: 'f1' }] });
    taxDef.resolve({ data: [{ id: 't1' }] });

    const stale = await inflight;
    assert.equal(stale.stale, true);
    assert.equal(stale.fees, undefined);
    assert.equal(stale.taxes, undefined);
  });

  it('runFinanceExport forwards AbortSignal, blocks unauthorized callers, and drops stale downloads on session change', async () => {
    // 1. Unauthorized user: 0 calls
    let exportCalls = 0;
    let downloadCalls = 0;
    let openedUrls = [];
    let downloadedBlobs = [];
    const forbidden = await runFinanceExport({
      getCurrentUser: () => ({ roles: ['ADMIN'] }),
      api: {
        exportFinanceSummary: async () => { exportCalls += 1; return { data: { download_url: '/api/v1/x' } }; },
        downloadFinanceExport: async () => { downloadCalls += 1; return { blob: {} }; },
      },
      exportParams: { format: 'xlsx' },
      openExternal: (u) => openedUrls.push(u),
      downloadBlob: (b) => downloadedBlobs.push(b),
    });
    assert.equal(forbidden.status, 'forbidden');
    assert.equal(exportCalls, 0);
    assert.equal(downloadCalls, 0);
    assert.equal(openedUrls.length, 0);
    assert.equal(downloadedBlobs.length, 0);

    // 2. Abort/session change during exportFinanceSummary -> no download, no openExternal
    const expDefA = createDeferred();
    let capturedExportSignalA;
    const ctrlA = new AbortController();
    let epoch = 0;
    const epochA = epoch;
    let userNow = { id: 'fin-a', roles: ['FINANCE_OPS'] };

    const pendingA = runFinanceExport({
      getCurrentUser: () => userNow,
      api: {
        exportFinanceSummary: (_params, opts) => {
          exportCalls += 1;
          capturedExportSignalA = opts?.signal;
          return expDefA.promise;
        },
        downloadFinanceExport: async () => {
          downloadCalls += 1;
          return { blob: { size: 10 }, filename: 'a.csv' };
        },
      },
      exportParams: { format: 'csv' },
      isMock: false,
      signal: ctrlA.signal,
      isStale: () => epochA !== epoch,
      openExternal: (u) => openedUrls.push(u),
      downloadBlob: (b) => downloadedBlobs.push(b),
    });

    assert.equal(capturedExportSignalA, ctrlA.signal);
    assert.equal(exportCalls, 1);

    // Session switch / logout aborts A while B starts cleanly
    epoch += 1;
    ctrlA.abort();
    userNow = { id: 'fin-b', roles: ['FINANCE_OPS'] };

    const ctrlB = new AbortController();
    const epochB = epoch;
    let capturedDownloadSignalB;
    const pendingB = runFinanceExport({
      getCurrentUser: () => userNow,
      api: {
        exportFinanceSummary: async (_params, opts) => {
          assert.equal(opts?.signal, ctrlB.signal);
          assert.equal(opts?.signal.aborted, false);
          return { data: { download_url: '/api/v1/admin/finance/summary/exports/tok-b' } };
        },
        downloadFinanceExport: async (_url, opts) => {
          capturedDownloadSignalB = opts?.signal;
          return { blob: { size: 20 }, filename: 'b.csv' };
        },
      },
      exportParams: { format: 'csv' },
      isMock: false,
      signal: ctrlB.signal,
      isStale: () => epochB !== epoch,
      openExternal: (u) => openedUrls.push(u),
      downloadBlob: (b) => downloadedBlobs.push(b),
    });

    expDefA.resolve({ data: { download_url: '/api/v1/admin/finance/summary/exports/tok-a' } });

    const [resA, resB] = await Promise.all([pendingA, pendingB]);
    assert.equal(resA.status, 'stale');
    assert.equal(downloadCalls, 0);
    assert.equal(resB.status, 'success');
    assert.equal(resB.mode, 'blob');
    assert.equal(capturedDownloadSignalB, ctrlB.signal);
    assert.deepEqual(downloadedBlobs.map((x) => x.filename), ['b.csv']);
    assert.equal(openedUrls.length, 0);
  });

  it('runFinanceOpsMfaMutation blocks revoked users, allows valid FINANCE_OPS, and drops stale completions', async () => {
    // 1. Role revoked before callback -> 0 mutation calls
    let mutCalls = 0;
    const revoked = await runFinanceOpsMfaMutation({
      getCurrentUser: () => ({ id: 'u-1', roles: ['ADMIN'] }),
      initialSessionKey: getAdminSessionKey({ id: 'u-1', roles: ['FINANCE_OPS'] }),
      getSessionKey: getAdminSessionKey,
      execute: async () => { mutCalls += 1; return { ok: true }; },
    });
    assert.equal(revoked.status, 'forbidden');
    assert.equal(mutCalls, 0);

    // 2. Session switched before callback (even if new user has FINANCE_OPS) -> 0 mutation calls
    const switchedBefore = await runFinanceOpsMfaMutation({
      getCurrentUser: () => ({ id: 'u-2', roles: ['FINANCE_OPS'] }),
      initialSessionKey: getAdminSessionKey({ id: 'u-1', roles: ['FINANCE_OPS'] }),
      getSessionKey: getAdminSessionKey,
      execute: async () => { mutCalls += 1; return { ok: true }; },
    });
    assert.equal(switchedBefore.status, 'stale');
    assert.equal(mutCalls, 0);

    // 3. Valid FINANCE_OPS -> executes normally
    const ok = await runFinanceOpsMfaMutation({
      getCurrentUser: () => ({ id: 'u-1', roles: ['FINANCE_OPS'] }),
      initialSessionKey: getAdminSessionKey({ id: 'u-1', roles: ['FINANCE_OPS'] }),
      getSessionKey: getAdminSessionKey,
      execute: async () => { mutCalls += 1; return { refund_id: 'ref-1' }; },
    });
    assert.equal(ok.status, 'success');
    assert.deepEqual(ok.data, { refund_id: 'ref-1' });
    assert.equal(mutCalls, 1);

    // 4. Session changes while mutation promise is in flight -> returns stale, not success
    const def = createDeferred();
    let activeUser = { id: 'u-1', roles: ['FINANCE_OPS'] };
    let epoch = 0;
    const reqEpoch = epoch;
    const inflight = runFinanceOpsMfaMutation({
      getCurrentUser: () => activeUser,
      initialSessionKey: getAdminSessionKey(activeUser),
      getSessionKey: getAdminSessionKey,
      isStale: () => reqEpoch !== epoch,
      execute: () => def.promise,
    });

    epoch += 1;
    activeUser = { id: 'u-2', roles: ['ADMIN'] };
    def.resolve({ refund_id: 'ref-old' });

    const stale = await inflight;
    assert.equal(stale.status, 'stale');
  });

  it('canRenderSettlementBatchDetailModal fails closed when hasFinanceOpsRole is omitted or false', () => {
    const batchDetail = { id: 'batch-1', status: 'FAILED' };

    // 1. Omitted -> locked
    assert.equal(
      canRenderSettlementBatchDetailModal({ isOpen: true, batchDetail }),
      false
    );
    // 2. false -> locked
    assert.equal(
      canRenderSettlementBatchDetailModal({ isOpen: true, batchDetail, hasFinanceOpsRole: false }),
      false
    );
    // Truthy non-boolean -> locked
    assert.equal(
      canRenderSettlementBatchDetailModal({ isOpen: true, batchDetail, hasFinanceOpsRole: 'true' }),
      false
    );
    // 3. true with open & detail -> allowed
    assert.equal(
      canRenderSettlementBatchDetailModal({ isOpen: true, batchDetail, hasFinanceOpsRole: true }),
      true
    );
    // Closed or missing detail -> locked even when authorized
    assert.equal(
      canRenderSettlementBatchDetailModal({ isOpen: false, batchDetail, hasFinanceOpsRole: true }),
      false
    );
    assert.equal(
      canRenderSettlementBatchDetailModal({ isOpen: true, batchDetail: null, hasFinanceOpsRole: true }),
      false
    );
  });

  it('deriveAdminFinanceViewState & deriveAdminFeesTaxesViewState fail closed on missing role or session mismatch', () => {
    const keyA = getAdminSessionKey({ id: 'u-a', roles: ['FINANCE_OPS'] });
    const keyB = getAdminSessionKey({ id: 'u-b', roles: ['FINANCE_OPS'] });
    const financeBase = {
      summary: { gross_amount: 1230000 },
      reconciliation: [{ payment_id: 'p-1', match: true }],
      reconMeta: { page: 2, size: 20, total: 25, total_pages: 2, mismatch_count: 1 },
      settlements: [{ id: 'batch-1', status: 'FAILED' }],
      selectedBatchDetail: { id: 'batch-1' },
      isDetailModalOpen: true,
      isExporting: true,
      retryBatchId: 'batch-1',
      isRetryMfaOpen: true,
      isRefundModalOpen: true,
      selectedPaymentForRefund: { payment_id: 'p-1' },
      loadingSummary: true,
      loadStatus: 'success',
      loadError: '',
      dataSessionKey: keyA,
    };

    // 1. Same authorized session -> exposes data normally
    const okFinance = deriveAdminFinanceViewState({
      ...financeBase,
      currentAdmin: { id: 'u-a', roles: ['FINANCE_OPS'] },
      hasFinanceOpsRole: true,
      activeSessionKey: keyA,
    });
    assert.equal(okFinance.summary.gross_amount, 1230000);
    assert.equal(okFinance.reconciliation.length, 1);
    assert.equal(okFinance.settlements.length, 1);
    assert.equal(okFinance.isDetailModalOpen, true);
    assert.equal(okFinance.isRetryMfaOpen, true);
    assert.equal(okFinance.isRefundModalOpen, true);

    // 2. Role revoked -> hides all data, closes all modals, returns forbidden immediately
    const revokedFinance = deriveAdminFinanceViewState({
      ...financeBase,
      currentAdmin: { id: 'u-a', roles: ['SUPER_ADMIN'] },
      hasFinanceOpsRole: false,
      activeSessionKey: getAdminSessionKey({ id: 'u-a', roles: ['SUPER_ADMIN'] }),
    });
    assert.equal(revokedFinance.summary, null);
    assert.deepEqual(revokedFinance.reconciliation, []);
    assert.deepEqual(revokedFinance.settlements, []);
    assert.equal(revokedFinance.selectedBatchDetail, null);
    assert.equal(revokedFinance.isDetailModalOpen, false);
    assert.equal(revokedFinance.isExporting, false);
    assert.equal(revokedFinance.retryBatchId, null);
    assert.equal(revokedFinance.isRetryMfaOpen, false);
    assert.equal(revokedFinance.isRefundModalOpen, false);
    assert.equal(revokedFinance.loadingSummary, false);
    assert.equal(revokedFinance.loadStatus, 'forbidden');
    assert.equal(revokedFinance.loadError, FINANCE_OPS_FORBIDDEN_MESSAGE);

    // 3. Switched to another FINANCE_OPS account before clear -> hides old account's data
    const switchedFinance = deriveAdminFinanceViewState({
      ...financeBase,
      currentAdmin: { id: 'u-b', roles: ['FINANCE_OPS'] },
      hasFinanceOpsRole: true,
      activeSessionKey: keyB,
    });
    assert.equal(switchedFinance.summary, null);
    assert.deepEqual(switchedFinance.reconciliation, []);
    assert.deepEqual(switchedFinance.settlements, []);
    assert.equal(switchedFinance.isDetailModalOpen, false);
    assert.equal(switchedFinance.loadStatus, 'idle');
    assert.equal(switchedFinance.loadError, '');

    // 4. Logged out (null admin) -> hides everything with idle status
    const loggedOutFinance = deriveAdminFinanceViewState({
      ...financeBase,
      currentAdmin: null,
      hasFinanceOpsRole: false,
      activeSessionKey: '',
    });
    assert.equal(loggedOutFinance.summary, null);
    assert.equal(loggedOutFinance.loadStatus, 'idle');
    assert.equal(loggedOutFinance.loadError, '');

    // Fees & Taxes derivation
    const feesBase = {
      fees: [{ id: 'f-1' }],
      taxes: [{ id: 't-1' }],
      categories: [{ id: 'c-1', name: 'Cat' }],
      fallbackCategories: [],
      isCreateModalOpen: true,
      selectedFeeTemplate: { id: 'f-1' },
      isTaxModalOpen: true,
      selectedTax: { id: 't-1' },
      loading: true,
      loadError: '',
      dataSessionKey: keyA,
    };

    const okFees = deriveAdminFeesTaxesViewState({
      ...feesBase,
      currentAdmin: { id: 'u-a', roles: ['FINANCE_OPS'] },
      hasFinanceOpsRole: true,
      activeSessionKey: keyA,
    });
    assert.equal(okFees.fees.length, 1);
    assert.equal(okFees.taxes.length, 1);
    assert.equal(okFees.isCreateModalOpen, true);
    assert.equal(okFees.isTaxModalOpen, true);

    const revokedFees = deriveAdminFeesTaxesViewState({
      ...feesBase,
      currentAdmin: { id: 'u-a', roles: ['ADMIN'] },
      hasFinanceOpsRole: false,
      activeSessionKey: getAdminSessionKey({ id: 'u-a', roles: ['ADMIN'] }),
    });
    assert.deepEqual(revokedFees.fees, []);
    assert.deepEqual(revokedFees.taxes, []);
    assert.deepEqual(revokedFees.categories, []);
    assert.equal(revokedFees.isCreateModalOpen, false);
    assert.equal(revokedFees.selectedFeeTemplate, null);
    assert.equal(revokedFees.isTaxModalOpen, false);
    assert.equal(revokedFees.selectedTax, null);
    assert.equal(revokedFees.loading, false);
    assert.equal(revokedFees.loadError, FINANCE_OPS_FORBIDDEN_MESSAGE);

    const switchedFees = deriveAdminFeesTaxesViewState({
      ...feesBase,
      currentAdmin: { id: 'u-b', roles: ['FINANCE_OPS'] },
      hasFinanceOpsRole: true,
      activeSessionKey: keyB,
    });
    assert.deepEqual(switchedFees.fees, []);
    assert.deepEqual(switchedFees.taxes, []);
    assert.equal(switchedFees.isCreateModalOpen, false);
    assert.equal(switchedFees.isTaxModalOpen, false);
    assert.equal(switchedFees.loadError, '');
  });

  it('[source-wiring] wires route guard, sidebar, dashboard, export abort, MFA modals, and Finance tables consistently', () => {
    const sidebarSrc = read('apps/admin/src/components/layout/AdminSidebar.jsx');
    assert.match(sidebarSrc, /canAccessAdminPath\(user, candidate\)/);
    assert.match(sidebarSrc, /`\$\{basePath\}\/fees`/);
    assert.match(sidebarSrc, /`\$\{basePath\}\/finance`/);

    const layoutSrc = read('apps/admin/src/layouts/AdminLayout.jsx');
    assert.match(layoutSrc, /canAccessAdminPath\(adminUser, location\.pathname\)/);
    assert.match(layoutSrc, /<Outlet key=\{adminUserKey\} \/>/);

    const dashboardSrc = read('apps/admin/src/features/dashboard/pages/AdminDashboardPage.jsx');
    assert.match(dashboardSrc, /const canFinance = canAccessAdminPath\(currentUser, '\/finance'\);/);
    assert.match(dashboardSrc, /if \(canFinance\) \{[\s\S]*?adminFinanceApi[\s\S]*?getFinanceSummary\(\)/);
    assert.match(dashboardSrc, /linkTo=\{canFinance \? `\$\{basePath\}\/finance` : undefined\}/);
    assert.match(dashboardSrc, /\{canFinance && \(\s*<Link\s+to=\{`\$\{basePath\}\/finance`\}/);

    const hookSrc = read('apps/admin/src/features/finance/hooks/useAdminFinance.js');
    assert.doesNotMatch(hookSrc, /isMockMode\(\)\s*\|\|\s*Boolean\(/);
    assert.match(hookSrc, /loadAdminFinanceBundle\(/);
    assert.match(hookSrc, /runFinanceExport\(/);
    assert.match(hookSrc, /exportAbortRef\.current\?\.abort\(\)/);
    assert.match(hookSrc, /deriveAdminFinanceViewState\(/);
    assert.match(hookSrc, /window\.addEventListener\('auth:logout'/);
    assert.match(hookSrc, /window\.addEventListener\('auth:login'/);
    assert.match(hookSrc, /clearFinanceState/);

    const feesSrc = read('apps/admin/src/features/finance/pages/AdminFeesTaxesPage.jsx');
    assert.doesNotMatch(feesSrc, /mockMode\s*\|\|\s*Boolean\(/);
    assert.match(feesSrc, /loadAdminFeesAndTaxesBundle\(/);
    assert.match(feesSrc, /deriveAdminFeesTaxesViewState\(/);
    assert.match(feesSrc, /window\.addEventListener\('auth:logout'/);
    assert.match(feesSrc, /window\.addEventListener\('auth:login'/);
    assert.match(feesSrc, /isOpen=\{hasFinanceOpsRole && isCreateModalOpen\}/);
    assert.match(feesSrc, /isOpen=\{hasFinanceOpsRole && isTaxModalOpen\}/);

    const financePageSrc = read('apps/admin/src/features/finance/pages/AdminFinancePage.jsx');
    assert.match(
      financePageSrc,
      /<SettlementBatchDetailModal[\s\S]*?isOpen=\{hasFinanceOpsRole && isDetailModalOpen\}[\s\S]*?hasFinanceOpsRole=\{hasFinanceOpsRole\}/
    );
    assert.match(financePageSrc, /isOpen=\{hasFinanceOpsRole && isRetryMfaOpen\}/);
    assert.match(financePageSrc, /isOpen=\{hasFinanceOpsRole && isRefundModalOpen\}/);
    assert.match(financePageSrc, /disabled=\{isExporting \|\| !hasFinanceOpsRole\}/);

    for (const modalRel of [
      'apps/admin/src/features/finance/components/CreateFeeRuleModal.jsx',
      'apps/admin/src/features/finance/components/EditTaxRuleModal.jsx',
      'apps/admin/src/features/finance/components/CreateRefundModal.jsx',
    ]) {
      const modalSrc = read(modalRel);
      assert.match(modalSrc, /runFinanceOpsMfaMutation\(/, `${modalRel} must use runFinanceOpsMfaMutation`);
      assert.match(modalSrc, /!hasFinanceOpsRole\(getAdminUser\(\)\)/, `${modalRel} must guard mount`);
    }

    const detailModalSrc = read('apps/admin/src/features/finance/components/SettlementBatchDetailModal.jsx');
    assert.match(detailModalSrc, /hasFinanceOpsRole = false/);
    assert.match(detailModalSrc, /canRenderSettlementBatchDetailModal\(/);
    assert.match(detailModalSrc, /if \(!canRender\) return null;/);

    const batchTableSrc = read('apps/admin/src/features/finance/components/SettlementBatchesTable.jsx');
    assert.match(batchTableSrc, /isRetryable && batchId && hasFinanceOpsRole/);
    assert.match(batchTableSrc, /disabled=\{!batchId \|\| !hasFinanceOpsRole\}/);

    const reconTableSrc = read('apps/admin/src/features/finance/components/VnpayReconciliationTable.jsx');
    assert.match(reconTableSrc, /disabled=\{!hasFinanceOpsRole\}/);
  });
});
