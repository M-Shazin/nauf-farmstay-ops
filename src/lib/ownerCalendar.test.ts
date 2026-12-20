import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_OWNER_PENDING_FILTER,
  buildOwnerCalendarMonth,
  filterOwnerPendingBookings,
  formatCompactCalendarAmount,
  formatDaysLabel,
  getOwnerDatePresetRange,
  hasActiveOwnerPendingFilter,
} from './ownerCalendar.ts';
import type {
  OwnerPayoutStatus,
  OwnerPropertyBooking,
} from '../types/ownerAmounts.ts';

function makeBooking(
  overrides: Partial<OwnerPropertyBooking> = {}
): OwnerPropertyBooking {
  const ownerAmount =
    overrides.owner_amount !== undefined ? overrides.owner_amount : 1500;
  const isPaid = overrides.is_paid ?? false;
  const payoutStatus: OwnerPayoutStatus =
    overrides.payout_status ??
    (isPaid ? 'paid' : ownerAmount === null ? 'not_set' : 'unpaid');

  return {
    id: 'bk-1',
    booking_code: '01-26',
    property_id: 'prop-1',
    property_name: 'Palm Villa',
    guest_name: 'Aisha',
    company_name: null,
    check_in_date: '2026-12-08',
    check_out_date: '2026-12-09',
    num_days: 1,
    status: 'confirmed',
    created_at: '2026-12-01T10:00:00Z',
    owner_amount: ownerAmount,
    customer_amount: 2000,
    is_paid: isPaid,
    payout_status: payoutStatus,
    transfer_id: isPaid ? 'tr-1' : null,
    ...overrides,
  };
}

test('formatDaysLabel formats half-day, single day, and multi-day labels', () => {
  assert.equal(formatDaysLabel(0.5), 'Half-Day');
  assert.equal(formatDaysLabel(1), '1 Day');
  assert.equal(formatDaysLabel(2), '2 Days');
  assert.equal(formatDaysLabel(5), '5 Days');
});

test('formatCompactCalendarAmount formats compact numbers cleanly', () => {
  assert.equal(formatCompactCalendarAmount(0), '0');
  assert.equal(formatCompactCalendarAmount(750), '750');
  assert.equal(formatCompactCalendarAmount(1200), '1,200');
  assert.equal(formatCompactCalendarAmount(1200.0), '1,200');
  assert.equal(formatCompactCalendarAmount(1200.5), '1,200.5');
  assert.equal(formatCompactCalendarAmount(1200.25), '1,200.25');
  assert.equal(formatCompactCalendarAmount(99999), '99,999');
  assert.equal(formatCompactCalendarAmount(100000), '100k');
  assert.equal(formatCompactCalendarAmount(125500), '125.5k');
  assert.equal(formatCompactCalendarAmount(1000000), '1M');
  assert.equal(formatCompactCalendarAmount(1200000), '1.2M');
});

test('getOwnerDatePresetRange handles current month and Jan->Dec year rollover', () => {
  const janRef = new Date(2026, 0, 15);
  assert.deepEqual(getOwnerDatePresetRange('this_month', janRef), {
    from: '2026-01-01',
    to: '2026-01-31',
  });
  assert.deepEqual(getOwnerDatePresetRange('last_month', janRef), {
    from: '2025-12-01',
    to: '2025-12-31',
  });

  const leapMarchRef = new Date(2024, 2, 10);
  assert.deepEqual(getOwnerDatePresetRange('last_month', leapMarchRef), {
    from: '2024-02-01',
    to: '2024-02-29',
  });
});

test('filterOwnerPendingBookings filters by date range and missing owner amount', () => {
  const bookings = [
    makeBooking({ id: 'b1', check_in_date: '2026-11-28', owner_amount: 1000 }),
    makeBooking({ id: 'b2', check_in_date: '2026-12-05', owner_amount: null }),
    makeBooking({ id: 'b3', check_in_date: '2026-12-10', owner_amount: 1800 }),
    makeBooking({ id: 'b4', check_in_date: '2026-12-20', owner_amount: null }),
  ];

  assert.equal(hasActiveOwnerPendingFilter(DEFAULT_OWNER_PENDING_FILTER), false);
  assert.equal(
    filterOwnerPendingBookings(bookings, DEFAULT_OWNER_PENDING_FILTER).length,
    4
  );

  const customRangeFilter = {
    preset: 'custom' as const,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-15',
    onlyMissingAmount: false,
  };
  assert.equal(hasActiveOwnerPendingFilter(customRangeFilter), true);
  assert.deepEqual(
    filterOwnerPendingBookings(bookings, customRangeFilter).map((b) => b.id),
    ['b2', 'b3']
  );

  const missingOnlyFilter = {
    ...customRangeFilter,
    onlyMissingAmount: true,
  };
  assert.deepEqual(
    filterOwnerPendingBookings(bookings, missingOnlyFilter).map((b) => b.id),
    ['b2']
  );
});

test('buildOwnerCalendarMonth handles single-day and half-day stays', () => {
  // Dec 2026: Dec 1 is Tuesday (col 3)
  const halfDay = makeBooking({
    id: 'bk-half',
    booking_code: '01-26',
    check_in_date: '2026-12-02',
    check_out_date: '2026-12-02',
    num_days: 0.5,
  });
  const singleDay = makeBooking({
    id: 'bk-one',
    booking_code: '02-26',
    check_in_date: '2026-12-04',
    check_out_date: '2026-12-05',
    num_days: 1,
    is_paid: true,
    payout_status: 'paid',
  });

  const result = buildOwnerCalendarMonth(2026, 11, [halfDay, singleDay]);
  assert.equal(result.weeks.length, 5);
  assert.equal(result.weeks[0].days.length, 7);
  assert.equal(result.weeks[0].days[0].kind, 'empty');
  assert.equal(result.weeks[0].days[1].kind, 'empty');

  const dec2 = result.weeks[0].days[3];
  assert.equal(dec2.kind, 'day');
  if (dec2.kind === 'day') {
    assert.equal(dec2.isoDate, '2026-12-02');
    assert.equal(dec2.primaryStatus, 'unpaid');
    assert.equal(dec2.isRangeStart, false);
    assert.equal(dec2.isRangeMiddle, false);
    assert.equal(dec2.isRangeEnd, false);
  }

  assert.equal(result.weeks[0].segments.length, 2);
  assert.deepEqual(
    result.weeks[0].segments.map((s) => ({
      key: s.key,
      startCol: s.startCol,
      spanCols: s.spanCols,
      lane: s.lane,
      startsInWeek: s.startsInWeek,
      endsInWeek: s.endsInWeek,
      showLabel: s.showLabel,
    })),
    [
      {
        key: 'bk-half-w0',
        startCol: 4,
        spanCols: 1,
        lane: 0,
        startsInWeek: true,
        endsInWeek: true,
        showLabel: true,
      },
      {
        key: 'bk-one-w0',
        startCol: 6,
        spanCols: 1,
        lane: 0,
        startsInWeek: true,
        endsInWeek: true,
        showLabel: true,
      },
    ]
  );
});

test('buildOwnerCalendarMonth handles multi-day stays in one week and wrapping Sat->Sun', () => {
  // Week 1 of Dec 2026 is Dec 6 (Sun) .. Dec 12 (Sat)
  // Dec 7..Dec 9 (3 days) stays inside Week 1
  const inWeekStay = makeBooking({
    id: 'bk-in-week',
    booking_code: '10-26',
    check_in_date: '2026-12-07',
    check_out_date: '2026-12-10',
    num_days: 3,
  });

  // Dec 11 (Fri) for 4 days -> Dec 11, Dec 12 (Week 1) + Dec 13, Dec 14 (Week 2)
  const wrappingStay = makeBooking({
    id: 'bk-wrap',
    booking_code: '11-26',
    check_in_date: '2026-12-11',
    check_out_date: '2026-12-15',
    num_days: 4,
    owner_amount: null,
    payout_status: 'not_set',
  });

  const result = buildOwnerCalendarMonth(2026, 11, [inWeekStay, wrappingStay]);

  // Verify day range flags for Dec 7-9
  const dec7 = result.weeks[1].days[1];
  const dec8 = result.weeks[1].days[2];
  const dec9 = result.weeks[1].days[3];
  assert.equal(dec7.kind === 'day' && dec7.isRangeStart, true);
  assert.equal(dec7.kind === 'day' && dec7.isRangeMiddle, false);
  assert.equal(dec8.kind === 'day' && dec8.isRangeMiddle, true);
  assert.equal(dec9.kind === 'day' && dec9.isRangeEnd, true);

  // Verify week 1 and week 2 segments for wrapping stay
  assert.equal(result.weeks[1].segments.length, 2);
  assert.deepEqual(
    result.weeks[1].segments.map((s) => ({
      id: s.booking.id,
      startCol: s.startCol,
      spanCols: s.spanCols,
      startsInWeek: s.startsInWeek,
      endsInWeek: s.endsInWeek,
      showLabel: s.showLabel,
    })),
    [
      {
        id: 'bk-in-week',
        startCol: 2,
        spanCols: 3,
        startsInWeek: true,
        endsInWeek: true,
        showLabel: true,
      },
      {
        id: 'bk-wrap',
        startCol: 6,
        spanCols: 2,
        startsInWeek: true,
        endsInWeek: false,
        showLabel: true,
      },
    ]
  );

  assert.equal(result.weeks[2].segments.length, 1);
  assert.deepEqual(
    {
      id: result.weeks[2].segments[0].booking.id,
      startCol: result.weeks[2].segments[0].startCol,
      spanCols: result.weeks[2].segments[0].spanCols,
      startsInWeek: result.weeks[2].segments[0].startsInWeek,
      endsInWeek: result.weeks[2].segments[0].endsInWeek,
      showLabel: result.weeks[2].segments[0].showLabel,
    },
    {
      id: 'bk-wrap',
      startCol: 1,
      spanCols: 2,
      startsInWeek: false,
      endsInWeek: true,
      showLabel: false,
    }
  );
});

test('buildOwnerCalendarMonth handles previous-month spillover without double-counting summary', () => {
  // Nov 29, 2026 for 4 days -> Nov 29, Nov 30, Dec 1, Dec 2
  const spillover = makeBooking({
    id: 'bk-prev',
    booking_code: '99-26',
    check_in_date: '2026-11-29',
    check_out_date: '2026-12-03',
    num_days: 4,
    owner_amount: 2000,
    payout_status: 'unpaid',
  });

  const decBooking = makeBooking({
    id: 'bk-dec',
    booking_code: '12-26',
    check_in_date: '2026-12-10',
    check_out_date: '2026-12-11',
    num_days: 1,
    owner_amount: 1000,
    is_paid: true,
    payout_status: 'paid',
  });

  const result = buildOwnerCalendarMonth(2026, 11, [spillover, decBooking]);

  // First visible segment in Dec should showLabel=true, startsInWeek=false, endsInWeek=true
  assert.equal(result.weeks[0].segments.length, 1);
  const seg = result.weeks[0].segments[0];
  assert.equal(seg.booking.id, 'bk-prev');
  assert.equal(seg.startCol, 3); // Tuesday Dec 1
  assert.equal(seg.spanCols, 2); // Dec 1..2
  assert.equal(seg.startsInWeek, false);
  assert.equal(seg.endsInWeek, true);
  assert.equal(seg.showLabel, true);

  const dec1 = result.weeks[0].days[2];
  const dec2 = result.weeks[0].days[3];
  assert.equal(dec1.kind === 'day' && dec1.isRangeMiddle, true);
  assert.equal(dec2.kind === 'day' && dec2.isRangeEnd, true);

  // Summary only counts confirmed bookings whose check_in_date is in Dec 2026
  assert.deepEqual(result.summary, {
    bookingCount: 1,
    notSetCount: 0,
    unpaidCount: 0,
    paidCount: 1,
    totalSetAmount: 1000,
  });
});

test('buildOwnerCalendarMonth assigns overlapping lanes and primaryStatus precedence + summary', () => {
  // Overlap on Dec 15-16 (Week 2: Dec 13..Dec 19)
  const paidBooking = makeBooking({
    id: 'bk-paid',
    booking_code: '20-26',
    check_in_date: '2026-12-15',
    check_out_date: '2026-12-17',
    num_days: 2,
    owner_amount: 1200,
    is_paid: true,
    payout_status: 'paid',
  });
  const unpaidBooking = makeBooking({
    id: 'bk-unpaid',
    booking_code: '21-26',
    check_in_date: '2026-12-15',
    check_out_date: '2026-12-16',
    num_days: 1,
    owner_amount: 800,
    is_paid: false,
    payout_status: 'unpaid',
  });
  const notSetBooking = makeBooking({
    id: 'bk-notset',
    booking_code: '22-26',
    check_in_date: '2026-12-16',
    check_out_date: '2026-12-17',
    num_days: 1,
    owner_amount: null,
    is_paid: false,
    payout_status: 'not_set',
  });

  const result = buildOwnerCalendarMonth(2026, 11, [
    unpaidBooking,
    paidBooking,
    notSetBooking,
  ]);

  const week2 = result.weeks[2];
  assert.equal(week2.laneCount, 2);
  // Segment sorting: startCol asc, spanCols desc, booking_code asc
  // bk-paid (startCol 3, spanCols 2) -> lane 0
  // bk-unpaid (startCol 3, spanCols 1) -> lane 1
  // bk-notset (startCol 4, spanCols 1) -> lane 1 (since lane 0 ends at col 4)
  assert.deepEqual(
    week2.segments.map((s) => ({
      id: s.booking.id,
      lane: s.lane,
      startCol: s.startCol,
      spanCols: s.spanCols,
    })),
    [
      { id: 'bk-paid', lane: 0, startCol: 3, spanCols: 2 },
      { id: 'bk-unpaid', lane: 1, startCol: 3, spanCols: 1 },
      { id: 'bk-notset', lane: 1, startCol: 4, spanCols: 1 },
    ]
  );

  // primaryStatus precedence: not_set > unpaid > paid
  const dec15 = week2.days[2];
  const dec16 = week2.days[3];
  assert.equal(dec15.kind === 'day' && dec15.primaryStatus, 'unpaid');
  assert.equal(dec16.kind === 'day' && dec16.primaryStatus, 'not_set');
  assert.equal(result.bookingsByDate['2026-12-15'].length, 2);
  assert.equal(result.bookingsByDate['2026-12-16'].length, 2);

  assert.deepEqual(result.summary, {
    bookingCount: 3,
    notSetCount: 1,
    unpaidCount: 1,
    paidCount: 1,
    totalSetAmount: 2000,
  });
});

test('buildOwnerCalendarMonth plots unmatched pre-paid dates and excludes matched ones', () => {
  const unmatched = {
    id: 'pp-1',
    property_id: 'prop-1',
    transfer_id: 'tr-1',
    stay_date: '2026-12-31',
    allocated_amount: 3500,
    matched_booking_id: null,
    matched_booking_code: null,
    matched_at: null,
    notes: 'NYE hold',
    created_at: '2026-12-01T10:00:00Z',
  };
  const matched = {
    id: 'pp-2',
    property_id: 'prop-1',
    transfer_id: 'tr-1',
    stay_date: '2026-12-20',
    allocated_amount: 2000,
    matched_booking_id: 'bk-paid',
    matched_booking_code: '50-26',
    matched_at: '2026-12-10T10:00:00Z',
    notes: null,
    created_at: '2026-12-01T10:00:00Z',
  };

  const result = buildOwnerCalendarMonth(2026, 11, [], [unmatched, matched]);

  assert.equal(result.prepaidByDate['2026-12-31']?.length, 1);
  assert.equal(result.prepaidByDate['2026-12-31']?.[0].allocated_amount, 3500);
  assert.equal(result.prepaidByDate['2026-12-20'], undefined);

  const dec31 = result.weeks
    .flatMap((w) => w.days)
    .find((d) => d.kind === 'day' && d.isoDate === '2026-12-31');
  assert.ok(dec31 && dec31.kind === 'day');
  assert.equal(dec31.prepaidDates.length, 1);
  assert.equal(dec31.primaryStatus, null);
  // Unmatched Dec 31 (3,500) is included; matched Dec 20 (2,000) is excluded to avoid double-counting
  assert.equal(result.summary.totalSetAmount, 3500);
});
