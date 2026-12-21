import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchCeoOverallYear, formatStaysCount } from '../lib/analytics';
import { formatAed } from '../lib/format';
import { useIsDesktop } from '../lib/mediaQuery';
import type {
  CeoOverallYearResponse,
  CeoPropertyBreakdownRow,
} from '../types/analytics';

interface CeoOverallSectionProps {
  availableYears: number[];
  selectedYear: number;
  onSelectYear: (year: number) => void;
  onDrilldownMissingOwner: (year: number) => void;
  refreshKey?: number;
}

type ResortFilterMode = 'with_bookings' | 'all';
type ResortViewMode = 'cards' | 'table';

interface ResortChartDatum {
  label: string;
  fullName: string;
  profit: number;
  stays: number;
  missingOwnerCount: number;
}

function formatCompactAedAxis(value: number): string {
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

function truncateLabel(text: string, maxLen = 15): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

function hasResortActivity(row: CeoPropertyBreakdownRow): boolean {
  return (
    row.booking_count > 0 ||
    row.customer_amount !== 0 ||
    row.owner_amount !== 0 ||
    row.extra_expense !== 0 ||
    row.profit !== 0
  );
}

export function CeoOverallSection({
  availableYears,
  selectedYear,
  onSelectYear,
  onDrilldownMissingOwner,
  refreshKey = 0,
}: CeoOverallSectionProps) {
  const isDesktop = useIsDesktop();
  const [data, setData] = useState<CeoOverallYearResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resortFilter, setResortFilter] =
    useState<ResortFilterMode>('with_bookings');
  const [resortView, setResortView] = useState<ResortViewMode>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(min-width: 1024px)').matches
      ? 'table'
      : 'cards'
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchCeoOverallYear(selectedYear);
      setData(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Unable to load ${selectedYear} analytics.`
      );
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const chartData = useMemo<ResortChartDatum[]>(() => {
    if (!data) return [];
    const maxLen = isDesktop ? 24 : 16;
    return data.properties
      .filter(hasResortActivity)
      .map((p) => ({
        label: truncateLabel(p.property_name, maxLen),
        fullName: p.property_name,
        profit: p.profit,
        stays: p.stays,
        missingOwnerCount: p.missing_owner_count,
      }));
  }, [data, isDesktop]);

  const visibleProperties = useMemo<CeoPropertyBreakdownRow[]>(() => {
    if (!data) return [];
    if (resortFilter === 'all') return data.properties;
    return data.properties.filter(hasResortActivity);
  }, [data, resortFilter]);

  const breakdownTotals = useMemo(() => {
    return visibleProperties.reduce(
      (acc, row) => {
        acc.bookingCount += row.booking_count;
        acc.stays += row.stays;
        acc.pricedStays += row.priced_stays;
        acc.missingOwnerCount += row.missing_owner_count;
        acc.customerAmount += row.customer_amount;
        acc.ownerAmount += row.owner_amount;
        acc.extraExpense += row.extra_expense;
        acc.profit += row.profit;
        return acc;
      },
      {
        bookingCount: 0,
        stays: 0,
        pricedStays: 0,
        missingOwnerCount: 0,
        customerAmount: 0,
        ownerAmount: 0,
        extraExpense: 0,
        profit: 0,
      }
    );
  }, [visibleProperties]);

  const summary = data?.summary;
  const integrity = data?.integrity;

  const hasSecondaryIntegrityItems = Boolean(
    integrity &&
      (integrity.missing_owner_amount_count > 0 ||
        integrity.completed_unpaid_balance_count > 0 ||
        integrity.pending_no_advance_count > 0)
  );

  const isIntegrityClean = Boolean(
    integrity &&
      integrity.missing_owner_amount_count === 0 &&
      integrity.completed_unpaid_balance_count === 0
  );

  return (
    <div className="space-y-4">
      {/* Year Selector Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Select analytics year"
      >
        {availableYears.map((year) => {
          const isActive = year === selectedYear;
          return (
            <button
              key={year}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectYear(year)}
              className="ops-tabular shrink-0 rounded-full border px-4 py-2 text-[13px] font-semibold cursor-pointer"
              style={{
                borderRadius: 'var(--radius-pill)',
                backgroundColor: isActive
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-white)',
                borderColor: isActive
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-moss)',
                color: isActive ? 'var(--color-bone)' : 'var(--color-charcoal)',
              }}
            >
              {year}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="ops-card py-10 text-center">
          <p
            className="text-[14px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Loading {selectedYear} overview...
          </p>
        </div>
      ) : error || !data || !summary || !integrity ? (
        <div className="ops-card space-y-3">
          <div
            role="alert"
            className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--color-terracotta)',
              color: 'var(--color-deep-rust)',
            }}
          >
            {error ?? `Unable to load ${selectedYear} analytics.`}
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="ops-btn-secondary w-full"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Forest Ink Summary Band */}
          <section
            className="rounded-[20px] p-4 md:p-6 space-y-4 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-center"
            style={{ backgroundColor: 'var(--color-forest-ink)' }}
            aria-label={`Overall ${selectedYear} financial summary`}
          >
            <div className="space-y-1 lg:col-span-4">
              <div className="flex items-center justify-between lg:flex-col lg:items-start gap-2 lg:gap-0.5">
                <span
                  className="text-[12px] font-semibold uppercase tracking-[0.04em]"
                  style={{ color: 'var(--color-bone)', opacity: 0.78 }}
                >
                  Profit Made Every Day · {summary.year}
                </span>
                <span
                  className="ops-tabular text-[11px] font-medium"
                  style={{ color: 'var(--color-bone)', opacity: 0.72 }}
                >
                  As of {summary.as_of_date}
                </span>
              </div>

              <div
                className="ops-kpi-figure ops-tabular lg:pt-1"
                style={{ color: 'var(--color-vivid-lime)' }}
              >
                {formatAed(summary.daily_profit)}
              </div>

              <p
                className="ops-tabular text-[12px] font-medium"
                style={{ color: 'var(--color-bone)', opacity: 0.84 }}
              >
                {summary.days_elapsed === 0
                  ? 'Year has not started yet'
                  : `YTD ${formatAed(summary.ytd_profit)} ÷ ${summary.days_elapsed} days elapsed`}
              </p>
            </div>

            {/* 2x3 Mobile / 3x2 Desktop KPI Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 lg:gap-3 lg:col-span-8">
              {[
                {
                  label: 'Net Profit',
                  value: formatAed(summary.total_profit),
                },
                {
                  label: 'Final Amount',
                  value: formatAed(summary.total_customer_amount),
                },
                {
                  label: 'Owner Amount',
                  value: formatAed(summary.total_owner_amount),
                },
                {
                  label: 'Other Expenses',
                  value: formatAed(summary.total_extra_expense),
                },
                {
                  label: 'Total Stays',
                  value: formatStaysCount(summary.total_stays),
                },
                {
                  label: 'Avg / Stay',
                  value: formatAed(summary.avg_profit_per_stay),
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-[16px] border px-3 py-2.5"
                  style={{
                    backgroundColor: 'rgba(241, 239, 223, 0.08)',
                    borderColor: 'rgba(195, 205, 167, 0.25)',
                  }}
                >
                  <div
                    className="text-[11px] font-medium"
                    style={{ color: 'var(--color-bone)', opacity: 0.76 }}
                  >
                    {kpi.label}
                  </div>
                  <div
                    className="ops-tabular mt-0.5 text-[16px] font-semibold tracking-tight"
                    style={{ color: 'var(--color-bone)' }}
                  >
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Integrity Check Card */}
          <section
            className="ops-card space-y-3 md:space-y-0 md:flex md:flex-wrap md:items-center md:justify-between md:gap-4"
            aria-label="Integrity check"
          >
            <div className="flex items-center justify-between md:justify-start gap-2.5">
              <h2
                className="text-[15px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Integrity Check
              </h2>
              {isIntegrityClean ? (
                <span className="ops-pill ops-pill--sage">
                  <CheckCircle2 size={13} strokeWidth={2} aria-hidden="true" />
                  No Issues Found
                </span>
              ) : (
                <span className="ops-pill ops-pill--peach">
                  <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
                  Attention Needed
                </span>
              )}
            </div>

            {!hasSecondaryIntegrityItems ? (
              <p
                className="text-[13px] leading-relaxed"
                style={{ color: 'var(--color-graphite)' }}
              >
                All {summary.year} confirmed bookings have owner amounts set and
                completed stays settled.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {integrity.missing_owner_amount_count > 0 && (
                  <button
                    type="button"
                    onClick={() => onDrilldownMissingOwner(summary.year)}
                    className="ops-pill ops-pill--peach ops-tabular border cursor-pointer"
                    style={{ borderColor: 'rgba(33, 37, 41, 0.18)' }}
                  >
                    {integrity.missing_owner_amount_count} missing Owner Amount
                    <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}

                {integrity.completed_unpaid_balance_count > 0 && (
                  <span className="ops-pill ops-pill--peach ops-tabular">
                    {integrity.completed_unpaid_balance_count} completed unpaid
                    balance
                  </span>
                )}

                {integrity.pending_no_advance_count > 0 && (
                  <span className="ops-pill ops-pill--sky ops-tabular">
                    {integrity.pending_no_advance_count} pending without advance
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Profit by Resort Horizontal Bar Chart */}
          <section className="ops-card space-y-3" aria-label="Profit by resort">
            <div className="flex items-center justify-between gap-2">
              <h2
                className="text-[15px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Profit by Resort
              </h2>
              <span
                className="ops-tabular text-[12px] font-medium"
                style={{ color: 'var(--color-graphite)' }}
              >
                {chartData.length} active
              </span>
            </div>

            {chartData.length === 0 ? (
              <p
                className="py-6 text-center text-[13px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                No confirmed resort bookings recorded for {summary.year}.
              </p>
            ) : (
              <div
                className="w-full"
                style={{
                  height: `${Math.max(180, chartData.length * 42 + 28)}px`,
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke="#c3cda7"
                      strokeDasharray="3 3"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      tickFormatter={formatCompactAedAxis}
                      tick={{ fill: '#353535', fontSize: 11 }}
                      axisLine={{ stroke: '#c3cda7' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={isDesktop ? 156 : 106}
                      tick={{ fill: '#212529', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine x={0} stroke="#c3cda7" />
                    <Tooltip
                      cursor={{ fill: 'rgba(195, 205, 167, 0.2)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) {
                          return null;
                        }
                        const item = payload[0].payload as ResortChartDatum;
                        return (
                          <div
                            className="rounded-[12px] border px-3 py-2 text-[12px] ops-tabular"
                            style={{
                              backgroundColor: '#ffffff',
                              borderColor: '#c3cda7',
                              color: '#212529',
                              boxShadow: 'none',
                            }}
                          >
                            <div className="font-semibold">{item.fullName}</div>
                            <div
                              className="mt-0.5 font-semibold"
                              style={{
                                color:
                                  item.profit >= 0 ? '#07503f' : '#7a261f',
                              }}
                            >
                              Profit: {formatAed(item.profit)}
                            </div>
                            <div style={{ color: '#353535' }}>
                              Stays: {formatStaysCount(item.stays)}
                            </div>
                            {item.missingOwnerCount > 0 && (
                              <div style={{ color: '#7a261f' }}>
                                {item.missingOwnerCount} missing owner amount
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="profit"
                      radius={[0, 6, 6, 0]}
                      barSize={20}
                      isAnimationActive={false}
                    >
                      {chartData.map((entry, idx) => (
                        <Cell
                          key={`${entry.fullName}-${idx}`}
                          fill={entry.profit >= 0 ? '#07503f' : '#7a261f'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Resort-by-Resort Breakdown */}
          <section className="space-y-3" aria-label="Resort-by-resort breakdown">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                className="text-[15px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Resort Breakdown
              </h2>

              <div className="flex items-center gap-1.5">
                {/* Filter Toggle */}
                <div
                  className="inline-flex rounded-full border p-0.5"
                  style={{
                    borderRadius: 'var(--radius-pill)',
                    backgroundColor: 'var(--color-white)',
                    borderColor: 'var(--color-moss)',
                  }}
                >
                  {(
                    [
                      { id: 'with_bookings', label: 'With bookings' },
                      { id: 'all', label: 'All resorts' },
                    ] as const
                  ).map((opt) => {
                    const active = resortFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setResortFilter(opt.id)}
                        className="rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                        style={{
                          borderRadius: 'var(--radius-pill)',
                          backgroundColor: active
                            ? 'var(--color-forest-ink)'
                            : 'transparent',
                          color: active
                            ? 'var(--color-bone)'
                            : 'var(--color-graphite)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* View Toggle */}
                <div
                  className="inline-flex rounded-full border p-0.5"
                  style={{
                    borderRadius: 'var(--radius-pill)',
                    backgroundColor: 'var(--color-white)',
                    borderColor: 'var(--color-moss)',
                  }}
                >
                  {(
                    [
                      { id: 'cards', label: 'Cards' },
                      { id: 'table', label: 'Table' },
                    ] as const
                  ).map((opt) => {
                    const active = resortView === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setResortView(opt.id)}
                        className="rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                        style={{
                          borderRadius: 'var(--radius-pill)',
                          backgroundColor: active
                            ? 'var(--color-forest-ink)'
                            : 'transparent',
                          color: active
                            ? 'var(--color-bone)'
                            : 'var(--color-graphite)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {visibleProperties.length === 0 ? (
              <div className="ops-card py-8 text-center">
                <p
                  className="text-[13px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  No resorts match the selected filter for {summary.year}.
                </p>
              </div>
            ) : resortView === 'cards' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {visibleProperties.map((row) => (
                  <article
                    key={row.property_id ?? `unassigned-${row.property_name}`}
                    className="ops-card space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3
                            className="text-[15px] font-semibold leading-snug"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {row.property_name}
                          </h3>
                          {row.property_code && (
                            <span
                              className="ops-pill ops-tabular"
                              style={{
                                backgroundColor: 'var(--color-bone)',
                                color: 'var(--color-graphite)',
                              }}
                            >
                              {row.property_code}
                            </span>
                          )}
                        </div>
                        <p
                          className="mt-0.5 text-[12px] font-medium"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          {row.owner_name ?? 'No owner assigned'}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {!hasResortActivity(row) ? (
                          <span
                            className="ops-pill"
                            style={{
                              backgroundColor: 'var(--color-bone)',
                              color: 'var(--color-graphite)',
                            }}
                          >
                            No Booking
                          </span>
                        ) : (
                          <span
                            className="ops-tabular text-[15px] font-semibold"
                            style={{
                              color:
                                row.profit >= 0
                                  ? 'var(--color-forest-ink)'
                                  : 'var(--color-deep-rust)',
                            }}
                          >
                            {formatAed(row.profit)}
                          </span>
                        )}
                        {row.missing_owner_count > 0 && (
                          <span className="ops-pill ops-pill--peach ops-tabular">
                            {row.missing_owner_count} missing owner
                          </span>
                        )}
                      </div>
                    </div>

                    {hasResortActivity(row) && (
                      <div
                        className="grid grid-cols-3 gap-2 border-t pt-2.5 text-[12px]"
                        style={{ borderColor: 'var(--color-moss)' }}
                      >
                        <div>
                          <div style={{ color: 'var(--color-graphite)' }}>
                            Final
                          </div>
                          <div
                            className="ops-tabular font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatAed(row.customer_amount)}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--color-graphite)' }}>
                            Owner
                          </div>
                          <div
                            className="ops-tabular font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatAed(row.owner_amount)}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--color-graphite)' }}>
                            Expense
                          </div>
                          <div
                            className="ops-tabular font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatAed(row.extra_expense)}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--color-graphite)' }}>
                            Staycations
                          </div>
                          <div
                            className="ops-tabular font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatStaysCount(row.stays)}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <div style={{ color: 'var(--color-graphite)' }}>
                            Avg Profit / Stay
                          </div>
                          <div
                            className="ops-tabular font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {row.priced_stays > 0
                              ? formatAed(row.avg_profit_per_stay)
                              : '—'}
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                ))}

                {/* Total Summary Card */}
                <div
                  className="ops-card md:col-span-2 xl:col-span-3 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--color-sage)',
                    borderColor: 'var(--color-forest-ink)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[14px] font-semibold"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      Total ({visibleProperties.length} resorts)
                    </span>
                    <span
                      className="ops-tabular text-[16px] font-semibold"
                      style={{
                        color:
                          breakdownTotals.profit >= 0
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-deep-rust)',
                      }}
                    >
                      {formatAed(breakdownTotals.profit)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[12px]">
                    <div>
                      <div style={{ color: 'var(--color-graphite)' }}>Final</div>
                      <div
                        className="ops-tabular font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {formatAed(breakdownTotals.customerAmount)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--color-graphite)' }}>Owner</div>
                      <div
                        className="ops-tabular font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {formatAed(breakdownTotals.ownerAmount)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--color-graphite)' }}>
                        Expense
                      </div>
                      <div
                        className="ops-tabular font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {formatAed(breakdownTotals.extraExpense)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--color-graphite)' }}>Stays</div>
                      <div
                        className="ops-tabular font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {formatStaysCount(breakdownTotals.stays)}
                      </div>
                    </div>
                    <div className="col-span-2">
                      <div style={{ color: 'var(--color-graphite)' }}>
                        Avg Profit / Stay
                      </div>
                      <div
                        className="ops-tabular font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {breakdownTotals.pricedStays > 0
                          ? formatAed(
                              breakdownTotals.profit /
                                breakdownTotals.pricedStays
                            )
                          : '—'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Table View */
              <div className="ops-card p-0 overflow-hidden">
                <div className="overflow-x-auto">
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
                        <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                          Resort
                        </th>
                        <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                          Final
                        </th>
                        <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                          Owner
                        </th>
                        <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                          Expense
                        </th>
                        <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                          My Profit
                        </th>
                        <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                          Stays
                        </th>
                        <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                          Avg / Stay
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleProperties.map((row) => (
                        <tr
                          key={
                            row.property_id ?? `table-${row.property_name}`
                          }
                          className="border-b"
                          style={{ borderColor: 'var(--color-moss)' }}
                        >
                          <td className="px-3 py-2.5 align-top">
                            <div
                              className="font-semibold whitespace-nowrap"
                              style={{ color: 'var(--color-charcoal)' }}
                            >
                              {row.property_name}
                              {row.property_code
                                ? ` (${row.property_code})`
                                : ''}
                            </div>
                            <div
                              className="text-[11px] whitespace-nowrap"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              {row.owner_name ?? 'No owner'}
                            </div>
                            {!hasResortActivity(row) && (
                              <span
                                className="ops-pill mt-1"
                                style={{
                                  backgroundColor: 'var(--color-bone)',
                                  color: 'var(--color-graphite)',
                                }}
                              >
                                No Booking
                              </span>
                            )}
                            {row.missing_owner_count > 0 && (
                              <span className="ops-pill ops-pill--peach ops-tabular mt-1">
                                {row.missing_owner_count} missing
                              </span>
                            )}
                          </td>
                          <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap align-top">
                            {!hasResortActivity(row)
                              ? '—'
                              : formatAed(row.customer_amount)}
                          </td>
                          <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap align-top">
                            {!hasResortActivity(row)
                              ? '—'
                              : formatAed(row.owner_amount)}
                          </td>
                          <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap align-top">
                            {!hasResortActivity(row)
                              ? '—'
                              : formatAed(row.extra_expense)}
                          </td>
                          <td
                            className="ops-tabular px-3 py-2.5 text-right font-semibold whitespace-nowrap align-top"
                            style={{
                              color:
                                row.profit >= 0
                                  ? 'var(--color-forest-ink)'
                                  : 'var(--color-deep-rust)',
                            }}
                          >
                            {!hasResortActivity(row)
                              ? '—'
                              : formatAed(row.profit)}
                          </td>
                          <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap align-top">
                            {formatStaysCount(row.stays)}
                          </td>
                          <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap align-top">
                            {row.priced_stays > 0
                              ? formatAed(row.avg_profit_per_stay)
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr
                        className="font-semibold"
                        style={{
                          backgroundColor: 'var(--color-sage)',
                          color: 'var(--color-forest-ink)',
                        }}
                      >
                        <td className="px-3 py-2.5 whitespace-nowrap">Total</td>
                        <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap">
                          {formatAed(breakdownTotals.customerAmount)}
                        </td>
                        <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap">
                          {formatAed(breakdownTotals.ownerAmount)}
                        </td>
                        <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap">
                          {formatAed(breakdownTotals.extraExpense)}
                        </td>
                        <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap">
                          {formatAed(breakdownTotals.profit)}
                        </td>
                        <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap">
                          {formatStaysCount(breakdownTotals.stays)}
                        </td>
                        <td className="ops-tabular px-3 py-2.5 text-right whitespace-nowrap">
                          {breakdownTotals.pricedStays > 0
                            ? formatAed(
                                breakdownTotals.profit /
                                  breakdownTotals.pricedStays
                              )
                            : '—'}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
