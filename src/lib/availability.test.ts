import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBookingListTurnovers,
  evaluateCalendarDay,
  evaluateCandidateBlock,
  evaluateCandidateStay,
  formatGapDuration,
  formatTime12h,
  getItemsTouchingDate,
  getPropertyDefaultTimes,
  getStayCoveredDates,
  parsePropertyTimeTo24h,
} from './availability.ts';
import type {
  BookingListItem,
  PropertyBlockRecord,
  PropertyBookingSlot,
} from '../types/bookings.ts';

function makeSlot(overrides: Partial<PropertyBookingSlot>): PropertyBookingSlot {
  return {
    id: 'slot-1',
    booking_code: '24-26',
    property_id: 'prop-1',
    check_in_date: '2026-12-15',
    check_in_time: '15:00',
    check_out_date: '2026-12-16',
    check_out_time: '12:00',
    num_days: 1,
    status: 'confirmed',
    guest_name: 'Ahmed',
    ...overrides,
  };
}

function makeBookingItem(overrides: Partial<BookingListItem>): BookingListItem {
  return {
    id: 'b-1',
    booking_code: '24-26',
    customer_id: 'c-1',
    property_id: 'prop-1',
    check_in_date: '2026-12-15',
    check_in_time: '15:00',
    num_days: 1,
    check_out_date: '2026-12-16',
    check_out_time: '12:00',
    num_persons: 10,
    customer_amount: 2000,
    final_amount_medium: 'Cash',
    extra_expense: 0,
    extra_expense_description: null,
    status: 'confirmed',
    day_type_id: 'dt-working',
    day_type_manual: false,
    day_type: {
      id: 'dt-working',
      slug: 'working_day',
      name: 'Working Day',
      is_system: true,
    },
    created_by: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    customer: {
      id: 'c-1',
      guest_name: 'Ahmed',
      phone: '+971500000001',
      company_name: null,
      google_contact_resource_name: null,
      legacy_google_contact_name: null,
      legacy_property_codes: '',
      legacy_check_in_dates: '',
      legacy_snapshot_captured: false,
      created_at: '2026-12-01T00:00:00Z',
    },
    property: {
      id: 'prop-1',
      name: 'Villa Palm',
      property_code: 'VP',
      is_active: true,
      check_in: '3:00 PM',
      check_out: '12:00 PM',
    },
    payments: [],
    total_paid: 0,
    pending_balance: 2000,
    ...overrides,
  };
}

test('parsePropertyTimeTo24h & formatTime12h handle AM/PM and DB time formats', () => {
  assert.equal(parsePropertyTimeTo24h('3:00 PM', '15:00'), '15:00');
  assert.equal(parsePropertyTimeTo24h('12:00 PM', '12:00'), '12:00');
  assert.equal(parsePropertyTimeTo24h('12:00 AM', '12:00'), '00:00');
  assert.equal(parsePropertyTimeTo24h('9:30 am', '15:00'), '09:30');
  assert.equal(parsePropertyTimeTo24h('15:00:00', '15:00'), '15:00');
  assert.equal(parsePropertyTimeTo24h('invalid', '15:00'), '15:00');

  assert.equal(formatTime12h('15:00'), '3:00 PM');
  assert.equal(formatTime12h('12:00'), '12:00 PM');
  assert.equal(formatTime12h('00:00'), '12:00 AM');
  assert.equal(formatTime12h('09:30'), '9:30 AM');
});

test('formatGapDuration produces readable hours and minutes labels', () => {
  assert.equal(formatGapDuration(0), '0 min (back-to-back)');
  assert.equal(formatGapDuration(45), '45 min');
  assert.equal(formatGapDuration(60), '1 hr');
  assert.equal(formatGapDuration(90), '1 hr 30 min');
});

test('getPropertyDefaultTimes respects property defaults and Half-Day mode', () => {
  const prop = {
    id: 'p1',
    name: 'Oasis',
    property_code: 'O',
    is_active: true,
    check_in: '3:00 PM',
    check_out: '12:00 PM',
  };
  assert.deepEqual(getPropertyDefaultTimes(prop, false), {
    checkInTime: '15:00',
    checkOutTime: '12:00',
  });
  assert.deepEqual(getPropertyDefaultTimes(prop, true), {
    checkInTime: '15:00',
    checkOutTime: '23:00',
  });
});

test('standard turnover (12:00 PM checkout -> 3:00 PM checkin) is available with no warning', () => {
  const existing = [makeSlot({})];
  const res = evaluateCandidateStay({
    checkInDate: '2026-12-16',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(res.isValidWindow, true);
  assert.equal(res.conflicts.length, 0);
  assert.equal(res.tightTurnovers.length, 0);
});

test('early check-in before previous check-out (11:00 AM vs 12:00 PM) is strictly blocked', () => {
  const existing = [makeSlot({})];
  const res = evaluateCandidateStay({
    checkInDate: '2026-12-16',
    checkInTime: '11:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0].booking_code, '24-26');
});

test('tight turnover (0 min and 1 hr 30 min) is allowed with warning; 2 hr exact gap has no warning', () => {
  const existing = [makeSlot({})];

  const backToBack = evaluateCandidateStay({
    checkInDate: '2026-12-16',
    checkInTime: '12:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(backToBack.conflicts.length, 0);
  assert.equal(backToBack.tightTurnovers.length, 1);
  assert.equal(backToBack.tightTurnovers[0].gapMinutes, 0);
  assert.equal(backToBack.tightTurnovers[0].direction, 'before_checkin');

  const ninetyMin = evaluateCandidateStay({
    checkInDate: '2026-12-16',
    checkInTime: '13:30',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(ninetyMin.conflicts.length, 0);
  assert.equal(ninetyMin.tightTurnovers.length, 1);
  assert.equal(ninetyMin.tightTurnovers[0].gapMinutes, 90);

  const exactTwoHrs = evaluateCandidateStay({
    checkInDate: '2026-12-16',
    checkInTime: '14:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(exactTwoHrs.conflicts.length, 0);
  assert.equal(exactTwoHrs.tightTurnovers.length, 0);
});

test('same-day Half-Day bookings check exact time intervals', () => {
  const morningHalf = [
    makeSlot({
      id: 'half-1',
      booking_code: '30-26',
      check_in_date: '2026-12-20',
      check_in_time: '09:00',
      check_out_date: '2026-12-20',
      check_out_time: '13:00',
      num_days: 0.5,
    }),
  ];

  // Evening half-day 3:00 PM -> 11:00 PM (2 hr gap): free, no warning
  const eveningFree = evaluateCandidateStay({
    checkInDate: '2026-12-20',
    checkInTime: '15:00',
    numDays: 0.5,
    checkOutTime: '23:00',
    propertyBookings: morningHalf,
  });
  assert.equal(eveningFree.conflicts.length, 0);
  assert.equal(eveningFree.tightTurnovers.length, 0);

  // Evening half-day 2:00 PM -> 10:00 PM (1 hr gap): free + tight warning
  const eveningTight = evaluateCandidateStay({
    checkInDate: '2026-12-20',
    checkInTime: '14:00',
    numDays: 0.5,
    checkOutTime: '22:00',
    propertyBookings: morningHalf,
  });
  assert.equal(eveningTight.conflicts.length, 0);
  assert.equal(eveningTight.tightTurnovers.length, 1);
  assert.equal(eveningTight.tightTurnovers[0].gapMinutes, 60);

  // Overlapping half-day 12:30 PM -> 8:00 PM: blocked
  const eveningOverlap = evaluateCandidateStay({
    checkInDate: '2026-12-20',
    checkInTime: '12:30',
    numDays: 0.5,
    checkOutTime: '20:00',
    propertyBookings: morningHalf,
  });
  assert.equal(eveningOverlap.conflicts.length, 1);

  // Invalid half-day window where check-out <= check-in
  const invalidWindow = evaluateCandidateStay({
    checkInDate: '2026-12-20',
    checkInTime: '15:00',
    numDays: 0.5,
    checkOutTime: '12:00',
    propertyBookings: [],
  });
  assert.equal(invalidWindow.isValidWindow, false);
});

test('multi-day spillover marks earlier start date as booked with spillover flag', () => {
  const existing = [
    makeSlot({
      check_in_date: '2026-12-16',
      check_in_time: '15:00',
      check_out_date: '2026-12-17',
      check_out_time: '12:00',
      num_days: 1,
    }),
  ];

  const day15ForTwoDays = evaluateCalendarDay({
    isoDate: '2026-12-15',
    checkInTime: '15:00',
    numDays: 2,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(day15ForTwoDays.status, 'booked');
  assert.equal(day15ForTwoDays.isMultiDaySpilloverConflict, true);
  assert.equal(day15ForTwoDays.conflicts.length, 1);

  const day15ForOneDay = evaluateCalendarDay({
    isoDate: '2026-12-15',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: existing,
  });
  assert.equal(day15ForOneDay.status, 'available');
});

test('pending blocks dates, cancelled is ignored, and self booking is excluded on edit', () => {
  const slots = [
    makeSlot({ id: 'pending-1', booking_code: '40-26', status: 'pending' }),
    makeSlot({
      id: 'cancelled-1',
      booking_code: '41-26',
      check_in_date: '2026-12-18',
      check_out_date: '2026-12-19',
      status: 'cancelled',
    }),
  ];

  // Pending blocks Dec 15 as booked_pending (light red)
  assert.equal(
    evaluateCalendarDay({
      isoDate: '2026-12-15',
      checkInTime: '15:00',
      numDays: 1,
      checkOutTime: '12:00',
      propertyBookings: slots,
    }).status,
    'booked_pending'
  );

  // If a confirmed booking also overlaps the same day, confirmed ('booked') takes visual priority
  assert.equal(
    evaluateCalendarDay({
      isoDate: '2026-12-15',
      checkInTime: '15:00',
      numDays: 1,
      checkOutTime: '12:00',
      propertyBookings: [
        ...slots,
        makeSlot({
          id: 'confirmed-1',
          booking_code: '42-26',
          status: 'confirmed',
        }),
      ],
    }).status,
    'booked'
  );

  // Editing pending-1 itself excludes self -> available
  assert.equal(
    evaluateCalendarDay({
      isoDate: '2026-12-15',
      checkInTime: '15:00',
      numDays: 1,
      checkOutTime: '12:00',
      propertyBookings: slots,
      excludeBookingId: 'pending-1',
    }).status,
    'available'
  );

  // Cancelled does not block Dec 18
  assert.equal(
    evaluateCalendarDay({
      isoDate: '2026-12-18',
      checkInTime: '15:00',
      numDays: 1,
      checkOutTime: '12:00',
      propertyBookings: slots,
    }).status,
    'available'
  );
});

test('computeBookingListTurnovers flags both bookings when gap < 2 hours on same property', () => {
  const b1 = makeBookingItem({
    id: 'b1',
    booking_code: '10-26',
    property_id: 'prop-1',
    check_in_date: '2026-12-15',
    check_in_time: '15:00',
    check_out_date: '2026-12-16',
    check_out_time: '12:00',
  });
  const b2 = makeBookingItem({
    id: 'b2',
    booking_code: '11-26',
    property_id: 'prop-1',
    check_in_date: '2026-12-16',
    check_in_time: '13:15',
    check_out_date: '2026-12-17',
    check_out_time: '12:00',
  });
  const b3OtherProp = makeBookingItem({
    id: 'b3',
    booking_code: '12-26',
    property_id: 'prop-2',
    check_in_date: '2026-12-16',
    check_in_time: '12:00',
    check_out_date: '2026-12-17',
    check_out_time: '12:00',
  });

  const map = computeBookingListTurnovers([b1, b2, b3OtherProp]);
  assert.equal(map.get('b1')?.length, 1);
  assert.equal(map.get('b1')?.[0].gapMinutes, 75);
  assert.equal(map.get('b1')?.[0].direction, 'after_checkout');

  assert.equal(map.get('b2')?.length, 1);
  assert.equal(map.get('b2')?.[0].gapMinutes, 75);
  assert.equal(map.get('b2')?.[0].direction, 'before_checkin');

  assert.equal(map.get('b3'), undefined);
});

test('getStayCoveredDates returns all occupied calendar days', () => {
  assert.deepEqual(getStayCoveredDates('2026-12-15', 0.5), ['2026-12-15']);
  assert.deepEqual(getStayCoveredDates('2026-12-15', 1), ['2026-12-15']);
  assert.deepEqual(getStayCoveredDates('2026-12-15', 3), [
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
  ]);
});

function makeBlock(
  overrides: Partial<PropertyBlockRecord>
): PropertyBlockRecord {
  return {
    id: 'blk-1',
    property_id: 'prop-1',
    start_date: '2026-12-20',
    end_date: '2026-12-20',
    is_full_day: true,
    start_time: '12:00',
    end_time: '12:00',
    reason: 'Maintenance',
    created_by: 'u-1',
    created_by_name: 'Nowfal',
    created_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

test('full stay-day block blocks Dec 20 while allowing Dec 19 -> Dec 20 12:00 PM checkout', () => {
  const blocks = [makeBlock({ start_date: '2026-12-20', end_date: '2026-12-20' })];

  // Dec 19 3:00 PM -> Dec 20 12:00 PM stays available
  const day19 = evaluateCalendarDay({
    isoDate: '2026-12-19',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: [],
    propertyBlocks: blocks,
  });
  assert.equal(day19.status, 'available');
  assert.equal(day19.blockConflicts.length, 0);

  // Dec 20 is blocked
  const day20 = evaluateCalendarDay({
    isoDate: '2026-12-20',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: [],
    propertyBlocks: blocks,
  });
  assert.equal(day20.status, 'blocked');
  assert.equal(day20.blockConflicts.length, 1);

  // Dec 19 2-day stay spills into Dec 20 block -> blocked with spillover flag
  const day19TwoDays = evaluateCalendarDay({
    isoDate: '2026-12-19',
    checkInTime: '15:00',
    numDays: 2,
    checkOutTime: '12:00',
    propertyBookings: [],
    propertyBlocks: blocks,
  });
  assert.equal(day19TwoDays.status, 'blocked');
  assert.equal(day19TwoDays.isMultiDaySpilloverConflict, true);

  // Dec 21 is available
  const day21 = evaluateCalendarDay({
    isoDate: '2026-12-21',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: [],
    propertyBlocks: blocks,
  });
  assert.equal(day21.status, 'available');
});

test('custom-time block (morning maintenance 08:00-14:00) allows afternoon 3:00 PM booking', () => {
  const blocks = [
    makeBlock({
      start_date: '2026-12-20',
      end_date: '2026-12-20',
      is_full_day: false,
      start_time: '08:00',
      end_time: '14:00',
      reason: 'Pool cleaning',
    }),
  ];

  // Afternoon check-in at 3:00 PM does not overlap 08:00-14:00
  const afternoonStay = evaluateCalendarDay({
    isoDate: '2026-12-20',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: [],
    propertyBlocks: blocks,
  });
  assert.equal(afternoonStay.status, 'available');

  // Prior night Dec 19 -> Dec 20 12:00 PM DOES overlap 08:00-14:00
  const priorStay = evaluateCalendarDay({
    isoDate: '2026-12-19',
    checkInTime: '15:00',
    numDays: 1,
    checkOutTime: '12:00',
    propertyBookings: [],
    propertyBlocks: blocks,
  });
  assert.equal(priorStay.status, 'blocked');
});

test('evaluateCandidateBlock prevents blocking dates that overlap active bookings or blocks', () => {
  const bookings = [makeSlot({ check_in_date: '2026-12-15', check_out_date: '2026-12-16' })];
  const blocks = [makeBlock({ start_date: '2026-12-20', end_date: '2026-12-22' })];

  // Range Dec 14..16 overlaps active booking on Dec 15
  const overlapsBooking = evaluateCandidateBlock({
    startDate: '2026-12-14',
    endDate: '2026-12-16',
    isFullDay: true,
    startTime: '12:00',
    endTime: '12:00',
    propertyBookings: bookings,
    propertyBlocks: blocks,
  });
  assert.equal(overlapsBooking.isValidWindow, true);
  assert.equal(overlapsBooking.bookingConflicts.length, 1);

  // Full stay-day block on Dec 16 does NOT overlap Dec 15->16 12:00 PM checkout
  const cleanAfterCheckout = evaluateCandidateBlock({
    startDate: '2026-12-16',
    endDate: '2026-12-17',
    isFullDay: true,
    startTime: '12:00',
    endTime: '12:00',
    propertyBookings: bookings,
    propertyBlocks: blocks,
  });
  assert.equal(cleanAfterCheckout.bookingConflicts.length, 0);
  assert.equal(cleanAfterCheckout.blockConflicts.length, 0);

  // Range Dec 21..23 overlaps existing block Dec 20..22
  const overlapsBlock = evaluateCandidateBlock({
    startDate: '2026-12-21',
    endDate: '2026-12-23',
    isFullDay: true,
    startTime: '12:00',
    endTime: '12:00',
    propertyBookings: bookings,
    propertyBlocks: blocks,
  });
  assert.equal(overlapsBlock.blockConflicts.length, 1);

  // getItemsTouchingDate finds bookings and blocks covering a date
  const touching = getItemsTouchingDate('2026-12-21', bookings, blocks);
  assert.equal(touching.bookings.length, 0);
  assert.equal(touching.blocks.length, 1);
});
