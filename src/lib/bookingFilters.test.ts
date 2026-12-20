import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BOOKING_FILTERS,
  hasActiveBookingFilter,
} from './bookingFilters.ts';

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
  assert.equal(hasActiveBookingFilter(DEFAULT_BOOKING_FILTERS, 'Ahmed'), true);
});
