import type { BookingStatus } from './bookings';

export type AnalyticsSubTab = 'overall' | 'yearly' | 'bookings';

export type YearlyComparisonMetric = 'profit' | 'stays' | 'daily_profit';

export interface CeoOverallSummary {
  year: number;
  as_of_date: string;
  days_elapsed: number;
  total_bookings: number;
  total_stays: number;
  priced_stays: number;
  total_customer_amount: number;
  total_owner_amount: number;
  total_extra_expense: number;
  total_profit: number;
  ytd_profit: number;
  daily_profit: number;
  avg_profit_per_stay: number;
}

export interface CeoIntegritySummary {
  missing_owner_amount_count: number;
  completed_unpaid_balance_count: number;
  pending_no_advance_count: number;
  has_issues: boolean;
}

export interface CeoPropertyBreakdownRow {
  property_id: string | null;
  property_name: string;
  property_code: string | null;
  is_active: boolean | null;
  owner_name: string | null;
  booking_count: number;
  stays: number;
  priced_booking_count: number;
  priced_stays: number;
  missing_owner_count: number;
  customer_amount: number;
  owner_amount: number;
  extra_expense: number;
  profit: number;
  avg_profit_per_stay: number;
}

export interface CeoOverallYearResponse {
  summary: CeoOverallSummary;
  integrity: CeoIntegritySummary;
  properties: CeoPropertyBreakdownRow[];
}

export interface CeoMonthlyComparisonRow {
  year: number;
  month: number;
  bookings_count: number;
  priced_bookings_count: number;
  missing_owner_count: number;
  stays: number;
  customer_amount: number;
  owner_amount: number;
  extra_expense: number;
  profit: number;
  mtd_profit: number;
  days_in_month: number;
  elapsed_days: number;
  daily_profit: number;
  yoy_profit_pct: number | null;
  yoy_stays_pct: number | null;
}

export interface CeoYearlyTotalRow {
  year: number;
  bookings_count: number;
  stays: number;
  profit: number;
  ytd_profit: number;
  days_elapsed: number;
  daily_profit: number;
  yoy_profit_pct: number | null;
  yoy_stays_pct: number | null;
}

export interface CeoYearlyComparisonResponse {
  as_of_date: string;
  years: number[];
  months: CeoMonthlyComparisonRow[];
  yearly_totals: CeoYearlyTotalRow[];
}

export interface CeoBookingProfitRow {
  id: string;
  booking_code: string;
  check_in_date: string;
  check_out_date: string;
  num_days: number;
  num_persons: number;
  status: BookingStatus;
  property_id: string | null;
  property_name: string | null;
  property_code: string | null;
  owner_id: string | null;
  owner_name: string | null;
  guest_name: string;
  company_name: string | null;
  phone: string;
  day_type_id: string | null;
  day_type_name: string | null;
  day_type_manual: boolean;
  customer_amount: number;
  advance_paid: number;
  total_paid: number;
  pending_balance: number;
  final_amount_medium: string;
  extra_expense: number;
  extra_expense_description: string | null;
  owner_amount: number | null;
  resort_profit: number | null;
  total_profit: number | null;
}

export interface MonthlyChartPoint {
  month: number;
  monthLabel: string;
  [yearKey: string]: number | string | null;
}
