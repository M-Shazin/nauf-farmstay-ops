import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCeoBookingsCsv,
  buildMonthlyChartSeries,
  escapeCsvCell,
  formatStaysCount,
  formatYoYBadge,
  normalizeBookingProfitRows,
  normalizeOverallYearResponse,
  normalizeYearlyComparisonResponse,
} from './analytics.ts';
import type {
  CeoBookingProfitRow,
  CeoYearlyComparisonResponse,
} from '../types/analytics.ts';

function makeComparisonData(): CeoYearlyComparisonResponse {
  return {
    as_of_date: '2026-12-15',
    years: [2026, 2027],
    months: [
      {
        year: 2026,
        month: 1,
        bookings_count: 10,
        priced_bookings_count: 10,
        missing_owner_count: 0,
        stays: 12.5,
        customer_amount: 30000,
        owner_amount: 18000,
        extra_expense: 500,
        profit: 11500,
        mtd_profit: 11500,
        days_in_month: 31,
        elapsed_days: 31,
        daily_profit: 370.97,
        yoy_profit_pct: null,
        yoy_stays_pct: null,
      },
      {
        year: 2026,
        month: 12,
        bookings_count: 5,
        priced_bookings_count: 4,
        missing_owner_count: 1,
        stays: 6,
        customer_amount: 15000,
        owner_amount: 9000,
        extra_expense: 200,
        profit: 5800,
        mtd_profit: 4200,
        days_in_month: 31,
        elapsed_days: 15,
        daily_profit: 280,
        yoy_profit_pct: null,
        yoy_stays_pct: null,
      },
      {
        year: 2027,
        month: 1,
        bookings_count: 4,
        priced_bookings_count: 4,
        missing_owner_count: 0,
        stays: 5,
        customer_amount: 14000,
        owner_amount: 8000,
        extra_expense: 0,
        profit: 6000,
        mtd_profit: 0,
        days_in_month: 31,
        elapsed_days: 0,
        daily_profit: 0,
        yoy_profit_pct: -47.8,
        yoy_stays_pct: -60,
      },
    ],
    yearly_totals: [
      {
        year: 2026,
        bookings_count: 15,
        stays: 18.5,
        profit: 17300,
        ytd_profit: 15700,
        days_elapsed: 349,
        daily_profit: 44.99,
        yoy_profit_pct: null,
        yoy_stays_pct: null,
      },
      {
        year: 2027,
        bookings_count: 4,
        stays: 5,
        profit: 6000,
        ytd_profit: 0,
        days_elapsed: 0,
        daily_profit: 0,
        yoy_profit_pct: -65.3,
        yoy_stays_pct: -73,
      },
    ],
  };
}

function makeProfitRow(
  overrides: Partial<CeoBookingProfitRow> = {}
): CeoBookingProfitRow {
  return {
    id: 'bk-1',
    booking_code: '24-26',
    check_in_date: '2026-12-10',
    check_out_date: '2026-12-11',
    num_days: 1,
    num_persons: 8,
    status: 'confirmed',
    property_id: 'prop-1',
    property_name: 'Al Bateen Villa',
    property_code: 'ABV',
    owner_id: 'own-1',
    owner_name: 'Rashid',
    guest_name: 'Omar Ali',
    company_name: null,
    phone: '+971501234567',
    day_type_id: 'dt-1',
    day_type_name: 'Working Day',
    day_type_manual: false,
    customer_amount: 2500,
    advance_paid: 1000,
    total_paid: 2500,
    pending_balance: 0,
    final_amount_medium: 'bank_transfer',
    extra_expense: 150,
    extra_expense_description: 'Pool heating',
    owner_amount: 1600,
    resort_profit: 900,
    total_profit: 750,
    ...overrides,
  };
}

test('buildMonthlyChartSeries produces 12 Jan..Dec rows keyed by selected years', () => {
  const data = makeComparisonData();

  const profitSeries = buildMonthlyChartSeries(data, [2027, 2026], 'profit');
  assert.equal(profitSeries.length, 12);
  assert.equal(profitSeries[0].monthLabel, 'Jan');
  assert.equal(profitSeries[0]['2026'], 11500);
  assert.equal(profitSeries[0]['2027'], 6000);
  assert.equal(profitSeries[1].monthLabel, 'Feb');
  assert.equal(profitSeries[1]['2026'], 0);
  assert.equal(profitSeries[1]['2027'], 0);
  assert.equal(profitSeries[11].monthLabel, 'Dec');
  assert.equal(profitSeries[11]['2026'], 5800);

  const staysSeries = buildMonthlyChartSeries(data, [2026], 'stays');
  assert.equal(staysSeries[0]['2026'], 12.5);
  assert.equal(staysSeries[11]['2026'], 6);
  assert.equal('2027' in staysSeries[0], false);

  const dailySeries = buildMonthlyChartSeries(data, [2026, 2027], 'daily_profit');
  assert.equal(dailySeries[0]['2026'], 370.97);
  assert.equal(dailySeries[11]['2026'], 280);
  assert.equal(dailySeries[0]['2027'], 0);
});

test('formatYoYBadge formats positive, negative, zero, and null percentages', () => {
  assert.equal(formatYoYBadge(14.24), '+14.2%');
  assert.equal(formatYoYBadge(-8.54), '-8.5%');
  assert.equal(formatYoYBadge(0), '0.0%');
  assert.equal(formatYoYBadge(-0.02), '0.0%');
  assert.equal(formatYoYBadge(null), '—');
  assert.equal(formatYoYBadge(Number.NaN), '—');
});

test('formatStaysCount formats whole numbers without decimal and half-days with .5', () => {
  assert.equal(formatStaysCount(64), '64');
  assert.equal(formatStaysCount(64.0), '64');
  assert.equal(formatStaysCount(64.5), '64.5');
  assert.equal(formatStaysCount(0.5), '0.5');
  assert.equal(formatStaysCount(0), '0');
  assert.equal(formatStaysCount(Number.NaN), '0');
});

test('escapeCsvCell handles RFC-4180 quoting and guards formula-injection prefixes', () => {
  assert.equal(escapeCsvCell(null), '');
  assert.equal(escapeCsvCell(undefined), '');
  assert.equal(escapeCsvCell(-250), '-250');
  assert.equal(escapeCsvCell(true), 'Yes');
  assert.equal(escapeCsvCell(false), 'No');

  assert.equal(escapeCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeCsvCell('+971501234567'), "'+971501234567");
  assert.equal(escapeCsvCell('-cmd|calc'), "'-cmd|calc");
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");

  assert.equal(escapeCsvCell('Al Bateen, Villa'), '"Al Bateen, Villa"');
  assert.equal(escapeCsvCell('Say "Hi"'), '"Say ""Hi"""');
  assert.equal(escapeCsvCell('Line 1\nLine 2'), '"Line 1\nLine 2"');
  assert.equal(escapeCsvCell('=CMD("a,b")'), '"\'=CMD(""a,b"")"');
});

test('buildCeoBookingsCsv outputs header + properly escaped booking rows', () => {
  const csv = buildCeoBookingsCsv([
    makeProfitRow({
      guest_name: '=HACK',
      company_name: 'Acme, "LLC"',
      extra_expense_description: 'Ice\nCharcoal',
      total_profit: -120,
    }),
    makeProfitRow({
      id: 'bk-2',
      booking_code: '25-26',
      status: 'cancelled',
      owner_amount: null,
      resort_profit: null,
      total_profit: null,
    }),
  ]);

  const lines = csv.split('\r\n');
  assert.ok(lines[0].startsWith('Booking Code,Check-in Date,'));
  assert.equal(lines[0].includes('Verified'), false);
  assert.ok(csv.includes("'=HACK"));
  assert.ok(csv.includes('"Acme, ""LLC"""'));
  assert.ok(csv.includes('"Ice\nCharcoal"'));
  assert.ok(csv.includes(',1600,900,-120\r\n'));
  assert.ok(csv.endsWith(',,,'));
});

test('RPC normalizers safely coerce numeric strings and preserve nulls', () => {
  const overall = normalizeOverallYearResponse({
    summary: {
      year: '2026',
      as_of_date: '2026-12-15',
      days_elapsed: '349',
      total_bookings: '40',
      total_stays: '45.5',
      priced_stays: '42.5',
      total_customer_amount: '100000.50',
      total_owner_amount: '60000',
      total_extra_expense: '1500',
      total_profit: '38500.50',
      ytd_profit: '35000',
      daily_profit: '100.29',
      avg_profit_per_stay: '905.89',
    },
    integrity: {
      missing_owner_amount_count: '2',
      completed_unpaid_balance_count: '1',
      pending_no_advance_count: '0',
      has_issues: true,
    },
    properties: [
      {
        property_id: 'p1',
        property_name: 'Villa 1',
        property_code: 'V1',
        is_active: true,
        owner_name: 'Ali',
        booking_count: '12',
        stays: '13.5',
        priced_booking_count: '11',
        priced_stays: '12.5',
        missing_owner_count: '1',
        customer_amount: '30000',
        owner_amount: '18000',
        extra_expense: '500',
        profit: '11500',
        avg_profit_per_stay: '920',
      },
    ],
  });

  assert.equal(overall.summary.year, 2026);
  assert.equal(overall.summary.total_stays, 45.5);
  assert.equal(overall.summary.total_profit, 38500.5);
  assert.equal(overall.integrity.missing_owner_amount_count, 2);
  assert.equal(overall.properties[0].stays, 13.5);

  const yearly = normalizeYearlyComparisonResponse({
    as_of_date: '2026-12-15',
    years: ['2027', '2026'],
    months: [
      {
        year: '2026',
        month: '3',
        bookings_count: '5',
        stays: '5.5',
        profit: '5000',
        daily_profit: '161.29',
        yoy_profit_pct: null,
        yoy_stays_pct: '12.5',
      },
    ],
    yearly_totals: [
      {
        year: '2026',
        bookings_count: '5',
        stays: '5.5',
        profit: '5000',
        ytd_profit: '5000',
        days_elapsed: '349',
        daily_profit: '14.33',
        yoy_profit_pct: null,
        yoy_stays_pct: null,
      },
    ],
  });

  assert.deepEqual(yearly.years, [2026, 2027]);
  assert.equal(yearly.months[0].stays, 5.5);
  assert.equal(yearly.months[0].yoy_profit_pct, null);
  assert.equal(yearly.months[0].yoy_stays_pct, 12.5);

  const rows = normalizeBookingProfitRows([
    {
      id: 'b1',
      booking_code: '01-26',
      status: 'confirmed',
      num_days: '0.5',
      customer_amount: '2000',
      extra_expense: '100',
      owner_amount: null,
      resort_profit: null,
      total_profit: null,
    },
  ]);

  assert.equal(rows[0].num_days, 0.5);
  assert.equal(rows[0].owner_amount, null);
  assert.equal(rows[0].resort_profit, null);
  assert.equal(rows[0].total_profit, null);
});

test('buildCeoBookingsCsv and normalizeBookingProfitRows handle active cancelled bookings with retained income and negative profit', () => {
  const normalized = normalizeBookingProfitRows([
    {
      id: 'bk-cancel-1',
      booking_code: '1533/26',
      status: 'cancelled',
      num_days: '1',
      customer_amount: '500',
      advance_paid: '500',
      total_paid: '500',
      pending_balance: '0',
      extra_expense: '0',
      owner_amount: '1000',
      resort_profit: '-500',
      total_profit: '-500',
    },
    {
      id: 'bk-cancel-2',
      booking_code: '1819/26',
      status: 'cancelled',
      num_days: '1',
      customer_amount: '250',
      advance_paid: '250',
      total_paid: '250',
      pending_balance: '0',
      extra_expense: '0',
      owner_amount: null,
      resort_profit: '250',
      total_profit: '250',
    },
  ]);

  assert.equal(normalized[0].total_paid, 500);
  assert.equal(normalized[0].pending_balance, 0);
  assert.equal(normalized[0].owner_amount, 1000);
  assert.equal(normalized[0].total_profit, -500);

  assert.equal(normalized[1].owner_amount, null);
  assert.equal(normalized[1].resort_profit, 250);
  assert.equal(normalized[1].total_profit, 250);

  const csv = buildCeoBookingsCsv(normalized);
  assert.ok(csv.includes('1533/26'));
  assert.ok(csv.includes(',1000,-500,-500'));
  assert.ok(csv.includes('1819/26'));
  assert.ok(csv.includes(',,250,250'));
});
