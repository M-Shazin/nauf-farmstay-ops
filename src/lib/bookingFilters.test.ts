import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BOOKING_FILTERS,
  filterAndSortBookings,
  hasActiveBookingFilter,
  parseBookingCodeSequence,
} from './bookingFilters.ts';
import type { BookingListItem } from '../types/bookings.ts';

test('hasActiveBookingFilter returns false for default filters and blank search', () => {
  assert.equal(hasActiveBookingFilter(DEFAULT_BOOKING_FILTERS), false);
  assert.equal(hasActiveBookingFilter(DEFAULT_BOOKING_FILTERS, ''), false);
  assert.equal(hasActiveBookingFilter(DEFAULT_BOOKING_FILTERS, '   '), false);
});

test('hasActiveBookingFilter ignores selectedYear and sortBy changes', () => {
  assert.equal(
    hasActiveBookingFilter({ ...DEFAULT_BOOKING_FILTERS, selectedYear: 'all' }),
    false
  );
  assert.equal(
    hasActiveBookingFilter({ ...DEFAULT_BOOKING_FILTERS, selectedYear: 2025 }),
    false
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      sortBy: 'amount_desc',
    }),
    false
  );
});

test('hasActiveBookingFilter returns true for each narrowing filter and search query', () => {
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      dateFrom: '2026-12-01',
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      dateTo: '2026-12-31',
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      propertyIds: ['prop-1'],
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      paymentStatus: 'pending_balance',
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      paymentStatus: 'fully_paid',
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      bookingStatuses: ['pending'],
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      bookingStatuses: ['cancelled'],
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      paymentMediums: ['Cash'],
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      dayTypeIds: ['day-1'],
    }),
    true
  );
  assert.equal(
    hasActiveBookingFilter({
      ...DEFAULT_BOOKING_FILTERS,
      confirmationStatus: 'awaiting_guest',
    }),
    true
  );
  assert.equal(hasActiveBookingFilter(DEFAULT_BOOKING_FILTERS, 'Ahmed'), true);
});

function makeSortBooking(
  id: string,
  bookingCode: string,
  checkInDate: string,
  customerAmount: number
): BookingListItem {
  return {
    id,
    booking_code: bookingCode,
    customer_id: 'cust-1',
    property_id: 'prop-1',
    check_in_date: checkInDate,
    check_in_time: '15:00',
    num_days: 1,
    check_out_date: checkInDate,
    check_out_time: '12:00',
    num_persons: 4,
    customer_amount: customerAmount,
    final_amount_medium: 'Cash',
    extra_expense: 0,
    extra_expense_description: null,
    security_deposit: 500,
    status: 'confirmed',
    day_type_id: 'dt-1',
    day_type_manual: false,
    day_type: null,
    created_by: null,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    customer: null,
    property: null,
    payments: [],
    total_paid: 0,
    pending_balance: customerAmount,
    confirmation: null,
  };
}

test('parseBookingCodeSequence extracts leading integer sequence safely', () => {
  assert.equal(parseBookingCodeSequence('1980/27'), 1980);
  assert.equal(parseBookingCodeSequence('1/24'), 1);
  assert.equal(parseBookingCodeSequence(' 42/26 '), 42);
  assert.equal(parseBookingCodeSequence('ABC'), null);
});

test('filterAndSortBookings sorts numerically by booking code and by customer amount asc/desc', () => {
  const sample = [
    makeSortBooking('a', '10/24', '2024-02-01', 3000),
    makeSortBooking('b', '2/24', '2024-01-15', 1500),
    makeSortBooking('c', '1980/27', '2027-01-05', 5000),
    makeSortBooking('d', '100/25', '2025-03-10', 2200),
  ];

  const base = { ...DEFAULT_BOOKING_FILTERS, selectedYear: 'all' as const };

  assert.deepEqual(
    filterAndSortBookings(sample, '', {
      ...base,
      sortBy: 'booking_code_desc',
    }).map((b) => b.booking_code),
    ['1980/27', '100/25', '10/24', '2/24']
  );

  assert.deepEqual(
    filterAndSortBookings(sample, '', {
      ...base,
      sortBy: 'booking_code_asc',
    }).map((b) => b.booking_code),
    ['2/24', '10/24', '100/25', '1980/27']
  );

  assert.deepEqual(
    filterAndSortBookings(sample, '', {
      ...base,
      sortBy: 'amount_desc',
    }).map((b) => b.customer_amount),
    [5000, 3000, 2200, 1500]
  );

  assert.deepEqual(
    filterAndSortBookings(sample, '', {
      ...base,
      sortBy: 'amount_asc',
    }).map((b) => b.customer_amount),
    [1500, 2200, 3000, 5000]
  );

  assert.deepEqual(
    filterAndSortBookings(sample, '', {
      ...base,
      sortBy: 'pending_balance_asc',
    }).map((b) => b.pending_balance),
    [1500, 2200, 3000, 5000]
  );
});
