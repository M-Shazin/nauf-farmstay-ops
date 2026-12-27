import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPropertyRateHistoryFromSummary,
  computeDefaultOwnerAmount,
  computeDefaultPrepaidDateAmount,
  type OwnerRateHistoryEntry,
} from './ownerDefaultAmount.ts';
import type { DayTypeRecord, SpecialDayRecord } from '../types/bookings.ts';
import type {
  OwnerPrepaidDateRecord,
  OwnerPropertyBooking,
  OwnerTransferRecord,
} from '../types/ownerAmounts.ts';

const WORKING_DAY: DayTypeRecord = {
  id: 'dt-working',
  slug: 'working_day',
  name: 'Working Day',
  is_system: true,
  sort_order: 10,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
};

const HOLIDAY: DayTypeRecord = {
  id: 'dt-holiday',
  slug: 'holiday',
  name: 'Holiday',
  is_system: true,
  sort_order: 20,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
};

const EID: DayTypeRecord = {
  id: 'dt-eid',
  slug: 'eid',
  name: 'Eid',
  is_system: false,
  sort_order: 30,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
};

const DAY_TYPES = [WORKING_DAY, HOLIDAY, EID];

// Calendar reference (Dec 2026):
// 2026-12-13 Sun, 14 Mon, 15 Tue, 16 Wed, 17 Thu (Working Days)
// 2026-12-18 Fri, 19 Sat (Holidays)
// 2026-12-20 Sun (Working Day)

test('returns null when property has no eligible paid history or target is cancelled', () => {
  const emptyResult = computeDefaultOwnerAmount(
    { checkInDate: '2026-12-15', numDays: 1, status: 'confirmed' },
    [],
    DAY_TYPES,
    []
  );
  assert.equal(emptyResult, null);

  // Only cancelled and AED 0 entries exist -> still null
  const invalidHistory: OwnerRateHistoryEntry[] = [
    {
      kind: 'booking',
      paidAt: '2026-12-01T10:00:00Z',
      stayDate: '2026-12-01',
      numDays: 1,
      ownerAmount: 1000,
      status: 'cancelled',
      dayTypeId: WORKING_DAY.id,
    },
    {
      kind: 'booking',
      paidAt: '2026-12-02T10:00:00Z',
      stayDate: '2026-12-02',
      numDays: 1,
      ownerAmount: 0,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
  ];
  assert.equal(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-15', numDays: 1, status: 'confirmed' },
      invalidHistory,
      DAY_TYPES,
      []
    ),
    null
  );

  // Target itself is cancelled -> null even with valid history
  const validHistory: OwnerRateHistoryEntry[] = [
    {
      kind: 'booking',
      paidAt: '2026-12-05T10:00:00Z',
      stayDate: '2026-12-14',
      numDays: 1,
      ownerAmount: 1000,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
  ];
  assert.equal(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-15', numDays: 1, status: 'cancelled' },
      validHistory,
      DAY_TYPES,
      []
    ),
    null
  );
});

test('matches most recently paid 1-day rate by Day Type (Working Day vs Holiday vs custom special day)', () => {
  const specialDays: SpecialDayRecord[] = [
    {
      date: '2026-12-22', // Tuesday marked as Eid
      day_type_id: EID.id,
      note: 'Eid Holiday',
      created_by: null,
      updated_at: '2026-12-01T00:00:00Z',
    },
  ];

  const history: OwnerRateHistoryEntry[] = [
    // Older Working Day (paid earlier, even though stay date is later)
    {
      kind: 'booking',
      paidAt: '2026-11-01T10:00:00Z',
      stayDate: '2026-12-28',
      numDays: 1,
      ownerAmount: 900,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
    // Newer Working Day (paid more recently -> should win!)
    {
      kind: 'booking',
      paidAt: '2026-12-10T10:00:00Z',
      stayDate: '2026-12-14',
      numDays: 1,
      ownerAmount: 1100,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
    // Holiday rate via pre-paid date
    {
      kind: 'prepaid_date',
      paidAt: '2026-12-08T10:00:00Z',
      stayDate: '2026-12-18', // Friday
      numDays: 1,
      ownerAmount: 1600,
    },
  ];

  // Tuesday (Working Day) -> AED 1,100 exact
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-15', numDays: 1, status: 'confirmed' },
      history,
      DAY_TYPES,
      specialDays
    ),
    {
      amount: 1100,
      isFallback: false,
      label: 'Default from last Working Day payout',
    }
  );

  // Saturday (Holiday) -> AED 1,600 exact (from pre-paid Friday)
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-19', numDays: 1, status: 'confirmed' },
      history,
      DAY_TYPES,
      specialDays
    ),
    {
      amount: 1600,
      isFallback: false,
      label: 'Default from last Holiday payout',
    }
  );

  // Eid (no Eid history yet) -> falls back to most recent paid rate overall (Working Day 1100, paid Dec 10 > Dec 8)
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-22', numDays: 1, status: 'confirmed' },
      history,
      DAY_TYPES,
      specialDays
    ),
    {
      amount: 1100,
      isFallback: true,
      label: 'Fallback from last Working Day payout',
    }
  );
});

test('multi-day stays sum per-night Day Type rates (Thu Working Day + Fri Holiday)', () => {
  const history: OwnerRateHistoryEntry[] = [
    {
      kind: 'booking',
      paidAt: '2026-12-05T10:00:00Z',
      stayDate: '2026-12-14',
      numDays: 1,
      ownerAmount: 1000,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
    {
      kind: 'booking',
      paidAt: '2026-12-06T10:00:00Z',
      stayDate: '2026-12-11', // Friday
      numDays: 1,
      ownerAmount: 1500,
      status: 'confirmed',
      dayTypeId: HOLIDAY.id,
    },
  ];

  // Thu Dec 17 (Working Day) + Fri Dec 18 (Holiday) -> 1000 + 1500 = 2500
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-17', numDays: 2, status: 'confirmed' },
      history,
      DAY_TYPES,
      []
    ),
    {
      amount: 2500,
      isFallback: false,
      label: 'Default: 1× Working Day + 1× Holiday',
    }
  );

  // Mon Dec 14 + Tue Dec 15 (2 Working Days) -> 2000
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-14', numDays: 2, status: 'confirmed' },
      history,
      DAY_TYPES,
      []
    ),
    {
      amount: 2000,
      isFallback: false,
      label: 'Default from last Working Day payout (2 nights)',
    }
  );

  // Partially pre-paid multi-day stay: Thu Dec 17 already pre-paid -> only Fri Dec 18 remains (1500)
  assert.deepEqual(
    computeDefaultOwnerAmount(
      {
        checkInDate: '2026-12-17',
        numDays: 2,
        status: 'confirmed',
        excludeDates: ['2026-12-17'],
      },
      history,
      DAY_TYPES,
      []
    ),
    {
      amount: 1500,
      isFallback: false,
      label: 'Default from last Holiday payout (1 remaining night)',
    }
  );

  // All nights covered by pre-paid -> 0
  assert.deepEqual(
    computeDefaultOwnerAmount(
      {
        checkInDate: '2026-12-17',
        numDays: 2,
        status: 'confirmed',
        excludeDates: ['2026-12-17', '2026-12-18'],
      },
      history,
      DAY_TYPES,
      []
    ),
    {
      amount: 0,
      isFallback: false,
      label: 'Covered by pre-paid dates',
    }
  );
});

test('pure multi-day rate updates latest rate while mixed multi-day stays do not corrupt pure single-day rates', () => {
  const history: OwnerRateHistoryEntry[] = [
    // Old 1-day Working Day: 1000
    {
      kind: 'booking',
      paidAt: '2026-11-01T10:00:00Z',
      stayDate: '2026-11-02',
      numDays: 1,
      ownerAmount: 1000,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
    // Newer homogeneous 2-day Working Day (Mon + Tue): 2400 -> 1200/night
    {
      kind: 'booking',
      paidAt: '2026-12-01T10:00:00Z',
      stayDate: '2026-12-14',
      numDays: 2,
      ownerAmount: 2400,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
    // Even newer MIXED 2-day stay (Thu Working Day + Fri Holiday): 3000 -> 1500 avg
    {
      kind: 'booking',
      paidAt: '2026-12-10T10:00:00Z',
      stayDate: '2026-12-17',
      numDays: 2,
      ownerAmount: 3000,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
  ];

  // Working Day should use the pure homogeneous 1200/night (not the mixed 1500 average)
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-15', numDays: 1, status: 'confirmed' },
      history,
      DAY_TYPES,
      []
    ),
    {
      amount: 1200,
      isFallback: false,
      label: 'Default from last Working Day payout',
    }
  );
});

test('Half-Day bookings match Half-Day same Day Type -> any Half-Day -> full-day fallback', () => {
  const fullDayOnly: OwnerRateHistoryEntry[] = [
    {
      kind: 'booking',
      paidAt: '2026-12-05T10:00:00Z',
      stayDate: '2026-12-14',
      numDays: 1,
      ownerAmount: 1200,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
  ];

  // No half-day history -> falls back to full-day rate
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-15', numDays: 0.5, status: 'confirmed' },
      fullDayOnly,
      DAY_TYPES,
      []
    ),
    {
      amount: 1200,
      isFallback: true,
      label: 'Fallback from last Working Day full-day payout',
    }
  );

  // Has Working Day Half-Day (700)
  const withWorkingHalf: OwnerRateHistoryEntry[] = [
    ...fullDayOnly,
    {
      kind: 'booking',
      paidAt: '2026-12-08T10:00:00Z',
      stayDate: '2026-12-15',
      numDays: 0.5,
      ownerAmount: 700,
      status: 'confirmed',
      dayTypeId: WORKING_DAY.id,
    },
  ];

  // Working Day Half-Day -> exact 700
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-16', numDays: 0.5, status: 'confirmed' },
      withWorkingHalf,
      DAY_TYPES,
      []
    ),
    {
      amount: 700,
      isFallback: false,
      label: 'Default from last Working Day Half-Day payout',
    }
  );

  // Holiday Half-Day -> falls back to Working Day Half-Day (700) before full-day
  assert.deepEqual(
    computeDefaultOwnerAmount(
      { checkInDate: '2026-12-18', numDays: 0.5, status: 'confirmed' },
      withWorkingHalf,
      DAY_TYPES,
      []
    ),
    {
      amount: 700,
      isFallback: true,
      label: 'Fallback from last Working Day Half-Day payout',
    }
  );
});

test('computeDefaultPrepaidDateAmount and buildPropertyRateHistoryFromSummary work together', () => {
  const transfers: OwnerTransferRecord[] = [
    {
      id: 'tr-1',
      property_id: 'prop-1',
      owner_id: 'own-1',
      amount_transferred: 3000,
      notes: null,
      created_at: '2026-12-10T12:00:00Z',
      recorded_by: 'ceo-1',
      bookings: [
        {
          id: 'lnk-1',
          transfer_id: 'tr-1',
          booking_id: 'bk-paid',
          booking_code: '10-26',
          allocated_amount: 1400,
        },
      ],
      prepaid_dates: [],
    },
  ];

  const allBookings: OwnerPropertyBooking[] = [
    {
      id: 'bk-paid',
      booking_code: '10-26',
      property_id: 'prop-1',
      property_name: 'Palm Villa',
      guest_name: 'Ali',
      company_name: null,
      check_in_date: '2026-12-18', // Friday (Holiday)
      check_out_date: '2026-12-19',
      num_days: 1,
      status: 'confirmed',
      created_at: '2026-12-01T10:00:00Z',
      owner_amount: 1400,
      customer_amount: 2200,
      is_paid: true,
      payout_status: 'paid',
      transfer_id: 'tr-1',
      day_type_id: HOLIDAY.id,
      day_type_manual: false,
      day_type: { id: HOLIDAY.id, slug: HOLIDAY.slug, name: HOLIDAY.name, is_system: true },
    },
    // Unpaid saved owner_amount -> MUST NOT be included in history
    {
      id: 'bk-unpaid',
      booking_code: '11-26',
      property_id: 'prop-1',
      property_name: 'Palm Villa',
      guest_name: 'Sara',
      company_name: null,
      check_in_date: '2026-12-15', // Tuesday (Working Day)
      check_out_date: '2026-12-16',
      num_days: 1,
      status: 'confirmed',
      created_at: '2026-12-12T10:00:00Z',
      owner_amount: 950,
      customer_amount: 1800,
      is_paid: false,
      payout_status: 'unpaid',
      transfer_id: null,
      day_type_id: WORKING_DAY.id,
      day_type_manual: false,
    },
  ];

  const prepaidDates: OwnerPrepaidDateRecord[] = [
    {
      id: 'pp-1',
      property_id: 'prop-1',
      transfer_id: 'tr-1',
      stay_date: '2026-12-15', // Tuesday (Working Day)
      allocated_amount: 1050,
      matched_booking_id: null,
      matched_booking_code: null,
      matched_at: null,
      notes: null,
      created_at: '2026-12-10T12:00:00Z',
    },
  ];

  const history = buildPropertyRateHistoryFromSummary(
    allBookings,
    transfers,
    prepaidDates
  );

  assert.equal(history.length, 2);

  // Pre-paid future Friday -> 1400 from Holiday booking
  assert.deepEqual(
    computeDefaultPrepaidDateAmount('2026-12-25', history, DAY_TYPES, []),
    {
      amount: 1400,
      isFallback: false,
      label: 'Default from last Holiday payout',
    }
  );

  // Pre-paid future Wednesday -> 1050 from Working Day pre-paid date (NOT 950 from unpaid booking)
  assert.deepEqual(
    computeDefaultPrepaidDateAmount('2026-12-23', history, DAY_TYPES, []),
    {
      amount: 1050,
      isFallback: false,
      label: 'Default from last Working Day payout',
    }
  );
});
