import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  BarChart3,
  PieChart,
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
  ExternalLink,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { formatCurrencyVnd, parseOptionalFiniteNumber } from '../../../../../../shared/utils/format';
import { SETTLEMENT_STATUS_META } from '../utils/adminFinanceState';
import { formatPercentVi } from '../utils/financeDashboardAnalytics';

const formatCompactVnd = (value) => {
  const num = parseOptionalFiniteNumber(value);
  if (num === null) return '—';
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${(num / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
  }
  if (abs >= 1_000) {
    return `${(num / 1_000).toLocaleString('vi-VN', { maximumFractionDigits: 0 })}k`;
  }
  return `${Math.round(num)}`;
};

const CHART_MODES = [
  {
    id: 'gross_net',
    label: 'GMV & Thực chi',
    series: [
      { key: 'gross', label: 'Doanh thu gộp (GMV)', color: '#0A68FF', barClass: 'bg-[#0A68FF]' },
      { key: 'net', label: 'Thực chi shop (Net)', color: '#10B981', barClass: 'bg-emerald-500' },
    ],
  },
  {
    id: 'fee_tax',
    label: 'Hoa hồng & Thuế',
    series: [
      { key: 'commission', label: 'Hoa hồng sàn', color: '#4F46E5', barClass: 'bg-indigo-600' },
      { key: 'tax', label: 'Thuế GTGT khấu trừ', color: '#F59E0B', barClass: 'bg-amber-500' },
    ],
  },
  {
    id: 'release_hold',
    label: 'Giải ngân & Tạm giữ',
    series: [
      { key: 'released', label: 'Đã giải ngân', color: '#059669', barClass: 'bg-emerald-600' },
      { key: 'held', label: 'Đang tạm giữ', color: '#E11D48', barClass: 'bg-rose-600' },
    ],
  },
];

const GRANULARITY_OPTIONS = [
  { id: 'BATCH', label: 'Theo kỳ' },
  { id: 'MONTH', label: 'Theo tháng' },
  { id: 'YEAR', label: 'Theo năm' },
];

export function FinanceSettlementChart({
  seriesItems = [],
  granularity = 'BATCH',
  onChangeGranularity,
  periodLabel = 'Tất cả thời gian',
  loading = false,
  onSelectBatch,
}) {
  const [modeId, setModeId] = useState('gross_net');
  const [activeIndex, setActiveIndex] = useState(null);

  const visibleItems = useMemo(() => {
    const safe = Array.isArray(seriesItems) ? seriesItems : [];
    return safe.slice(-10);
  }, [seriesItems]);

  const activeMode = useMemo(
    () => CHART_MODES.find((m) => m.id === modeId) || CHART_MODES[0],
    [modeId]
  );

  const maxValue = useMemo(() => {
    let peak = 0;
    for (const item of visibleItems) {
      for (const s of activeMode.series) {
        const val = Number(item[s.key] ?? 0) || 0;
        if (val > peak) peak = val;
      }
    }
    if (peak <= 0) return 1;
    const magnitude = 10 ** Math.floor(Math.log10(peak));
    const normalized = peak / magnitude;
    const nice = normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    return nice * magnitude;
  }, [visibleItems, activeMode]);

  const selectedItem =
    activeIndex !== null && visibleItems[activeIndex]
      ? visibleItems[activeIndex]
      : visibleItems[visibleItems.length - 1] || null;

  const yTicks = [1, 0.75, 0.5, 0.25, 0];
  const chartHeight = 224;
  const chartWidth = 600;
  const padLeft = 60;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 46;
  const innerWidth = chartWidth - padLeft - padRight;
  const innerHeight = chartHeight - padTop - padBottom;
  const groupWidth = visibleItems.length > 0 ? innerWidth / visibleItems.length : innerWidth;
  const barWidth = Math.min(28, Math.max(10, (groupWidth - 20) / 2));

  return (
    <section
      aria-labelledby="finance-settlement-chart-title"
      className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-5 flex flex-col justify-between"
    >
      <div className="flex flex-col gap-3 pb-4 border-b border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#0A68FF]" aria-hidden="true" />
              <h2
                id="finance-settlement-chart-title"
                className="text-[15px] font-bold text-slate-900 tracking-tight"
              >
                Biến động tài chính theo thời gian
              </h2>
            </div>
            <p className="text-[12px] text-slate-500 mt-0.5">
              Phạm vi: <strong className="text-slate-700">{periodLabel}</strong>
              {granularity === 'BATCH' ? ' · Bấm vào cột để mở chi tiết từng gian hàng' : ''}
            </p>
          </div>

          {onChangeGranularity && (
            <div
              role="group"
              aria-label="Gom nhóm biểu đồ theo thời gian"
              className="inline-flex items-center bg-slate-100 p-1 rounded-xl self-start shrink-0"
            >
              {GRANULARITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChangeGranularity(opt.id);
                    setActiveIndex(null);
                  }}
                  aria-pressed={granularity === opt.id}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    granularity === opt.id
                      ? 'bg-[#0F172A] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Metric Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Chỉ số hiển thị trên biểu đồ"
            className="inline-flex items-center bg-slate-100 p-1 rounded-xl"
          >
            {CHART_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModeId(m.id)}
                aria-pressed={modeId === m.id}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  modeId === m.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            {activeMode.series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className={`w-2.5 h-2.5 rounded-xs ${s.barClass}`} aria-hidden="true" />
                {s.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-12 space-y-3" aria-busy="true">
          <div className="h-[200px] w-full bg-slate-100 rounded-xl animate-pulse" />
          <div className="h-12 w-full bg-slate-100 rounded-xl animate-pulse" />
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="py-14 text-center flex flex-col items-center justify-center">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
            <BarChart3 className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-[13px] font-bold text-slate-800">
            Không có kỳ quyết toán nào trong khoảng thời gian đã chọn
          </p>
          <p className="text-[12px] text-slate-500 mt-1 max-w-sm">
            Hãy đổi sang tháng/quý/năm khác hoặc chọn &ldquo;Tất cả thời gian&rdquo; để quan sát đầy đủ xu hướng dòng tiền.
          </p>
        </div>
      ) : (
        <div className="pt-4 space-y-4">
          {/* Responsive SVG Bar Chart */}
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full min-w-[460px] h-auto select-none"
              role="img"
              aria-label={`Biểu đồ ${activeMode.label} (${periodLabel})`}
            >
              {/* Grid lines & Y-axis labels */}
              {yTicks.map((ratio) => {
                const y = padTop + innerHeight * (1 - ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartWidth - padRight}
                      y2={y}
                      stroke={ratio === 0 ? '#CBD5E1' : '#E2E8F0'}
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                      fontWeight="600"
                    >
                      {formatCompactVnd(maxValue * ratio)}
                    </text>
                  </g>
                );
              })}

              {/* Grouped Bars */}
              {visibleItems.map((item, idx) => {
                const gx = padLeft + idx * groupWidth;
                const centerX = gx + groupWidth / 2;
                const isSelected = selectedItem && selectedItem.id === item.id;
                const gapBetweenBars = 4;
                const totalBarsWidth = barWidth * 2 + gapBetweenBars;
                const startX = centerX - totalBarsWidth / 2;

                return (
                  <g
                    key={item.id}
                    className={item.isClickableBatch ? 'cursor-pointer focus:outline-none' : 'focus:outline-none'}
                    tabIndex={0}
                    role={item.isClickableBatch ? 'button' : 'group'}
                    aria-label={`${item.label}: ${activeMode.series[0].label} ${formatCurrencyVnd(item[activeMode.series[0].key])}, ${activeMode.series[1].label} ${formatCurrencyVnd(item[activeMode.series[1].key])}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onFocus={() => setActiveIndex(idx)}
                    onClick={() => {
                      setActiveIndex(idx);
                      if (item.isClickableBatch && item.batchId) {
                        onSelectBatch?.(item.batchId);
                      }
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && item.isClickableBatch && item.batchId) {
                        e.preventDefault();
                        onSelectBatch?.(item.batchId);
                      }
                    }}
                  >
                    <rect
                      x={gx + 3}
                      y={padTop}
                      width={Math.max(12, groupWidth - 6)}
                      height={innerHeight}
                      rx="6"
                      fill={isSelected ? '#F1F5F9' : 'transparent'}
                    />

                    {activeMode.series.map((s, sIdx) => {
                      const val = Math.max(0, Number(item[s.key] ?? 0) || 0);
                      const barH = val > 0 ? Math.max(3, (val / maxValue) * innerHeight) : 0;
                      const x = startX + sIdx * (barWidth + gapBetweenBars);
                      const y = padTop + innerHeight - barH;
                      return (
                        <rect
                          key={s.key}
                          x={x}
                          y={y}
                          width={barWidth}
                          height={barH}
                          rx="4"
                          fill={s.color}
                          opacity={isSelected ? 1 : 0.85}
                        />
                      );
                    })}

                    {/* 2-line non-truncated X-axis Date/Month/Year label */}
                    <text
                      x={centerX}
                      y={chartHeight - 24}
                      textAnchor="middle"
                      fill={isSelected ? '#0F172A' : '#475569'}
                      fontSize="10"
                      fontWeight={isSelected ? '700' : '600'}
                    >
                      {item.axisTop}
                    </text>
                    {item.axisBottom && (
                      <text
                        x={centerX}
                        y={chartHeight - 10}
                        textAnchor="middle"
                        fill="#94A3B8"
                        fontSize="9.5"
                        fontWeight="600"
                      >
                        {item.axisBottom}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Interactive Detail Readout Strip */}
          {selectedItem && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-900">
                    {granularity === 'BATCH' ? `Kỳ ${selectedItem.label}` : selectedItem.label}
                  </span>

                  {granularity === 'BATCH' ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        SETTLEMENT_STATUS_META[selectedItem.status]?.className ||
                        'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {SETTLEMENT_STATUS_META[selectedItem.status]?.label || selectedItem.status || '—'}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/70 text-slate-700">
                      {selectedItem.batchCount} kỳ quyết toán
                      {selectedItem.failedCount > 0 ? ` · ${selectedItem.failedCount} cần xử lý` : ''}
                    </span>
                  )}

                  {selectedItem.gmvDeltaPct !== null && selectedItem.gmvDeltaPct !== undefined && (
                    <span
                      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        selectedItem.gmvDeltaPct >= 0
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {selectedItem.gmvDeltaPct >= 0 ? (
                        <TrendingUp className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="w-3 h-3" aria-hidden="true" />
                      )}
                      {selectedItem.gmvDeltaPct >= 0 ? '+' : ''}
                      {selectedItem.gmvDeltaPct.toLocaleString('vi-VN')}% GMV so với kỳ trước
                    </span>
                  )}

                  <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                    {Number(selectedItem.shopCount ?? 0).toLocaleString('vi-VN')} lượt gian hàng
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                  <span>
                    GMV: <strong className="text-slate-900">{formatCurrencyVnd(selectedItem.gross)}</strong>
                  </span>
                  <span>
                    Hoa hồng: <strong className="text-indigo-700">{formatCurrencyVnd(selectedItem.commission)}</strong>
                  </span>
                  <span>
                    Thuế GTGT: <strong className="text-amber-700">{formatCurrencyVnd(selectedItem.tax)}</strong>
                  </span>
                  <span>
                    Thực chi: <strong className="text-[#0A68FF]">{formatCurrencyVnd(selectedItem.net)}</strong>
                  </span>
                  <span>
                    Đã giải ngân: <strong className="text-emerald-700">{formatCurrencyVnd(selectedItem.released)}</strong>
                  </span>
                  {selectedItem.held > 0 && (
                    <span>
                      Tạm giữ: <strong className="text-rose-700">{formatCurrencyVnd(selectedItem.held)}</strong>
                    </span>
                  )}
                </div>
              </div>

              {selectedItem.isClickableBatch && selectedItem.batchId && onSelectBatch && (
                <button
                  type="button"
                  onClick={() => onSelectBatch(selectedItem.batchId)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-bold text-[#0A68FF] inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center cursor-pointer"
                >
                  <span>Xem kỳ này</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

FinanceSettlementChart.propTypes = {
  seriesItems: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      batchId: PropTypes.string,
      isClickableBatch: PropTypes.bool,
      label: PropTypes.string,
      axisTop: PropTypes.string,
      axisBottom: PropTypes.string,
      status: PropTypes.string,
      shopCount: PropTypes.number,
      batchCount: PropTypes.number,
      failedCount: PropTypes.number,
      gmvDeltaPct: PropTypes.number,
      gross: PropTypes.number,
      commission: PropTypes.number,
      tax: PropTypes.number,
      net: PropTypes.number,
      released: PropTypes.number,
      held: PropTypes.number,
    })
  ),
  granularity: PropTypes.oneOf(['BATCH', 'MONTH', 'YEAR']),
  onChangeGranularity: PropTypes.func,
  periodLabel: PropTypes.string,
  loading: PropTypes.bool,
  onSelectBatch: PropTypes.func,
};

export function FinanceAllocationDonut({
  summary = null,
  statusCounts = {},
  periodLabel = 'Tất cả thời gian',
  loading = false,
}) {
  const [donutMode, setDonutMode] = useState('gmv');
  const [hoveredId, setHoveredId] = useState(null);

  const segments = useMemo(() => {
    if (!summary) return [];
    if (donutMode === 'gmv') {
      return [
        {
          id: 'seller_net',
          label: 'Thực chi Người bán (Seller Net)',
          value: Math.max(0, Number(summary.seller_net_amount ?? 0) || 0),
          color: '#0A68FF',
          dotClass: 'bg-[#0A68FF]',
        },
        {
          id: 'commission',
          label: 'Hoa hồng sàn (Commission)',
          value: Math.max(0, Number(summary.commission_amount ?? 0) || 0),
          color: '#10B981',
          dotClass: 'bg-emerald-500',
        },
        {
          id: 'tax',
          label: 'Thuế GTGT khấu trừ (Tax)',
          value: Math.max(0, Number(summary.tax_amount ?? 0) || 0),
          color: '#F59E0B',
          dotClass: 'bg-amber-500',
        },
      ];
    }
    return [
      {
        id: 'payout',
        label: 'Đã giải ngân về Shop',
        value: Math.max(0, Number(summary.completed_payout_amount ?? 0) || 0),
        color: '#059669',
        dotClass: 'bg-emerald-600',
      },
      {
        id: 'available',
        label: 'Ví khả dụng của Shop',
        value: Math.max(0, Number(summary.available_balance ?? 0) || 0),
        color: '#0A68FF',
        dotClass: 'bg-[#0A68FF]',
      },
      {
        id: 'pending',
        label: 'Đang tạm giữ (T+2)',
        value: Math.max(0, Number(summary.pending_balance ?? 0) || 0),
        color: '#F59E0B',
        dotClass: 'bg-amber-500',
      },
      {
        id: 'refunded',
        label: 'Đã hoàn trả Người mua',
        value: Math.max(0, Number(summary.refunded_amount ?? 0) || 0),
        color: '#E11D48',
        dotClass: 'bg-rose-600',
      },
    ];
  }, [summary, donutMode]);

  const totalValue = useMemo(
    () => segments.reduce((acc, seg) => acc + seg.value, 0),
    [segments]
  );

  const radius = 58;
  const circumference = 2 * Math.PI * radius;

  const computedArcs = useMemo(() => {
    if (totalValue <= 0) return [];
    let offset = 0;
    return segments.map((seg) => {
      const share = seg.value / totalValue;
      const length = share * circumference;
      const arc = {
        ...seg,
        percent: share * 100,
        dashArray: `${length} ${circumference}`,
        dashOffset: -offset,
      };
      offset += length;
      return arc;
    });
  }, [segments, totalValue, circumference]);

  const focusedSegment =
    computedArcs.find((a) => a.id === hoveredId) || null;

  const statusItems = [
    {
      key: 'COMPLETED',
      label: 'Hoàn tất',
      count: Number(statusCounts.COMPLETED ?? 0),
      icon: CheckCircle2,
      cls: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    },
    {
      key: 'PARTIALLY_COMPLETED',
      label: 'Một phần',
      count: Number(statusCounts.PARTIALLY_COMPLETED ?? 0),
      icon: AlertTriangle,
      cls: 'text-amber-700 bg-amber-50 border-amber-200',
    },
    {
      key: 'IN_PROGRESS',
      label: 'Đang chạy',
      count:
        Number(statusCounts.PROCESSING ?? 0) +
        Number(statusCounts.PENDING_RECONCILIATION ?? 0) +
        Number(statusCounts.OPEN ?? 0),
      icon: Clock,
      cls: 'text-blue-700 bg-blue-50 border-blue-200',
    },
    {
      key: 'FAILED',
      label: 'Thất bại',
      count: Number(statusCounts.FAILED ?? 0),
      icon: XCircle,
      cls: 'text-rose-700 bg-rose-50 border-rose-200',
    },
  ];

  return (
    <section
      aria-labelledby="finance-allocation-donut-title"
      className="bg-white border border-slate-200 rounded-2xl shadow-2xs p-5 flex flex-col justify-between gap-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <PieChart className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            <h2
              id="finance-allocation-donut-title"
              className="text-[15px] font-bold text-slate-900 tracking-tight"
            >
              Cơ cấu phân bổ dòng tiền
            </h2>
          </div>
          <p className="text-[12px] text-slate-500 mt-0.5">
            Tỷ trọng tích lũy toàn sàn trên sổ cái hiện hành
          </p>
        </div>

        <div
          role="group"
          aria-label="Chế độ biểu đồ cơ cấu"
          className="inline-flex items-center bg-slate-100 p-1 rounded-xl self-start"
        >
          <button
            type="button"
            onClick={() => {
              setDonutMode('gmv');
              setHoveredId(null);
            }}
            aria-pressed={donutMode === 'gmv'}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              donutMode === 'gmv'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cơ cấu GMV
          </button>
          <button
            type="button"
            onClick={() => {
              setDonutMode('cashflow');
              setHoveredId(null);
            }}
            aria-pressed={donutMode === 'cashflow'}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              donutMode === 'cashflow'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Vị thế ví
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-10 flex items-center justify-center" aria-busy="true">
          <div className="w-36 h-36 rounded-full border-12 border-slate-100 animate-pulse" />
        </div>
      ) : totalValue <= 0 ? (
        <div className="py-10 text-center text-[12px] text-slate-500">
          Chưa phát sinh số dư phân bổ trong ảnh chụp hiện tại.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-[152px_1fr] items-center gap-4">
          <div className="relative mx-auto w-[152px] h-[152px] flex items-center justify-center">
            <svg
              viewBox="0 0 152 152"
              className="w-full h-full -rotate-90"
              role="img"
              aria-label={`Biểu đồ tròn ${donutMode === 'gmv' ? 'Cơ cấu GMV' : 'Vị thế dòng tiền ví'}`}
            >
              <circle cx="76" cy="76" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="18" />
              {computedArcs.map((arc) => (
                <circle
                  key={arc.id}
                  cx="76"
                  cy="76"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={hoveredId === arc.id ? '21' : '18'}
                  strokeDasharray={arc.dashArray}
                  strokeDashoffset={arc.dashOffset}
                  className="transition-all duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredId(arc.id)}
                  onMouseLeave={() => setHoveredId(null)}
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {focusedSegment
                  ? formatPercentVi(focusedSegment.percent)
                  : donutMode === 'gmv'
                    ? 'Tổng GMV'
                    : 'Tổng luồng'}
              </span>
              <span className="text-[13px] font-black text-slate-900 tabular-nums mt-0.5">
                {formatCompactVnd(focusedSegment ? focusedSegment.value : totalValue)}
              </span>
            </div>
          </div>

          <ul className="space-y-2">
            {computedArcs.map((arc) => (
              <li
                key={arc.id}
                onMouseEnter={() => setHoveredId(arc.id)}
                onMouseLeave={() => setHoveredId(null)}
                className={`p-2 rounded-xl border transition-colors cursor-default ${
                  hoveredId === arc.id ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 truncate">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${arc.dotClass}`} aria-hidden="true" />
                    <span className="truncate">{arc.label}</span>
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums shrink-0">
                    {formatPercentVi(arc.percent)}
                  </span>
                </div>
                <div className="text-[12px] font-extrabold text-slate-800 tabular-nums mt-0.5 pl-4">
                  {formatCurrencyVnd(arc.value)}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Settlement Status Health Strip (scoped to active time filter) */}
      <div className="pt-3 border-t border-slate-100">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Trạng thái đợt quyết toán
          </span>
          <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[180px]">
            {periodLabel}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {statusItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.key}
                className={`px-2.5 py-2 rounded-xl border flex items-center justify-between gap-1.5 ${item.cls}`}
              >
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold truncate">
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="text-[13px] font-black tabular-nums">{item.count}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

FinanceAllocationDonut.propTypes = {
  summary: PropTypes.shape({
    seller_net_amount: PropTypes.number,
    commission_amount: PropTypes.number,
    tax_amount: PropTypes.number,
    completed_payout_amount: PropTypes.number,
    available_balance: PropTypes.number,
    pending_balance: PropTypes.number,
    refunded_amount: PropTypes.number,
  }),
  statusCounts: PropTypes.objectOf(PropTypes.number),
  periodLabel: PropTypes.string,
  loading: PropTypes.bool,
};
