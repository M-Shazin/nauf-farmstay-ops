import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BOOKING_FILTERS,
  buildActiveFilterChips,
  countActiveSheetFilters,
  deriveBookingYears,
  filterAndSortBookings,
} from './bookingFilters.ts';
import {
  FINAL_AMOUNT_MEDIUMS,
  FINAL_AMOUNT_MEDIUM_NOT_SET,
} from './constants.ts';
import { resolvePreviewDayType } from './dayTypes.ts';
import type {
  BookingFiltersState,
  BookingListItem,
  DayTypeRecord,
  SpecialDayRecord,
} from '../types/bookings.ts';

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

const EID_AL_FITR: DayTypeRecord = {
  id: 'dt-eid',
  slug: 'eid_al_fitr',
  name: 'Eid al-Fitr',
  is_system: false,
  sort_order: 30,
  created_by: null,
  created_at: '2026-01-01T00:00:00Z',
};

const ALL_DAY_TYPES: DayTypeRecord[] = [WORKING_DAY, HOLIDAY, EID_AL_FITR];

function makeBooking(overrides: Partial<BookingListItem>): BookingListItem {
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
    day_type_id: WORKING_DAY.id,
    day_type_manual: false,
    day_type: {
      id: WORKING_DAY.id,
      slug: WORKING_DAY.slug,
      name: WORKING_DAY.name,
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

test('resolvePreviewDayType maps Fri/Sat to Holiday and Sun-Thu to Working Day', () => {
  // 2026-12-13 = Sun, 14 = Mon, 15 = Tue, 16 = Wed, 17 = Thu, 18 = Fri, 19 = Sat
  assert.equal(resolvePreviewDayType('2026-12-13', ALL_DAY_TYPES, [])?.slug, 'working_day');
  assert.equal(resolvePreviewDayType('2026-12-14', ALL_DAY_TYPES, [])?.slug, 'working_day');
  assert.equal(resolvePreviewDayType('2026-12-15', ALL_DAY_TYPES, [])?.slug, 'working_day');
  assert.equal(resolvePreviewDayType('2026-12-16', ALL_DAY_TYPES, [])?.slug, 'working_day');
  assert.equal(resolvePreviewDayType('2026-12-17', ALL_DAY_TYPES, [])?.slug, 'working_day');
  assert.equal(resolvePreviewDayType('2026-12-18', ALL_DAY_TYPES, [])?.slug, 'holiday');
  assert.equal(resolvePreviewDayType('2026-12-19', ALL_DAY_TYPES, [])?.slug, 'holiday');
  assert.equal(resolvePreviewDayType('', ALL_DAY_TYPES, []), null);
  assert.equal(resolvePreviewDayType('2026-02-30', ALL_DAY_TYPES, []), null);
});

test('resolvePreviewDayType gives special_days precedence over weekday default', () => {
  const specials: SpecialDayRecord[] = [
    {
      date: '2026-12-15', // Tuesday (normally working_day)
      day_type_id: EID_AL_FITR.id,
      note: 'Special celebration',
      created_by: null,
      updated_at: '2026-12-01T00:00:00Z',
    },
    {
      date: '2026-12-18', // Friday (normally holiday)
      day_type_id: WORKING_DAY.id,
      note: 'Override Friday to working day',
      created_by: null,
      updated_at: '2026-12-01T00:00:00Z',
    },
  ];

  assert.equal(
    resolvePreviewDayType('2026-12-15', ALL_DAY_TYPES, specials)?.slug,
    'eid_al_fitr'
  );
  assert.equal(
    resolvePreviewDayType('2026-12-18', ALL_DAY_TYPES, specials)?.slug,
    'working_day'
  );
});

test('deriveBookingYears unions booking years with current year and 2027 sorted desc', () => {
  const currentYear = new Date().getFullYear();
  const bookings = [
    makeBooking({ id: 'b1', check_in_date: '2025-11-10' }),
    makeBooking({ id: 'b2', check_in_date: '2026-04-01' }),
    makeBooking({ id: 'b3', check_in_date: '2028-01-05' }),
  ];

  const years = deriveBookingYears(bookings);
  assert.equal(years[0], Math.max(2028, currentYear, 2027));
  assert.ok(years.includes(2025));
  assert.ok(years.includes(2026));
  assert.ok(years.includes(2027));
  assert.ok(years.includes(currentYear));
  for (let i = 1; i < years.length; i += 1) {
    assert.ok(years[i - 1] > years[i]);
  }
});

test('filterAndSortBookings filters by selectedYear and dayTypeIds', () => {
  const bookings = [
    makeBooking({
      id: 'b1',
      booking_code: '1200/26',
      check_in_date: '2026-06-10',
      day_type_id: WORKING_DAY.id,
    }),
    makeBooking({
      id: 'b2',
      check_in_date: '2026-06-12',
      day_type_id: HOLIDAY.id,
    }),
    makeBooking({
      id: 'b3',
      check_in_date: '2027-01-15',
      day_type_id: EID_AL_FITR.id,
    }),
  ];

  const filters2026: BookingFiltersState = {
    ...DEFAULT_BOOKING_FILTERS,
    selectedYear: 2026,
  };
  assert.deepEqual(
    filterAndSortBookings(bookings, '', filters2026).map((b) => b.id),
    ['b2', 'b1']
  );

  // Search by continuous <seq>/<YY> booking code (with, without #, and numeric prefix)
  assert.deepEqual(
    filterAndSortBookings(bookings, '1200/26', filters2026).map((b) => b.id),
    ['b1']
  );
  assert.deepEqual(
    filterAndSortBookings(bookings, '#1200/26', filters2026).map((b) => b.id),
    ['b1']
  );
  assert.deepEqual(
    filterAndSortBookings(bookings, '1200', filters2026).map((b) => b.id),
    ['b1']
  );

  const filtersHolidayAndEid: BookingFiltersState = {
    ...DEFAULT_BOOKING_FILTERS,
    selectedYear: 'all',
    dayTypeIds: [HOLIDAY.id, EID_AL_FITR.id],
  };
  assert.deepEqual(
    filterAndSortBookings(bookings, '', filtersHolidayAndEid).map(
      (b) => b.id
    ),
    ['b3', 'b2']
  );
});

test('countActiveSheetFilters and buildActiveFilterChips include dayTypeIds but not selectedYear', () => {
  const filters: BookingFiltersState = {
    ...DEFAULT_BOOKING_FILTERS,
    selectedYear: 2027,
    dayTypeIds: [EID_AL_FITR.id],
  };

  assert.equal(countActiveSheetFilters(filters), 1);
  const chips = buildActiveFilterChips(filters, [], ALL_DAY_TYPES);
  assert.deepEqual(
    chips.map((c) => c.label),
    ['Eid al-Fitr']
  );
});

test('FINAL_AMOUNT_MEDIUMS defaults to Not Set and filter/chips handle Not Set cleanly', () => {
  assert.equal(FINAL_AMOUNT_MEDIUMS[0], FINAL_AMOUNT_MEDIUM_NOT_SET);
  assert.equal(FINAL_AMOUNT_MEDIUM_NOT_SET, 'Not Set');

  const bookings = [
    makeBooking({
      id: 'b-not-set',
      check_in_date: '2026-06-10',
      final_amount_medium: 'Not Set',
      payments: [],
    }),
    makeBooking({
      id: 'b-cash-no-payments',
      check_in_date: '2026-06-11',
      final_amount_medium: 'Cash',
      payments: [],
    }),
  ];

  const notSetFilters: BookingFiltersState = {
    ...DEFAULT_BOOKING_FILTERS,
    selectedYear: 2026,
    paymentMediums: ['Not Set'],
  };
  assert.deepEqual(
    filterAndSortBookings(bookings, '', notSetFilters).map((b) => b.id),
    ['b-not-set']
  );

  const chipFilters: BookingFiltersState = {
    ...DEFAULT_BOOKING_FILTERS,
    paymentMediums: ['Not Set', 'Cash'],
  };
  const chips = buildActiveFilterChips(chipFilters, [], ALL_DAY_TYPES);
  assert.deepEqual(
    chips.map((c) => c.label),
    ['Medium: Not Set', 'Cash']
  );
});
