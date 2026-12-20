import type {
  CeoBookingProfitRow,
  CeoIntegritySummary,
  CeoMonthlyComparisonRow,
  CeoOverallSummary,
  CeoOverallYearResponse,
  CeoPropertyBreakdownRow,
  CeoYearlyComparisonResponse,
  CeoYearlyTotalRow,
  MonthlyChartPoint,
  YearlyComparisonMetric,
} from '../types/analytics';
import type { BookingStatus } from '../types/bookings';

export const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const YEAR_LINE_COLORS = [
  '#07503f', // Forest Ink
  '#7a261f', // Deep Rust
  '#2b6cb0', // Slate Blue
  '#9c6b19', // Warm Ochre
] as const;

export function getYearStrokeColor(index: number): string {
  return YEAR_LINE_COLORS[index % YEAR_LINE_COLORS.length];
}

function toNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const str = String(value);
  return str === '' ? null : str;
}

function normalizeStatus(value: unknown): BookingStatus {
  if (value === 'pending' || value === 'confirmed' || value === 'cancelled') {
    return value;
  }
  return 'confirmed';
}

export function normalizeOverallYearResponse(
  raw: unknown
): CeoOverallYearResponse {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const rawSummary = (obj.summary ?? {}) as Record<string, unknown>;
  const rawIntegrity = (obj.integrity ?? {}) as Record<string, unknown>;
  const rawProperties = Array.isArray(obj.properties) ? obj.properties : [];

  const summary: CeoOverallSummary = {
    year: toNumber(rawSummary.year, new Date().getFullYear()),
    as_of_date: String(rawSummary.as_of_date ?? ''),
    days_elapsed: toNumber(rawSummary.days_elapsed, 0),
    total_bookings: toNumber(rawSummary.total_bookings, 0),
    total_stays: toNumber(rawSummary.total_stays, 0),
    priced_stays: toNumber(rawSummary.priced_stays, 0),
    total_customer_amount: toNumber(rawSummary.total_customer_amount, 0),
    total_owner_amount: toNumber(rawSummary.total_owner_amount, 0),
    total_extra_expense: toNumber(rawSummary.total_extra_expense, 0),
    total_profit: toNumber(rawSummary.total_profit, 0),
    ytd_profit: toNumber(rawSummary.ytd_profit, 0),
    daily_profit: toNumber(rawSummary.daily_profit, 0),
    avg_profit_per_stay: toNumber(rawSummary.avg_profit_per_stay, 0),
  };

  const missingOwnerAmountCount = toNumber(
    rawIntegrity.missing_owner_amount_count,
    0
  );
  const completedUnpaidBalanceCount = toNumber(
    rawIntegrity.completed_unpaid_balance_count,
    0
  );

  const integrity: CeoIntegritySummary = {
    missing_owner_amount_count: missingOwnerAmountCount,
    completed_unpaid_balance_count: completedUnpaidBalanceCount,
    pending_no_advance_count: toNumber(
      rawIntegrity.pending_no_advance_count,
      0
    ),
    has_issues:
      typeof rawIntegrity.has_issues === 'boolean'
        ? rawIntegrity.has_issues
        : missingOwnerAmountCount > 0 || completedUnpaidBalanceCount > 0,
  };

  const properties: CeoPropertyBreakdownRow[] = rawProperties.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      property_id: toStringOrNull(row.property_id),
      property_name: String(row.property_name ?? 'Unassigned Property'),
      property_code: toStringOrNull(row.property_code),
      is_active:
        typeof row.is_active === 'boolean' ? row.is_active : null,
      owner_name: toStringOrNull(row.owner_name),
      booking_count: toNumber(row.booking_count, 0),
      stays: toNumber(row.stays, 0),
      priced_booking_count: toNumber(row.priced_booking_count, 0),
      priced_stays: toNumber(row.priced_stays, 0),
      missing_owner_count: toNumber(row.missing_owner_count, 0),
      customer_amount: toNumber(row.customer_amount, 0),
      owner_amount: toNumber(row.owner_amount, 0),
      extra_expense: toNumber(row.extra_expense, 0),
      profit: toNumber(row.profit, 0),
      avg_profit_per_stay: toNumber(row.avg_profit_per_stay, 0),
    };
  });

  return { summary, integrity, properties };
}

export function normalizeYearlyComparisonResponse(
  raw: unknown
): CeoYearlyComparisonResponse {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const rawYears = Array.isArray(obj.years) ? obj.years : [];
  const rawMonths = Array.isArray(obj.months) ? obj.months : [];
  const rawYearlyTotals = Array.isArray(obj.yearly_totals)
    ? obj.yearly_totals
    : [];

  const years = rawYears
    .map((y) => toNumber(y, NaN))
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => a - b);

  const months: CeoMonthlyComparisonRow[] = rawMonths.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      year: toNumber(row.year, 0),
      month: toNumber(row.month, 1),
      bookings_count: toNumber(row.bookings_count, 0),
      priced_bookings_count: toNumber(row.priced_bookings_count, 0),
      missing_owner_count: toNumber(row.missing_owner_count, 0),
      stays: toNumber(row.stays, 0),
      customer_amount: toNumber(row.customer_amount, 0),
      owner_amount: toNumber(row.owner_amount, 0),
      extra_expense: toNumber(row.extra_expense, 0),
      profit: toNumber(row.profit, 0),
      mtd_profit: toNumber(row.mtd_profit, 0),
      days_in_month: toNumber(row.days_in_month, 30),
      elapsed_days: toNumber(row.elapsed_days, 0),
      daily_profit: toNumber(row.daily_profit, 0),
      yoy_profit_pct: toNullableNumber(row.yoy_profit_pct),
      yoy_stays_pct: toNullableNumber(row.yoy_stays_pct),
    };
  });

  const yearly_totals: CeoYearlyTotalRow[] = rawYearlyTotals.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      year: toNumber(row.year, 0),
      bookings_count: toNumber(row.bookings_count, 0),
      stays: toNumber(row.stays, 0),
      profit: toNumber(row.profit, 0),
      ytd_profit: toNumber(row.ytd_profit, 0),
      days_elapsed: toNumber(row.days_elapsed, 0),
      daily_profit: toNumber(row.daily_profit, 0),
      yoy_profit_pct: toNullableNumber(row.yoy_profit_pct),
      yoy_stays_pct: toNullableNumber(row.yoy_stays_pct),
    };
  });

  return {
    as_of_date: String(obj.as_of_date ?? ''),
    years,
    months,
    yearly_totals,
  };
}

export function normalizeBookingProfitRows(
  raw: unknown
): CeoBookingProfitRow[] {
  if (!Array.isArray(raw)) return [];

  return raw.map((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    return {
      id: String(row.id ?? ''),
      booking_code: String(row.booking_code ?? ''),
      check_in_date: String(row.check_in_date ?? ''),
      check_out_date: String(row.check_out_date ?? ''),
      num_days: toNumber(row.num_days, 1),
      num_persons: toNumber(row.num_persons, 1),
      status: normalizeStatus(row.status),
      property_id: toStringOrNull(row.property_id),
      property_name: toStringOrNull(row.property_name),
      property_code: toStringOrNull(row.property_code),
      owner_id: toStringOrNull(row.owner_id),
      owner_name: toStringOrNull(row.owner_name),
      guest_name: String(row.guest_name ?? 'Unknown Guest'),
      company_name: toStringOrNull(row.company_name),
      phone: String(row.phone ?? ''),
      day_type_id: toStringOrNull(row.day_type_id),
      day_type_name: toStringOrNull(row.day_type_name),
      day_type_manual: Boolean(row.day_type_manual),
      customer_amount: toNumber(row.customer_amount, 0),
      advance_paid: toNumber(row.advance_paid, 0),
      total_paid: toNumber(row.total_paid, 0),
      pending_balance: toNumber(row.pending_balance, 0),
      final_amount_medium: String(row.final_amount_medium ?? 'cash'),
      extra_expense: toNumber(row.extra_expense, 0),
      extra_expense_description: toStringOrNull(row.extra_expense_description),
      owner_amount: toNullableNumber(row.owner_amount),
      resort_profit: toNullableNumber(row.resort_profit),
      total_profit: toNullableNumber(row.total_profit),
    };
  });
}

async function getSupabaseClient() {
  const { supabase } = await import('./supabase');
  return supabase;
}

export async function fetchCeoAvailableYears(): Promise<number[]> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.rpc('get_ceo_available_years');

  if (error) {
    throw new Error(error.message || 'Failed to load available analytics years.');
  }

  const list = Array.isArray(data) ? data : [];
  const years = Array.from(
    new Set(
      list
        .map((y) => Number(y))
        .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
    )
  ).sort((a, b) => b - a);

  if (years.length === 0) {
    const currentYear = new Date().getFullYear();
    return Array.from(new Set([2027, currentYear])).sort((a, b) => b - a);
  }

  return years;
}

export async function fetchCeoOverallYear(
  year: number
): Promise<CeoOverallYearResponse> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.rpc('get_ceo_overall_year', {
    p_year: year,
  });

  if (error) {
    throw new Error(
      error.message || `Failed to load overall analytics for ${year}.`
    );
  }

  return normalizeOverallYearResponse(data);
}

export async function fetchCeoYearlyComparison(
  years?: number[] | null
): Promise<CeoYearlyComparisonResponse> {
  const supabase = await getSupabaseClient();
  const payload =
    years && years.length > 0 ? { p_years: years } : { p_years: null };

  const { data, error } = await supabase.rpc(
    'get_ceo_yearly_comparison',
    payload
  );

  if (error) {
    throw new Error(
      error.message || 'Failed to load yearly comparison analytics.'
    );
  }

  return normalizeYearlyComparisonResponse(data);
}

export async function fetchCeoBookingProfitRows(
  year: number | null
): Promise<CeoBookingProfitRow[]> {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase.rpc('get_ceo_booking_profit_rows', {
    p_year: year,
  });

  if (error) {
    throw new Error(
      error.message || 'Failed to load booking profit ledger.'
    );
  }

  return normalizeBookingProfitRows(data);
}

/**
 * Builds a 12-row (Jan..Dec) chart series keyed by stringified year ("2026", "2027", ...)
 * for Recharts multi-year line charts.
 */
export function buildMonthlyChartSeries(
  data: CeoYearlyComparisonResponse,
  selectedYears: number[],
  metric: YearlyComparisonMetric
): MonthlyChartPoint[] {
  const byYearMonth = new Map<string, CeoMonthlyComparisonRow>();
  for (const row of data.months) {
    byYearMonth.set(`${row.year}-${row.month}`, row);
  }

  const orderedYears = Array.from(new Set(selectedYears)).sort((a, b) => a - b);

  return MONTH_SHORT_LABELS.map((monthLabel, index) => {
    const monthNum = index + 1;
    const point: MonthlyChartPoint = {
      month: monthNum,
      monthLabel,
    };

    for (const year of orderedYears) {
      const match = byYearMonth.get(`${year}-${monthNum}`);
      if (!match) {
        point[String(year)] = 0;
        continue;
      }

      if (metric === 'profit') {
        point[String(year)] = toNumber(match.profit, 0);
      } else if (metric === 'stays') {
        point[String(year)] = toNumber(match.stays, 0);
      } else {
        point[String(year)] = toNumber(match.daily_profit, 0);
      }
    }

    return point;
  });
}

export function formatYoYBadge(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const rounded = Math.round(pct * 10) / 10;
  if (Object.is(rounded, -0) || rounded === 0) {
    return '0.0%';
  }
  return rounded > 0 ? `+${rounded.toFixed(1)}%` : `${rounded.toFixed(1)}%`;
}

export function formatStaysCount(stays: number): string {
  if (!Number.isFinite(stays)) return '0';
  const rounded = Math.round(stays * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(1);
}

export function escapeCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  const raw = String(value);
  // Guard CSV formula-injection for text cells starting with =, +, -, @, tab, or CR
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;

  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

const CSV_HEADERS = [
  'Booking Code',
  'Check-in Date',
  'Check-out Date',
  'Days',
  'Guests',
  'Status',
  'Property',
  'Property Code',
  'Owner',
  'Guest Name',
  'Company',
  'Phone',
  'Day Type',
  'Day Type Mode',
  'Customer Amount (AED)',
  'Advance Paid (AED)',
  'Total Paid (AED)',
  'Pending Balance (AED)',
  'Final Amount Medium',
  'Extra Expense (AED)',
  'Extra Expense Note',
  'Owner Amount (AED)',
  'Resort Profit (AED)',
  'Total Profit (AED)',
] as const;

export function buildCeoBookingsCsv(rows: CeoBookingProfitRow[]): string {
  const headerLine = CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');

  const dataLines = rows.map((row) =>
    [
      row.booking_code,
      row.check_in_date,
      row.check_out_date,
      row.num_days,
      row.num_persons,
      row.status,
      row.property_name ?? 'Unassigned Property',
      row.property_code ?? '',
      row.owner_name ?? '',
      row.guest_name,
      row.company_name ?? '',
      row.phone,
      row.day_type_name ?? '',
      row.day_type_manual ? 'Manual' : 'Auto',
      row.customer_amount,
      row.advance_paid,
      row.total_paid,
      row.pending_balance,
      row.final_amount_medium,
      row.extra_expense,
      row.extra_expense_description ?? '',
      row.owner_amount,
      row.resort_profit,
      row.total_profit,
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',')
  );

  return [headerLine, ...dataLines].join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob(['\uFEFF' + csvContent], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
