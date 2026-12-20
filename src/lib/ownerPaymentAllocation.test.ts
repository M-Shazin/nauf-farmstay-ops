import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAllocationSummary,
  computeBookingPrepaidCoverage,
  computePropertyUnallocatedCredit,
  filterBookingsForAllocation,
  roundCurrency,
} from './ownerPaymentAllocation.ts';
import type { OwnerPendingBooking } from '../types/ownerAmounts.ts';

function makeBooking(
  overrides: Partial<OwnerPendingBooking> = {}
): OwnerPendingBooking {
  return {
    id: 'bk-1',
    booking_code: '20-26',
    property_id: 'prop-1',
    property_name: 'Palm Villa',
    guest_name: 'Ahmed Al Mansoor',
    company_name: null,
    check_in_date: '2026-12-15',
    check_out_date: '2026-12-16',
    num_days: 1,
    status: 'confirmed',
    created_at: '2026-12-01T10:00:00Z',
    owner_amount: null,
    customer_amount: 3000,
    ...overrides,
  };
}

test('roundCurrency rounds floating-point values cleanly to 2 decimals', () => {
  assert.equal(roundCurrency(10.005), 10.01);
  assert.equal(roundCurrency(0.1 + 0.2), 0.3);
  assert.equal(roundCurrency(1234.564), 1234.56);
});

test('computePropertyUnallocatedCredit handles empty, advance, partial, credit-only, and running balances', () => {
  assert.equal(computePropertyUnallocatedCredit([]), 0);

  // Advance-only transfer (0 bookings)
  assert.equal(
    computePropertyUnallocatedCredit([
      { amount_transferred: 5000, bookings: [] },
    ]),
    5000
  );

  // Partial allocation leaving credit
  assert.equal(
    computePropertyUnallocatedCredit([
      {
        amount_transferred: 10000,
        bookings: [
          {
            id: 'l1',
            transfer_id: 't1',
            booking_id: 'b1',
            booking_code: '01-26',
            allocated_amount: 2500,
          },
          {
            id: 'l2',
            transfer_id: 't1',
            booking_id: 'b2',
            booking_code: '02-26',
            allocated_amount: 4000,
          },
        ],
      },
    ]),
    3500
  );

  // Credit-only transfer consuming part of credit + another transfer adding more
  assert.equal(
    computePropertyUnallocatedCredit([
      {
        amount_transferred: 10000,
        bookings: [
          {
            id: 'l1',
            transfer_id: 't1',
            booking_id: 'b1',
            booking_code: '01-26',
            allocated_amount: 6500,
          },
        ],
      },
      {
        amount_transferred: 0,
        bookings: [
          {
            id: 'l2',
            transfer_id: 't2',
            booking_id: 'b2',
            booking_code: '02-26',
            allocated_amount: 1500.25,
          },
        ],
      },
      {
        amount_transferred: 2000.5,
        bookings: [
          {
            id: 'l3',
            transfer_id: 't3',
            booking_id: 'b3',
            booking_code: '03-26',
            allocated_amount: 1000.25,
          },
        ],
      },
    ]),
    3000
  );
});

test('computeAllocationSummary computes exact zero, positive leftover, over-allocation, and decimals', () => {
  // Exact decimal precision (3333.33 + 6666.67 from 10000)
  assert.deepEqual(computeAllocationSummary(0, 10000, [3333.33, 6666.67]), {
    availableCash: 10000,
    totalAllocated: 10000,
    cashLeft: 0,
    isOverAllocated: false,
  });

  // Positive leftover with existing credit + new payment
  assert.deepEqual(computeAllocationSummary(3500, 1500, [2500, 1000]), {
    availableCash: 5000,
    totalAllocated: 3500,
    cashLeft: 1500,
    isOverAllocated: false,
  });

  // Over-allocated
  assert.deepEqual(computeAllocationSummary(1000, 2000, [1800, 1500.5]), {
    availableCash: 3000,
    totalAllocated: 3300.5,
    cashLeft: -300.5,
    isOverAllocated: true,
  });

  // Zero-cash check with credit only
  assert.deepEqual(computeAllocationSummary(2000, 0, [2000]), {
    availableCash: 2000,
    totalAllocated: 2000,
    cashLeft: 0,
    isOverAllocated: false,
  });
});

test('filterBookingsForAllocation searches by ID, guest, company, typed date, and date picker', () => {
  const bookings = [
    makeBooking({
      id: 'b1',
      booking_code: '20-26',
      guest_name: 'Ahmed Al Mansoor',
      company_name: 'Desert Ventures',
      check_in_date: '2026-12-15',
      check_out_date: '2026-12-16',
      num_days: 1,
    }),
    makeBooking({
      id: 'b2',
      booking_code: '21-26',
      guest_name: 'Sara Khalid',
      company_name: null,
      check_in_date: '2026-12-18',
      check_out_date: '2026-12-18',
      num_days: 0.5,
    }),
    makeBooking({
      id: 'b3',
      booking_code: '22-26',
      guest_name: 'Omar Hassan',
      company_name: 'Gulf Holdings',
      check_in_date: '2026-12-20',
      check_out_date: '2026-12-23',
      num_days: 3,
    }),
    makeBooking({
      id: 'b4',
      booking_code: '1200/26',
      guest_name: 'Nadia Tariq',
      company_name: null,
      check_in_date: '2026-12-24',
      check_out_date: '2026-12-25',
      num_days: 1,
    }),
  ];

  // Empty filters return all
  assert.equal(filterBookingsForAllocation(bookings, '', '').length, 4);

  // Booking ID with and without # (legacy and continuous /YY format)
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '20-26', '').map((b) => b.id),
    ['b1']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '#21-26', '').map((b) => b.id),
    ['b2']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '1200/26', '').map((b) => b.id),
    ['b4']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '#1200/26', '').map((b) => b.id),
    ['b4']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '1200', '').map((b) => b.id),
    ['b4']
  );

  // Guest name and company name
  assert.deepEqual(
    filterBookingsForAllocation(bookings, 'sara', '').map((b) => b.id),
    ['b2']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, 'gulf', '').map((b) => b.id),
    ['b3']
  );

  // Typed date (short format & ISO)
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '15 dec', '').map((b) => b.id),
    ['b1']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '2026-12-18', '').map((b) => b.id),
    ['b2']
  );

  // Multi-token search (guest + date)
  assert.deepEqual(
    filterBookingsForAllocation(bookings, 'ahmed 15 dec', '').map((b) => b.id),
    ['b1']
  );

  // Date picker: single day, half-day, and middle day of multi-day stay
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '', '2026-12-15').map((b) => b.id),
    ['b1']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '', '2026-12-18').map((b) => b.id),
    ['b2']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '', '2026-12-21').map((b) => b.id),
    ['b3']
  );
  // Check-out day itself is not a stay-covered night for 3-day stay (Dec 20, 21, 22)
  assert.deepEqual(
    filterBookingsForAllocation(bookings, '', '2026-12-23').map((b) => b.id),
    []
  );

  // Combined text + date picker
  assert.deepEqual(
    filterBookingsForAllocation(bookings, 'omar', '2026-12-21').map((b) => b.id),
    ['b3']
  );
  assert.deepEqual(
    filterBookingsForAllocation(bookings, 'sara', '2026-12-21').map((b) => b.id),
    []
  );
});

test('computePropertyUnallocatedCredit subtracts pre-paid dates and handles auto-settled zero links', () => {
  const transfers = [
    {
      amount_transferred: 10000,
      bookings: [
        {
          id: 'l1',
          transfer_id: 't1',
          booking_id: 'b1',
          booking_code: '01-26',
          allocated_amount: 2500,
        },
        // Auto-settled booking from pre-paid date has allocated_amount = 0
        {
          id: 'l2',
          transfer_id: 't1',
          booking_id: 'b2',
          booking_code: '02-26',
          allocated_amount: 0,
        },
      ],
    },
  ];

  // Pre-paid date holds AED 3,500 -> credit = 10,000 - 2,500 - 3,500 = 4,000
  assert.equal(
    computePropertyUnallocatedCredit(transfers, [
      { allocated_amount: 3500 },
    ]),
    4000
  );

  // After releasing that pre-paid date -> credit = 10,000 - 2,500 = 7,500
  assert.equal(computePropertyUnallocatedCredit(transfers, []), 7500);

  // Multiple pre-paid dates with decimals
  assert.equal(
    computePropertyUnallocatedCredit(transfers, [
      { allocated_amount: 3333.33 },
      { allocated_amount: 4166.67 },
    ]),
    0
  );
});

test('computeBookingPrepaidCoverage calculates single, half-day, full, and partial multi-day overlaps', () => {
  const unmatchedPrepaid = [
    { stay_date: '2026-12-31', allocated_amount: 3500 },
    { stay_date: '2027-01-01', allocated_amount: 2500 },
  ];

  // Single-day exact match
  assert.deepEqual(
    computeBookingPrepaidCoverage(
      { check_in_date: '2026-12-31', num_days: 1 },
      unmatchedPrepaid
    ),
    { coveredAmount: 3500, coveredDates: ['2026-12-31'], totalNights: 1 }
  );

  // Half-day exact match
  assert.deepEqual(
    computeBookingPrepaidCoverage(
      { check_in_date: '2026-12-31', num_days: 0.5 },
      unmatchedPrepaid
    ),
    { coveredAmount: 3500, coveredDates: ['2026-12-31'], totalNights: 1 }
  );

  // Full multi-day match (Dec 31 + Jan 1)
  assert.deepEqual(
    computeBookingPrepaidCoverage(
      { check_in_date: '2026-12-31', num_days: 2 },
      unmatchedPrepaid
    ),
    {
      coveredAmount: 6000,
      coveredDates: ['2026-12-31', '2027-01-01'],
      totalNights: 2,
    }
  );

  // Partial multi-day match (Dec 30 + Dec 31, only Dec 31 pre-paid)
  assert.deepEqual(
    computeBookingPrepaidCoverage(
      { check_in_date: '2026-12-30', num_days: 2 },
      unmatchedPrepaid
    ),
    { coveredAmount: 3500, coveredDates: ['2026-12-31'], totalNights: 2 }
  );

  // No overlap
  assert.deepEqual(
    computeBookingPrepaidCoverage(
      { check_in_date: '2026-12-28', num_days: 2 },
      unmatchedPrepaid
    ),
    { coveredAmount: 0, coveredDates: [], totalNights: 2 }
  );
});
