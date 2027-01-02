import { useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import {
  FileSpreadsheet,
  CalendarRange,
  Percent,
  ShieldCheck,
  Search,
  ArrowUpDown,
  Eye,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrencyVnd } from '../../../../../../shared/utils/format';
import { SETTLEMENT_STATUS_META } from '../utils/adminFinanceState';
import {
  formatDateTimeVi,
  formatDateVi,
  formatPercentVi,
} from '../utils/financeDashboardAnalytics';
import { VERSION_STATUS_META } from '../utils/feeTaxVersioning';

const TABS = [
  { id: 'statement', label: 'Sổ tổng hợp chỉ tiêu', icon: FileSpreadsheet },
  { id: 'settlements', label: 'Chi tiết theo kỳ quyết toán', icon: CalendarRange },
  { id: 'rules', label: 'Biểu phí & Thuế áp dụng', icon: Percent },
  { id: 'reconciliation', label: 'Đối soát VNPAY', icon: ShieldCheck },
];

const TONE_AMOUNT_CLASS = {
  default: 'text-slate-900',
  blue: 'text-[#0A68FF]',
  emerald: 'text-emerald-700',
  amber: 'text-amber-700',
  rose: 'text-rose-700',
};

const formatMoneyOrDash = (val) => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return formatCurrencyVnd(val);
};

export default function FinanceDashboardTables({
  statementSections = [],
  settlementAnalytics,
  feeTaxSummary,
  reconciliation = [],
  reconMetrics,
  periodLabel = 'Tất cả thời gian',
  loading = false,
  basePath = '/admin',
  onViewBatchDetail,
  onResetTimeFilter,
}) {
  const [activeTab, setActiveTab] = useState('statement');
  const tabRefs = useRef({});

  // Settlement tab controls
  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatus, setBatchStatus] = useState('ALL');
  const [batchSort, setBatchSort] = useState({ key: 'period', dir: 'desc' });

  // Rules tab controls
  const [ruleType, setRuleType] = useState('ALL');
  const [ruleStatus, setRuleStatus] = useState('ACTIVE');

  // Recon tab controls
  const [reconFilter, setReconFilter] = useState('ALL');

  const handleTabKeyDown = (e, index) => {
    let nextIndex = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    if (e.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') nextIndex = 0;
    if (e.key === 'End') nextIndex = TABS.length - 1;
    if (nextIndex !== null) {
      e.preventDefault();
      const nextId = TABS[nextIndex].id;
      setActiveTab(nextId);
      tabRefs.current[nextId]?.focus();
    }
  };

  const toggleSort = (key) => {
    setBatchSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: 'desc' }
    );
  };

  const filteredBatches = useMemo(() => {
    const list = Array.isArray(settlementAnalytics?.chronological)
      ? [...settlementAnalytics.chronological]
      : [];
    const q = batchSearch.trim().toLowerCase();
    const filtered = list.filter((b) => {
      if (batchStatus !== 'ALL' && b.status !== batchStatus) return false;
      if (q) {
        const hay = `${b.id} ${b.label} ${b.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const factor = batchSort.dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      if (batchSort.key === 'period') {
        return ((a.sortTs || 0) - (b.sortTs || 0)) * factor;
      }
      return ((Number(a[batchSort.key]) || 0) - (Number(b[batchSort.key]) || 0)) * factor;
    });
    return filtered;
  }, [settlementAnalytics, batchSearch, batchStatus, batchSort]);

  const filteredBatchTotals = useMemo(
    () =>
      filteredBatches.reduce(
        (acc, b) => {
          acc.shopCount += Number(b.shopCount ?? 0) || 0;
          acc.gross += Number(b.gross ?? 0) || 0;
          acc.commission += Number(b.commission ?? 0) || 0;
          acc.tax += Number(b.tax ?? 0) || 0;
          acc.net += Number(b.net ?? 0) || 0;
          acc.released += Number(b.released ?? 0) || 0;
          acc.held += Number(b.held ?? 0) || 0;
          return acc;
        },
        { shopCount: 0, gross: 0, commission: 0, tax: 0, net: 0, released: 0, held: 0 }
      ),
    [filteredBatches]
  );

  const combinedRules = useMemo(() => {
    const feeRows = (feeTaxSummary?.feeRules || []).map((r) => ({
      ...r,
      rule_kind: 'FEE',
      rule_kind_label: 'Hoa hồng sàn',
    }));
    const taxRows = (feeTaxSummary?.taxRules || []).map((r) => ({
      ...r,
      rule_kind: 'TAX',
      rule_kind_label: 'Thuế GTGT',
    }));
    return [...feeRows, ...taxRows].filter((r) => {
      if (ruleType !== 'ALL' && r.rule_kind !== ruleType) return false;
      if (ruleStatus !== 'ALL' && r.version_status !== ruleStatus) return false;
      return true;
    });
  }, [feeTaxSummary, ruleType, ruleStatus]);

  const filteredRecon = useMemo(() => {
    const rows = Array.isArray(reconciliation) ? reconciliation : [];
    return rows.filter((r) => {
      if (reconFilter === 'MISMATCH') return !r.match;
      if (reconFilter === 'MATCHED') return Boolean(r.match);
      return true;
    });
  }, [reconciliation, reconFilter]);

  const tabCounts = {
    settlements: settlementAnalytics?.totals?.batchCount ?? 0,
    rules:
      (feeTaxSummary?.feeRules?.filter((r) => r.version_status === 'ACTIVE').length || 0) +
      (feeTaxSummary?.taxRules?.filter((r) => r.version_status === 'ACTIVE').length || 0),
    reconciliation: reconMetrics?.pageMismatchCount ?? 0,
  };

  return (
    <section
      aria-labelledby="finance-ledger-tabs-heading"
      className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden"
    >
      {/* Header + WAI-ARIA Tablist */}
      <div className="px-5 pt-4 border-b border-slate-200 bg-slate-50/60">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <h2
              id="finance-ledger-tabs-heading"
              className="text-[15px] font-bold text-slate-900 tracking-tight"
            >
              Sổ cái chi tiết &amp; Báo cáo quản trị tài chính
            </h2>
            <p className="text-[12px] text-slate-500">
              Tra cứu đầy đủ từng khoản mục kế toán, kỳ quyết toán theo ngày/tháng/năm, biểu phí/thuế hiện hành và đối soát VNPAY
            </p>
          </div>
          <span className="text-[11px] font-bold text-slate-600 bg-white border border-slate-200 rounded-xl px-3 py-1 self-start sm:self-center">
            Kỳ lọc: {periodLabel}
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Phân mục thống kê tài chính chi tiết"
          className="flex items-center gap-1 overflow-x-auto -mb-px"
        >
          {TABS.map((tab, index) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`finance-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`finance-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`px-3.5 py-2.5 text-[12px] font-bold inline-flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A68FF] focus-visible:ring-inset ${
                  selected
                    ? 'border-[#0A68FF] text-[#0A68FF] bg-white rounded-t-xl'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70 rounded-t-xl'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.id === 'settlements' && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 tabular-nums">
                    {tabCounts.settlements}
                  </span>
                )}
                {tab.id === 'rules' && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 tabular-nums">
                    {tabCounts.rules}
                  </span>
                )}
                {tab.id === 'reconciliation' && tabCounts.reconciliation > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 tabular-nums">
                    {tabCounts.reconciliation} lệch
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: DETAILED FINANCIAL STATEMENT (Clean Vietnamese accounting copy — zero API paths) */}
      {activeTab === 'statement' && (
        <div
          id="finance-panel-statement"
          role="tabpanel"
          aria-labelledby="finance-tab-statement"
          className="p-5"
        >
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : statementSections.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-slate-500">
              Chưa có số liệu tổng hợp tài chính để hiển thị.
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="finance-tab-statement"
              className="overflow-x-auto max-h-[560px] border border-slate-200 rounded-xl"
            >
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="py-3 px-4 w-[38%]">Chỉ tiêu tài chính</th>
                    <th scope="col" className="py-3 px-4 text-right w-[18%]">Giá trị (VNĐ)</th>
                    <th scope="col" className="py-3 px-4 text-right w-[14%]">Tỷ trọng / Tỷ lệ</th>
                    <th scope="col" className="py-3 px-4 w-[30%]">Diễn giải nghiệp vụ &amp; Công thức</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {statementSections.map((group) => (
                    <FragmentSection key={group.section} group={group} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SETTLEMENT BATCHES BREAKDOWN */}
      {activeTab === 'settlements' && (
        <div
          id="finance-panel-settlements"
          role="tabpanel"
          aria-labelledby="finance-tab-settlements"
          className="p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={batchSearch}
                  onChange={(e) => setBatchSearch(e.target.value)}
                  placeholder="Tìm mã đợt hoặc ngày/tháng/năm..."
                  aria-label="Tìm kiếm đợt quyết toán"
                  className="pl-8 pr-3 py-1.5 w-64 text-[12px] bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A68FF]/20 focus:border-[#0A68FF]"
                />
              </div>
              <select
                value={batchStatus}
                onChange={(e) => setBatchStatus(e.target.value)}
                aria-label="Lọc trạng thái đợt quyết toán"
                className="px-3 py-1.5 text-[12px] font-semibold bg-white border border-slate-200 rounded-xl text-slate-700"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="COMPLETED">Đã quyết toán</option>
                <option value="PARTIALLY_COMPLETED">Hoàn tất một phần</option>
                <option value="PROCESSING">Đang xử lý</option>
                <option value="FAILED">Thất bại</option>
              </select>
            </div>
            <Link
              to={`${basePath}/finance`}
              className="text-[12px] font-bold text-[#0A68FF] hover:underline inline-flex items-center gap-1"
            >
              <span>Đi tới trang xử lý quyết toán</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {filteredBatches.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl space-y-2">
              <p className="text-[13px] font-semibold text-slate-600">
                Không tìm thấy kỳ quyết toán nào trong phạm vi lọc hiện tại.
              </p>
              {onResetTimeFilter && periodLabel !== 'Tất cả thời gian' && (
                <button
                  type="button"
                  onClick={onResetTimeFilter}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[12px] font-bold cursor-pointer"
                >
                  Xem tất cả thời gian
                </button>
              )}
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="finance-tab-settlements"
              className="overflow-x-auto max-h-[500px] border border-slate-200 rounded-xl"
            >
              <table className="w-full text-left border-collapse min-w-[1000px]">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="py-3 px-3.5">
                      <SortHeader label="Kỳ quyết toán (Ngày/Tháng/Năm)" active={batchSort.key === 'period'} onClick={() => toggleSort('period')} />
                    </th>
                    <th scope="col" className="py-3 px-3">Trạng thái</th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="Shop" align="right" active={batchSort.key === 'shopCount'} onClick={() => toggleSort('shopCount')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="GMV (Gross)" align="right" active={batchSort.key === 'gross'} onClick={() => toggleSort('gross')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="Hoa hồng" align="right" active={batchSort.key === 'commission'} onClick={() => toggleSort('commission')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="Thuế GTGT" align="right" active={batchSort.key === 'tax'} onClick={() => toggleSort('tax')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="Thực chi (Net)" align="right" active={batchSort.key === 'net'} onClick={() => toggleSort('net')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="Đã giải ngân" align="right" active={batchSort.key === 'released'} onClick={() => toggleSort('released')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">
                      <SortHeader label="Tạm giữ" align="right" active={batchSort.key === 'held'} onClick={() => toggleSort('held')} />
                    </th>
                    <th scope="col" className="py-3 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[12px] tabular-nums">
                  {filteredBatches.map((batch) => {
                    const badge = SETTLEMENT_STATUS_META[batch.status] || {
                      label: batch.status || '—',
                      className: 'bg-slate-100 text-slate-700 border border-slate-200',
                    };
                    return (
                      <tr key={batch.id} className="hover:bg-slate-50/90 transition-colors">
                        <th scope="row" className="py-3 px-3.5 font-semibold text-slate-900">
                          <div>{batch.label}</div>
                          <div className="text-[10px] font-mono text-slate-400 font-normal">
                            Mã đợt: {batch.id}
                          </div>
                        </th>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-slate-700">
                          {batch.shopCount.toLocaleString('vi-VN')}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-slate-900">
                          {formatCurrencyVnd(batch.gross)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-indigo-700">
                          {formatCurrencyVnd(batch.commission)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-amber-700">
                          {formatCurrencyVnd(batch.tax)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-[#0A68FF]">
                          {formatCurrencyVnd(batch.net)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-emerald-700">
                          {formatCurrencyVnd(batch.released)}
                        </td>
                        <td className={`py-3 px-3 text-right font-semibold ${batch.held > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                          {formatCurrencyVnd(batch.held)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onViewBatchDetail?.(batch.id)}
                            className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            <span>Chi tiết</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 text-[12px] font-extrabold tabular-nums text-slate-900">
                  <tr>
                    <td className="py-3 px-3.5" colSpan={2}>
                      Tổng cộng ({filteredBatches.length} kỳ)
                    </td>
                    <td className="py-3 px-3 text-right">{filteredBatchTotals.shopCount.toLocaleString('vi-VN')}</td>
                    <td className="py-3 px-3 text-right">{formatCurrencyVnd(filteredBatchTotals.gross)}</td>
                    <td className="py-3 px-3 text-right text-indigo-700">{formatCurrencyVnd(filteredBatchTotals.commission)}</td>
                    <td className="py-3 px-3 text-right text-amber-700">{formatCurrencyVnd(filteredBatchTotals.tax)}</td>
                    <td className="py-3 px-3 text-right text-[#0A68FF]">{formatCurrencyVnd(filteredBatchTotals.net)}</td>
                    <td className="py-3 px-3 text-right text-emerald-700">{formatCurrencyVnd(filteredBatchTotals.released)}</td>
                    <td className="py-3 px-3 text-right text-rose-700">{formatCurrencyVnd(filteredBatchTotals.held)}</td>
                    <td className="py-3 px-3" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ACTIVE & SCHEDULED FEE / TAX RULES */}
      {activeTab === 'rules' && (
        <div
          id="finance-panel-rules"
          role="tabpanel"
          aria-labelledby="finance-tab-rules"
          className="p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value)}
                aria-label="Lọc loại quy tắc phí hoặc thuế"
                className="px-3 py-1.5 text-[12px] font-semibold bg-white border border-slate-200 rounded-xl text-slate-700"
              >
                <option value="ALL">Cả Phí hoa hồng &amp; Thuế GTGT</option>
                <option value="FEE">Chỉ Phí hoa hồng sàn</option>
                <option value="TAX">Chỉ Thuế GTGT khấu trừ</option>
              </select>
              <select
                value={ruleStatus}
                onChange={(e) => setRuleStatus(e.target.value)}
                aria-label="Lọc trạng thái hiệu lực quy tắc"
                className="px-3 py-1.5 text-[12px] font-semibold bg-white border border-slate-200 rounded-xl text-slate-700"
              >
                <option value="ACTIVE">Đang áp dụng</option>
                <option value="SCHEDULED">Sắp áp dụng</option>
                <option value="SUPERSEDED">Đã thay thế</option>
                <option value="ALL">Tất cả phiên bản</option>
              </select>
            </div>
            <Link
              to={`${basePath}/fees`}
              className="text-[12px] font-bold text-[#0A68FF] hover:underline inline-flex items-center gap-1"
            >
              <span>Quản lý &amp; cập nhật biểu phí/thuế</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {combinedRules.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl text-[13px] text-slate-500">
              Không có quy tắc phí hoặc thuế nào ở trạng thái đã chọn.
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="finance-tab-rules"
              className="overflow-x-auto max-h-[480px] border border-slate-200 rounded-xl"
            >
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="py-3 px-4">Loại cấu hình</th>
                    <th scope="col" className="py-3 px-4">Phạm vi áp dụng</th>
                    <th scope="col" className="py-3 px-4 text-right">Mức thu (%)</th>
                    <th scope="col" className="py-3 px-4">Hiệu lực từ ngày</th>
                    <th scope="col" className="py-3 px-4">Ghi chú áp dụng</th>
                    <th scope="col" className="py-3 px-4">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[12px] tabular-nums">
                  {combinedRules.map((rule) => {
                    const statusMeta = VERSION_STATUS_META[rule.version_status] || {
                      label: rule.version_status || '—',
                      className: 'bg-slate-100 text-slate-600 border border-slate-200',
                    };
                    return (
                      <tr key={`${rule.rule_kind}-${rule.id}`} className="hover:bg-slate-50/90">
                        <th scope="row" className="py-3 px-4 font-bold text-slate-900">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                              rule.rule_kind === 'FEE'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {rule.rule_kind_label}
                          </span>
                        </th>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">{rule.category_name}</div>
                          <div className="text-[10px] text-slate-400">
                            {rule.scope === 'CATEGORY' ? 'Ghi đè theo ngành hàng' : 'Mặc định toàn sàn'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                          {rule.rate_percent_label}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-700 whitespace-nowrap">
                          {formatDateVi(rule.effective_from)}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-600 max-w-[240px]">
                          {rule.note || '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: VNPAY RECONCILIATION SNAPSHOT */}
      {activeTab === 'reconciliation' && (
        <div
          id="finance-panel-reconciliation"
          role="tabpanel"
          aria-labelledby="finance-tab-reconciliation"
          className="p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'ALL', label: `Tất cả (${reconciliation.length})` },
                { key: 'MISMATCH', label: `Lệch (${reconMetrics?.pageMismatchCount ?? 0})` },
                { key: 'MATCHED', label: `Đã khớp (${reconMetrics?.pageMatchedCount ?? 0})` },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setReconFilter(opt.key)}
                  className={`px-3 py-1.5 rounded-xl text-[12px] font-bold cursor-pointer transition-colors ${
                    reconFilter === opt.key
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <Link
              to={`${basePath}/finance`}
              className="text-[12px] font-bold text-[#0A68FF] hover:underline inline-flex items-center gap-1"
            >
              <span>Mở đối soát đầy đủ &amp; tạo hoàn tiền</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {filteredRecon.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl text-[13px] text-slate-500">
              {reconFilter === 'MISMATCH'
                ? 'Không có giao dịch lệch đối soát nào trong phạm vi đang xem.'
                : 'Không có bản ghi đối soát VNPAY trong khoảng thời gian đã chọn.'}
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="finance-tab-reconciliation"
              className="overflow-x-auto max-h-[480px] border border-slate-200 rounded-xl"
            >
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="py-3 px-4">Mã giao dịch</th>
                    <th scope="col" className="py-3 px-4">Thời điểm đối soát</th>
                    <th scope="col" className="py-3 px-4">Cổng</th>
                    <th scope="col" className="py-3 px-4 text-right">Số tiền</th>
                    <th scope="col" className="py-3 px-4">Hệ thống Taca</th>
                    <th scope="col" className="py-3 px-4">Cổng VNPAY</th>
                    <th scope="col" className="py-3 px-4">Kết quả</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[12px] tabular-nums">
                  {filteredRecon.map((row, idx) => (
                    <tr
                      key={row.payment_id || `recon-${idx}`}
                      className={row.match ? 'hover:bg-slate-50/80' : 'bg-rose-50/40 hover:bg-rose-50/70'}
                    >
                      <th scope="row" className="py-3 px-4 font-mono font-semibold text-slate-800">
                        {row.payment_id || '—'}
                      </th>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {formatDateTimeVi(row.checked_at || row.created_at)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-600">
                        {row.provider || 'VNPAY'}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900">
                        {formatMoneyOrDash(row.amount)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700">
                        {row.local_status || '—'}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700">
                        {row.provider_status || '—'}
                      </td>
                      <td className="py-3 px-4">
                        {row.match ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Khớp hoàn toàn
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            Lệch trạng thái
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function FragmentSection({ group }) {
  return (
    <>
      <tr className="bg-slate-50/90">
        <td
          colSpan={4}
          className="py-2.5 px-4 text-[11px] font-extrabold uppercase tracking-wider text-slate-700 border-y border-slate-200/80"
        >
          {group.section}
        </td>
      </tr>
      {group.rows.map((row) => (
        <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
          <th scope="row" className="py-3 px-4 font-semibold text-slate-800">
            {row.label}
          </th>
          <td
            className={`py-3 px-4 text-right font-extrabold tabular-nums ${
              TONE_AMOUNT_CLASS[row.tone] || TONE_AMOUNT_CLASS.default
            }`}
          >
            {formatMoneyOrDash(row.amount)}
          </td>
          <td className="py-3 px-4 text-right font-bold text-slate-700 tabular-nums">
            {formatPercentVi(row.ratio)}
          </td>
          <td className="py-3 px-4 text-[12px] text-slate-600 leading-snug">
            <div className="font-semibold text-slate-700">{row.ratioBase}</div>
            {row.description && (
              <div className="text-[11px] text-slate-500 mt-0.5">{row.description}</div>
            )}
          </td>
        </tr>
      ))}
    </>
  );
}

FragmentSection.propTypes = {
  group: PropTypes.shape({
    section: PropTypes.string.isRequired,
    rows: PropTypes.arrayOf(
      PropTypes.shape({
        id: PropTypes.string.isRequired,
        label: PropTypes.string.isRequired,
        amount: PropTypes.number,
        ratio: PropTypes.number,
        ratioBase: PropTypes.string,
        description: PropTypes.string,
        tone: PropTypes.string,
      })
    ).isRequired,
  }).isRequired,
};

function SortHeader({ label, active, onClick, align = 'left' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 font-bold uppercase tracking-wider cursor-pointer hover:text-slate-900 ${
        align === 'right' ? 'justify-end ml-auto' : ''
      } ${active ? 'text-[#0A68FF]' : 'text-slate-500'}`}
    >
      <span>{label}</span>
      <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
    </button>
  );
}

SortHeader.propTypes = {
  label: PropTypes.string.isRequired,
  active: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
  align: PropTypes.oneOf(['left', 'right']),
};

FinanceDashboardTables.propTypes = {
  statementSections: PropTypes.arrayOf(PropTypes.object),
  settlementAnalytics: PropTypes.shape({
    totals: PropTypes.object,
    chronological: PropTypes.array,
  }),
  feeTaxSummary: PropTypes.shape({
    feeRules: PropTypes.array,
    taxRules: PropTypes.array,
  }),
  reconciliation: PropTypes.arrayOf(PropTypes.object),
  reconMetrics: PropTypes.shape({
    totalMismatchCount: PropTypes.number,
    pageMismatchCount: PropTypes.number,
    pageMatchedCount: PropTypes.number,
  }),
  periodLabel: PropTypes.string,
  loading: PropTypes.bool,
  basePath: PropTypes.string,
  onViewBatchDetail: PropTypes.func,
  onResetTimeFilter: PropTypes.func,
};
