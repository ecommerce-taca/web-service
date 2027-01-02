import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeFinanceSummary,
  computeRatioPercent,
  computeFinanceKpiRatios,
  aggregateSettlementAnalytics,
  summarizeFeeTaxRules,
  summarizeReconciliationMetrics,
  buildDetailedFinancialStatement,
  loadAdminFinanceDashboardBundle,
  deriveAdminFinanceDashboardViewState,
  formatBpsAsPercent,
  formatFullBatchPeriod,
  formatAxisDateLabel,
  filterSettlementsByTimeRange,
  groupSettlementsByGranularity,
  buildActionableFinanceAlerts,
} from '../apps/admin/src/features/finance/utils/financeDashboardAnalytics.js';
import { canAccessAdminPath } from '../apps/admin/src/services/admin-auth.api.js';

test('normalizeFinanceSummary maps all 9 real BE fields and derived accounting metrics', () => {
  const normalized = normalizeFinanceSummary({
    captured_amount: 100000000,
    refunded_amount: 5000000,
    gross_amount: 100000000,
    commission_amount: 5000000,
    tax_amount: 1500000,
    seller_net_amount: 93500000,
    available_balance: 20000000,
    pending_balance: 10000000,
    completed_payout_amount: 63500000,
    as_of: '2026-04-15T10:30:00Z',
  });

  assert.equal(normalized.gross_amount, 100000000);
  assert.equal(normalized.captured_amount, 100000000);
  assert.equal(normalized.refunded_amount, 5000000);
  assert.equal(normalized.commission_amount, 5000000);
  assert.equal(normalized.tax_amount, 1500000);
  assert.equal(normalized.seller_net_amount, 93500000);
  assert.equal(normalized.available_balance, 20000000);
  assert.equal(normalized.pending_balance, 10000000);
  assert.equal(normalized.completed_payout_amount, 63500000);
  assert.equal(normalized.net_captured_amount, 95000000);
  assert.equal(normalized.total_wallet_liability, 30000000);
  assert.equal(normalized.platform_retained_total, 6500000);
  assert.equal(normalized.allocation_drift, 0);
  assert.equal(normalized.as_of, '2026-04-15T10:30:00Z');
});

test('normalizeFinanceSummary preserves backwards compatibility with legacy mock keys', () => {
  const normalized = normalizeFinanceSummary({
    gmv: 50000000,
    commission_income: 2500000,
    tax_collected: 750000,
    refunded: 1000000,
    payout_volume: 30000000,
  });

  assert.equal(normalized.gross_amount, 50000000);
  assert.equal(normalized.commission_amount, 2500000);
  assert.equal(normalized.tax_amount, 750000);
  assert.equal(normalized.seller_net_amount, 46750000);
  assert.equal(normalized.completed_payout_amount, 30000000);
  assert.equal(normalized.allocation_drift, 0);
});

test('formatFullBatchPeriod and formatAxisDateLabel always show full dates without truncation', () => {
  const isoBatch = {
    period_start: '2026-08-26T00:00:00Z',
    period_end: '2026-08-27T23:59:59Z',
  };
  assert.equal(formatFullBatchPeriod(isoBatch), '26/08/2026 – 27/08/2026');
  const isoAxis = formatAxisDateLabel(isoBatch);
  assert.equal(isoAxis.top, '26/08–27/08');
  assert.equal(isoAxis.bottom, '2026');

  // Legacy mock string "26/08 – 27/08" must NEVER truncate to "26/08 – 27/0"
  const legacyBatch = { period: '26/08 – 27/08', created_at: '2026-08-28T00:00:00Z' };
  assert.equal(formatFullBatchPeriod(legacyBatch), '26/08/2026 – 27/08/2026');
  const legacyAxis = formatAxisDateLabel(legacyBatch);
  assert.equal(legacyAxis.top, '26/08–27/08');
  assert.equal(legacyAxis.bottom, '2026');
});

test('filterSettlementsByTimeRange filters accurately by DATE_RANGE, MONTH, QUARTER, and YEAR', () => {
  const batches = [
    { id: 'b-2025', period_start: '2025-12-20T00:00:00Z', period_end: '2025-12-28T23:59:59Z' },
    { id: 'b-jun', period_start: '2026-06-22T00:00:00Z', period_end: '2026-06-28T23:59:59Z' },
    { id: 'b-jul', period_start: '2026-07-20T00:00:00Z', period_end: '2026-07-25T23:59:59Z' },
    { id: 'b-aug', period_start: '2026-08-18T00:00:00Z', period_end: '2026-08-20T23:59:59Z' },
  ];

  assert.equal(filterSettlementsByTimeRange(batches, { mode: 'YEAR', year: 2025 }).items.length, 1);
  assert.equal(filterSettlementsByTimeRange(batches, { mode: 'YEAR', year: 2026 }).items.length, 3);
  assert.equal(
    filterSettlementsByTimeRange(batches, { mode: 'QUARTER', year: 2026, quarter: 3 }).items.length,
    2
  );
  assert.equal(
    filterSettlementsByTimeRange(batches, { mode: 'MONTH', year: 2026, month: 8 }).items[0].id,
    'b-aug'
  );
  assert.equal(
    filterSettlementsByTimeRange(batches, {
      mode: 'DATE_RANGE',
      fromDate: '2026-07-01',
      toDate: '2026-07-31',
    }).items[0].id,
    'b-jul'
  );
});

test('groupSettlementsByGranularity aggregates by MONTH and YEAR with growth delta', () => {
  const agg = aggregateSettlementAnalytics([
    {
      id: 'b1',
      period_start: '2026-07-10T00:00:00Z',
      period_end: '2026-07-15T23:59:59Z',
      status: 'COMPLETED',
      shop_count: 10,
      total_gross: 100000000,
      total_commission: 5000000,
      total_tax: 1000000,
      total_net: 94000000,
      total_released: 94000000,
      total_held: 0,
    },
    {
      id: 'b2',
      period_start: '2026-08-05T00:00:00Z',
      period_end: '2026-08-10T23:59:59Z',
      status: 'COMPLETED',
      shop_count: 12,
      total_gross: 80000000,
      total_commission: 4000000,
      total_tax: 800000,
      total_net: 75200000,
      total_released: 75200000,
      total_held: 0,
    },
    {
      id: 'b3',
      period_start: '2026-08-20T00:00:00Z',
      period_end: '2026-08-25T23:59:59Z',
      status: 'FAILED',
      shop_count: 8,
      total_gross: 70000000,
      total_commission: 3500000,
      total_tax: 700000,
      total_net: 65800000,
      total_released: 0,
      total_held: 65800000,
    },
  ]);

  const byMonth = groupSettlementsByGranularity(agg.chronological, 'MONTH');
  assert.equal(byMonth.length, 2);
  assert.equal(byMonth[0].label, 'Tháng 07/2026');
  assert.equal(byMonth[1].label, 'Tháng 08/2026');
  assert.equal(byMonth[1].gross, 150000000);
  assert.equal(byMonth[1].batchCount, 2);
  assert.equal(byMonth[1].failedCount, 1);
  assert.equal(byMonth[1].gmvDeltaPct, 50);

  const byYear = groupSettlementsByGranularity(agg.chronological, 'YEAR');
  assert.equal(byYear.length, 1);
  assert.equal(byYear[0].label, 'Năm 2026');
  assert.equal(byYear[0].gross, 250000000);
});

test('computeFinanceKpiRatios calculates accurate percentages and guards zero denominators', () => {
  assert.equal(computeRatioPercent(50, 0), null);
  assert.equal(formatBpsAsPercent(500), '5,00%');

  const summary = normalizeFinanceSummary({
    captured_amount: 200000000,
    refunded_amount: 10000000,
    gross_amount: 200000000,
    commission_amount: 10000000,
    tax_amount: 3000000,
    seller_net_amount: 187000000,
    available_balance: 30000000,
    pending_balance: 10000000,
    completed_payout_amount: 93500000,
  });

  const ratios = computeFinanceKpiRatios(summary);
  assert.equal(ratios.effectiveCommissionRate, 5);
  assert.equal(ratios.effectiveTaxRate, 1.5);
  assert.equal(ratios.sellerShareRate, 93.5);
  assert.equal(ratios.refundRate, 5);
  assert.equal(ratios.payoutCoverageRate, 50);
  assert.equal(ratios.pendingEscrowShare, 25);
});

test('summarizeFeeTaxRules resolves category names and separates active vs scheduled rules', () => {
  const nowMs = Date.parse('2026-04-15T00:00:00Z');
  const res = summarizeFeeTaxRules({
    nowMs,
    categories: [{ id: 'cat-phone', name: 'Điện thoại' }],
    fees: [
      { id: 'f1', scope: 'PLATFORM', rate_bps: 500, effective_from: '2026-01-01T00:00:00Z' },
      { id: 'f2', scope: 'CATEGORY', category_id: 'cat-phone', rate_bps: 350, effective_from: '2026-02-01T00:00:00Z' },
      { id: 'f3', scope: 'PLATFORM', rate_bps: 600, effective_from: '2026-06-01T00:00:00Z' },
    ],
    taxes: [
      { id: 't1', scope: 'PLATFORM', rate_bps: 150, effective_from: '2026-01-01T00:00:00Z' },
    ],
  });

  assert.equal(res.activePlatformFee.id, 'f1');
  assert.equal(res.activeCategoryFees.length, 1);
  assert.equal(res.activeCategoryFees[0].category_name, 'Điện thoại');
  assert.equal(res.scheduledFees.length, 1);
  assert.equal(res.scheduledFees[0].id, 'f3');
  assert.equal(res.activePlatformTax.rate_bps, 150);
});

test('buildDetailedFinancialStatement contains zero raw API paths and clear Vietnamese accounting copy', () => {
  const recon = summarizeReconciliationMetrics(
    [
      { payment_id: 'p1', amount: 1000000, match: true, local_status: 'CAPTURED' },
      { payment_id: 'p2', amount: 500000, match: false, local_status: 'PROCESSING' },
    ],
    { total: 10, mismatch_count: 1, page: 1, size: 20, total_pages: 1 }
  );
  const summary = normalizeFinanceSummary({
    gross_amount: 10000000,
    captured_amount: 10000000,
    refunded_amount: 500000,
    commission_amount: 500000,
    tax_amount: 150000,
    seller_net_amount: 9350000,
    available_balance: 2000000,
    pending_balance: 1000000,
    completed_payout_amount: 6350000,
  });
  const agg = aggregateSettlementAnalytics([]);
  const sections = buildDetailedFinancialStatement(summary, agg, recon, 'Tháng 08/2026');
  assert.equal(sections.length, 4);

  const serialized = JSON.stringify(sections);
  assert.equal(/GET \/admin\//i.test(serialized), false);
  assert.equal(/meta\.mismatch_count/i.test(serialized), false);
  assert.equal(/sum\(total_/i.test(serialized), false);
});

test('buildActionableFinanceAlerts surfaces failed settlements, VNPAY mismatches and scheduled rules', () => {
  const agg = aggregateSettlementAnalytics([
    {
      id: 'SET-ERR-1',
      period_start: '2026-08-10T00:00:00Z',
      period_end: '2026-08-12T23:59:59Z',
      status: 'FAILED',
      shop_count: 50,
      total_gross: 10000000,
      total_commission: 500000,
      total_tax: 100000,
      total_net: 9400000,
      total_released: 0,
      total_held: 9400000,
    },
  ]);
  const recon = summarizeReconciliationMetrics(
    [{ payment_id: 'p2', amount: 4850000, match: false, local_status: 'PROCESSING' }],
    { total: 5, mismatch_count: 1 }
  );
  const rules = summarizeFeeTaxRules({
    nowMs: Date.parse('2026-08-01T00:00:00Z'),
    fees: [{ id: 'f-next', scope: 'PLATFORM', rate_bps: 550, effective_from: '2027-01-01T00:00:00Z' }],
    taxes: [],
  });

  const alerts = buildActionableFinanceAlerts({
    summary: normalizeFinanceSummary({ gross_amount: 100, commission_amount: 5, tax_amount: 1, seller_net_amount: 94 }),
    settlementAnalytics: agg,
    reconMetrics: recon,
    feeTaxSummary: rules,
  });

  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].id, 'settlement-issues');
  assert.equal(alerts[0].batchId, 'SET-ERR-1');
  assert.equal(alerts[1].id, 'vnpay-mismatch');
  assert.equal(alerts[2].id, 'upcoming-fee-tax');
  assert.match(alerts[2].detail, /01\/01\/2027/);
});

test('loadAdminFinanceDashboardBundle is strictly fail-closed without FINANCE_OPS or SUPER_ADMIN', async () => {
  let apiCalls = 0;
  const mockApi = {
    getFinanceSummary: async () => { apiCalls += 1; return {}; },
    getSettlements: async () => { apiCalls += 1; return []; },
    getPaymentReconciliation: async () => { apiCalls += 1; return []; },
    getFees: async () => { apiCalls += 1; return []; },
    getTaxes: async () => { apiCalls += 1; return []; },
  };

  for (const user of [
    null,
    { id: 'u1', roles: ['ADMIN'] },
    { id: 'u2', roles: ['SUPPORT_VIEWER', 'CATALOG_ADMIN'] },
  ]) {
    const result = await loadAdminFinanceDashboardBundle({
      user,
      api: mockApi,
    });
    assert.equal(result.status, 'forbidden');
    assert.equal(result.summary, null);
  }

  assert.equal(apiCalls, 0);
});

test('loadAdminFinanceDashboardBundle reports partial status when one stream fails', async () => {
  const result = await loadAdminFinanceDashboardBundle({
    user: { id: 'fin-1', roles: ['FINANCE_OPS'] },
    api: {
      getFinanceSummary: async () => ({
        data: { gross_amount: 1000000, commission_amount: 50000, tax_amount: 15000, seller_net_amount: 935000 },
      }),
      getSettlements: async () => ({ data: [] }),
      getPaymentReconciliation: async () => { throw new Error('503'); },
      getFees: async () => ({ data: [] }),
      getTaxes: async () => ({ data: [] }),
    },
  });

  assert.equal(result.status, 'partial');
  assert.equal(result.sectionHealth.summary, true);
  assert.equal(result.sectionHealth.reconciliation, false);
  assert.match(result.errorMessage, /đối soát VNPAY/i);
});

test('deriveAdminFinanceDashboardViewState clears data on session mismatch or missing FINANCE_OPS', () => {
  const state = deriveAdminFinanceDashboardViewState({
    currentAdmin: { id: 'u2', roles: ['FINANCE_OPS'] },
    hasFinanceOpsRole: true,
    dataSessionKey: 'u1::FINANCE_OPS',
    activeSessionKey: 'u2::FINANCE_OPS',
    summary: { gross_amount: 999 },
    settlements: [{ id: 'b1' }],
    reconciliation: [{ payment_id: 'p1' }],
    reconciliationMeta: { total: 1 },
    fees: [{ id: 'f1' }],
    taxes: [{ id: 't1' }],
    categories: [],
    sectionHealth: { summary: true },
    loading: false,
    loadStatus: 'success',
    loadError: '',
    isExporting: false,
    selectedBatchDetail: { id: 'b1' },
    isDetailModalOpen: true,
  });

  assert.equal(state.summary, null);
  assert.deepEqual(state.settlements, []);
  assert.equal(state.isDetailModalOpen, false);
});

test('canAccessAdminPath enforces FINANCE_OPS or SUPER_ADMIN on /admin/finance/dashboard', () => {
  const adminOnly = { id: 'ad', roles: ['ADMIN'] };
  const superAdmin = { id: 'sa', roles: ['SUPER_ADMIN'] };
  const financeOps = { id: 'fo', roles: ['FINANCE_OPS'] };

  assert.equal(canAccessAdminPath(adminOnly, '/admin/finance/dashboard'), false);
  assert.equal(canAccessAdminPath(adminOnly, '/finance/dashboard'), false);
  assert.equal(canAccessAdminPath(superAdmin, '/admin/finance/dashboard'), true);
  assert.equal(canAccessAdminPath(superAdmin, '/finance/dashboard'), true);
  assert.equal(canAccessAdminPath(financeOps, '/admin/finance/dashboard'), true);
  assert.equal(canAccessAdminPath(financeOps, '/finance/dashboard'), true);
  assert.equal(canAccessAdminPath(superAdmin, '/admin/finance-unrelated'), true);
});
