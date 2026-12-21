import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildMonthlyChartSeries,
  fetchCeoYearlyComparison,
  formatStaysCount,
  formatYoYBadge,
  getYearStrokeColor,
  MONTH_SHORT_LABELS,
} from '../lib/analytics';
import { formatAed } from '../lib/format';
import type {
  CeoMonthlyComparisonRow,
  CeoYearlyComparisonResponse,
  CeoYearlyTotalRow,
  YearlyComparisonMetric,
} from '../types/analytics';

interface CeoYearlyComparisonSectionProps {
  refreshKey?: number;
}

function formatCompactAxis(
  value: number,
  metric: YearlyComparisonMetric
): string {
  if (metric === 'stays') {
    return formatStaysCount(value);
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${Math.round(abs / 1_000)}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

function computeYoYPercent(
  current: number,
  previous: number
): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (Math.abs(previous) < 0.0001) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function YoYPill({ pct }: { pct: number | null }) {
  const label = formatYoYBadge(pct);
  if (pct === null || !Number.isFinite(pct)) {
    return (
      <span
        className="ops-tabular text-[11px] font-medium"
        style={{ color: 'var(--color-graphite)' }}
      >
        —
      </span>
    );
  }

  return (
    <span
      className={`ops-pill ops-tabular ${
        pct >= 0 ? 'ops-pill--sage' : 'ops-pill--terracotta'
      }`}
    >
      {label}
    </span>
  );
}

interface ComparisonBlockProps {
  title: string;
  subtitle: string;
  metric: YearlyComparisonMetric;
  data: CeoYearlyComparisonResponse;
  selectedYears: number[];
  yearColorMap: Map<number, string>;
  monthRowMap: Map<string, CeoMonthlyComparisonRow>;
  yearlyTotalMap: Map<number, CeoYearlyTotalRow>;
}

function ComparisonBlock({
  title,
  subtitle,
  metric,
  data,
  selectedYears,
  yearColorMap,
  monthRowMap,
  yearlyTotalMap,
}: ComparisonBlockProps) {
  const series = useMemo(
    () => buildMonthlyChartSeries(data, selectedYears, metric),
    [data, selectedYears, metric]
  );

  const hasComparisonPair = selectedYears.length >= 2;
  const prevYear = hasComparisonPair
    ? selectedYears[selectedYears.length - 2]
    : null;
  const latestYear = hasComparisonPair
    ? selectedYears[selectedYears.length - 1]
    : null;

  function formatMetricValue(val: number): string {
    if (metric === 'stays') {
      return formatStaysCount(val);
    }
    return formatAed(val);
  }

  function getMonthlyYoY(monthNum: number): number | null {
    if (!hasComparisonPair || prevYear === null || latestYear === null) {
      return null;
    }
    const latestRow = monthRowMap.get(`${latestYear}-${monthNum}`);
    const prevRow = monthRowMap.get(`${prevYear}-${monthNum}`);
    if (!latestRow || !prevRow) return null;

    if (prevYear === latestYear - 1) {
      if (metric === 'profit') return latestRow.yoy_profit_pct;
      if (metric === 'stays') return latestRow.yoy_stays_pct;
    }

    if (metric === 'profit') {
      return computeYoYPercent(latestRow.profit, prevRow.profit);
    }
    if (metric === 'stays') {
      return computeYoYPercent(latestRow.stays, prevRow.stays);
    }
    if (latestRow.elapsed_days === 0 || prevRow.elapsed_days === 0) {
      return null;
    }
    return computeYoYPercent(latestRow.daily_profit, prevRow.daily_profit);
  }

  function getYearlyTotalValue(year: number): number {
    const row = yearlyTotalMap.get(year);
    if (!row) return 0;
    if (metric === 'profit') return row.profit;
    if (metric === 'stays') return row.stays;
    return row.daily_profit;
  }

  function getFooterYoY(): number | null {
    if (!hasComparisonPair || prevYear === null || latestYear === null) {
      return null;
    }
    const latestTotal = yearlyTotalMap.get(latestYear);
    const prevTotal = yearlyTotalMap.get(prevYear);
    if (!latestTotal || !prevTotal) return null;

    if (prevYear === latestYear - 1) {
      if (metric === 'profit') return latestTotal.yoy_profit_pct;
      if (metric === 'stays') return latestTotal.yoy_stays_pct;
    }

    if (metric === 'profit') {
      return computeYoYPercent(latestTotal.profit, prevTotal.profit);
    }
    if (metric === 'stays') {
      return computeYoYPercent(latestTotal.stays, prevTotal.stays);
    }
    if (latestTotal.days_elapsed === 0 || prevTotal.days_elapsed === 0) {
      return null;
    }
    return computeYoYPercent(latestTotal.daily_profit, prevTotal.daily_profit);
  }

  return (
    <section className="ops-card space-y-3" aria-label={title}>
      <div>
        <h2
          className="text-[15px] font-semibold"
          style={{ color: 'var(--color-charcoal)' }}
        >
          {title}
        </h2>
        <p
          className="mt-0.5 text-[12px]"
          style={{ color: 'var(--color-graphite)' }}
        >
          {subtitle}
        </p>
      </div>

      {/* Side-by-side Chart (left) + 12-Month Comparison Table (right) on ≥1024px */}
      <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
      {/* Chart Container (flat lines with dots, zero shadows) */}
      <div className="h-[220px] md:h-[280px] lg:h-[360px] w-full lg:col-span-7">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={series}
            margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
          >
            <CartesianGrid
              stroke="#c3cda7"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="monthLabel"
              tick={{ fill: '#353535', fontSize: 11 }}
              axisLine={{ stroke: '#c3cda7' }}
              tickLine={false}
            />
            <YAxis
              width={48}
              tickFormatter={(v) => formatCompactAxis(Number(v), metric)}
              tick={{ fill: '#353535', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                return (
                  <div
                    className="rounded-[12px] border px-3 py-2 text-[12px] ops-tabular space-y-1"
                    style={{
                      backgroundColor: '#ffffff',
                      borderColor: '#c3cda7',
                      color: '#212529',
                      boxShadow: 'none',
                    }}
                  >
                    <div className="font-semibold">{label}</div>
                    {payload.map((entry) => {
                      const yr = String(entry.dataKey ?? '');
                      const color = String(entry.color ?? '#07503f');
                      const val = Number(entry.value ?? 0);
                      return (
                        <div
                          key={yr}
                          className="flex items-center justify-between gap-4"
                        >
                          <span className="flex items-center gap-1.5 font-medium">
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            {yr}
                          </span>
                          <span className="font-semibold">
                            {formatMetricValue(val)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              }}
            />
            {selectedYears.map((year) => {
              const color = yearColorMap.get(year) ?? '#07503f';
              return (
                <Line
                  key={year}
                  type="monotone"
                  dataKey={String(year)}
                  name={String(year)}
                  stroke={color}
                  strokeWidth={2.25}
                  dot={{ r: 3, fill: color, strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: color, strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Horizontally Scrollable Month × Year Comparison Table */}
      <div
        className="overflow-x-auto rounded-[16px] border lg:col-span-5"
        style={{ borderColor: 'var(--color-moss)' }}
      >
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr
              className="border-b"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-graphite)',
              }}
            >
              <th className="px-3 py-2 font-semibold whitespace-nowrap">
                Month
              </th>
              {selectedYears.map((year) => (
                <th
                  key={year}
                  className="ops-tabular px-3 py-2 text-right font-semibold whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{
                        backgroundColor:
                          yearColorMap.get(year) ?? '#07503f',
                      }}
                    />
                    {year}
                  </span>
                </th>
              ))}
              {hasComparisonPair && (
                <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                  YoY ({prevYear}→{latestYear})
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {MONTH_SHORT_LABELS.map((monthLabel, index) => {
              const monthNum = index + 1;
              const yoy = getMonthlyYoY(monthNum);

              return (
                <tr
                  key={monthLabel}
                  className="border-b"
                  style={{ borderColor: 'var(--color-moss)' }}
                >
                  <td
                    className="px-3 py-2 font-medium whitespace-nowrap"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    {monthLabel}
                  </td>
                  {selectedYears.map((year) => {
                    const row = monthRowMap.get(`${year}-${monthNum}`);
                    const rawVal = row
                      ? metric === 'profit'
                        ? row.profit
                        : metric === 'stays'
                          ? row.stays
                          : row.daily_profit
                      : 0;
                    const isUnstartedDaily =
                      metric === 'daily_profit' &&
                      (!row || row.elapsed_days === 0);

                    return (
                      <td
                        key={year}
                        className="ops-tabular px-3 py-2 text-right whitespace-nowrap"
                        style={{
                          color:
                            metric !== 'stays' && rawVal < 0
                              ? 'var(--color-deep-rust)'
                              : 'var(--color-charcoal)',
                        }}
                      >
                        {isUnstartedDaily ? '—' : formatMetricValue(rawVal)}
                      </td>
                    );
                  })}
                  {hasComparisonPair && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <YoYPill pct={yoy} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr
              className="font-semibold"
              style={{
                backgroundColor: 'var(--color-sage)',
                color: 'var(--color-forest-ink)',
              }}
            >
              <td className="px-3 py-2.5 whitespace-nowrap">
                {metric === 'daily_profit' ? 'YTD Daily' : 'Total'}
              </td>
              {selectedYears.map((year) => {
                const totalMeta = yearlyTotalMap.get(year);
                const val = getYearlyTotalValue(year);
                const isUnstartedDaily =
                  metric === 'daily_profit' &&
                  (!totalMeta || totalMeta.days_elapsed === 0);

                return (
                  <td
                    key={year}
                    className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap"
                  >
                    {isUnstartedDaily ? '—' : formatMetricValue(val)}
                  </td>
                );
              })}
              {hasComparisonPair && (
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  <YoYPill pct={getFooterYoY()} />
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
      </div>
    </section>
  );
}

export function CeoYearlyComparisonSection({
  refreshKey = 0,
}: CeoYearlyComparisonSectionProps) {
  const [data, setData] = useState<CeoYearlyComparisonResponse | null>(null);
  const [selectedYears, setSelectedYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadComparison = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchCeoYearlyComparison(null);
      setData(result);
      setSelectedYears((prev) => {
        const validPrev = prev.filter((y) => result.years.includes(y));
        if (validPrev.length > 0) return validPrev;
        return result.years;
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load yearly comparison.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadComparison();
  }, [loadComparison, refreshKey]);

  const yearColorMap = useMemo(() => {
    const map = new Map<number, string>();
    if (!data) return map;
    data.years.forEach((year, idx) => {
      map.set(year, getYearStrokeColor(idx));
    });
    return map;
  }, [data]);

  const monthRowMap = useMemo(() => {
    const map = new Map<string, CeoMonthlyComparisonRow>();
    if (!data) return map;
    for (const row of data.months) {
      map.set(`${row.year}-${row.month}`, row);
    }
    return map;
  }, [data]);

  const yearlyTotalMap = useMemo(() => {
    const map = new Map<number, CeoYearlyTotalRow>();
    if (!data) return map;
    for (const row of data.yearly_totals) {
      map.set(row.year, row);
    }
    return map;
  }, [data]);

  function toggleYear(year: number) {
    setSelectedYears((prev) => {
      if (prev.includes(year)) {
        // Keep at least one year selected
        if (prev.length <= 1) return prev;
        return prev.filter((y) => y !== year);
      }
      return [...prev, year].sort((a, b) => a - b);
    });
  }

  if (loading) {
    return (
      <div className="ops-card py-10 text-center">
        <p
          className="text-[14px] font-medium"
          style={{ color: 'var(--color-graphite)' }}
        >
          Loading yearly comparison...
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="ops-card space-y-3">
        <div
          role="alert"
          className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
          style={{
            backgroundColor: 'var(--color-terracotta)',
            color: 'var(--color-deep-rust)',
          }}
        >
          {error ?? 'Unable to load yearly comparison.'}
        </div>
        <button
          type="button"
          onClick={() => void loadComparison()}
          className="ops-btn-secondary w-full"
        >
          <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Year Toggle Pills */}
      <div className="ops-card space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[12px] font-semibold uppercase tracking-[0.04em]"
            style={{ color: 'var(--color-graphite)' }}
          >
            Active Years
          </span>
          <span
            className="ops-tabular text-[11px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            As of {data.as_of_date}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {data.years.map((year) => {
            const isActive = selectedYears.includes(year);
            const color = yearColorMap.get(year) ?? '#07503f';

            return (
              <button
                key={year}
                type="button"
                aria-pressed={isActive}
                onClick={() => toggleYear(year)}
                className="ops-tabular inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold cursor-pointer"
                style={{
                  borderRadius: 'var(--radius-pill)',
                  backgroundColor: isActive
                    ? 'var(--color-white)'
                    : 'var(--color-bone)',
                  borderColor: isActive ? color : 'var(--color-moss)',
                  color: isActive
                    ? 'var(--color-charcoal)'
                    : 'var(--color-graphite)',
                  opacity: isActive ? 1 : 0.65,
                }}
              >
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: color }}
                />
                {year}
              </button>
            );
          })}
        </div>
      </div>

      {/* Chart 1: Monthly Profit */}
      <ComparisonBlock
        title="Monthly Profit"
        subtitle="Net profit (Customer − Owner − Extra Expense) across Jan–Dec"
        metric="profit"
        data={data}
        selectedYears={selectedYears}
        yearColorMap={yearColorMap}
        monthRowMap={monthRowMap}
        yearlyTotalMap={yearlyTotalMap}
      />

      {/* Chart 2: Monthly Staycations */}
      <ComparisonBlock
        title="Monthly Staycations"
        subtitle="Total confirmed stay days per month (half-day stays = 0.5)"
        metric="stays"
        data={data}
        selectedYears={selectedYears}
        yearColorMap={yearColorMap}
        monthRowMap={monthRowMap}
        yearlyTotalMap={yearlyTotalMap}
      />

      {/* Chart 3: Monthly Daily Profit */}
      <ComparisonBlock
        title="Monthly Daily Profit"
        subtitle="Month-to-date profit divided by elapsed days in each month"
        metric="daily_profit"
        data={data}
        selectedYears={selectedYears}
        yearColorMap={yearColorMap}
        monthRowMap={monthRowMap}
        yearlyTotalMap={yearlyTotalMap}
      />
    </div>
  );
}
