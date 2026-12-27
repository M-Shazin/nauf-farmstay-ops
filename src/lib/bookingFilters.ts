import { FINAL_AMOUNT_MEDIUM_NOT_SET } from './constants.ts';
import { getConfirmationBadgeState } from './confirmationsLogic.ts';
import { formatShortDate, getTodayIsoDate } from './format.ts';
import type {
  BookingFilter,
  BookingFiltersState,
  BookingListItem,
  BookingSortBy,
  BookingStatus,
  ConfirmationFilterStatus,
  DateRangePreset,
  DayTypeRecord,
  PropertyOption,
} from '../types/bookings';

export const DEFAULT_BOOKING_FILTERS: BookingFiltersState = {
  selectedYear: new Date().getFullYear(),
  datePreset: null,
  dateFrom: '',
  dateTo: '',
  propertyIds: [],
  paymentStatus: 'all',
  bookingStatuses: [],
  paymentMediums: [],
  dayTypeIds: [],
  confirmationStatus: 'all',
  sortBy: 'check_in_desc',
};

export const CONFIRMATION_STATUS_FILTER_OPTIONS: Array<{
  id: ConfirmationFilterStatus;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'not_sent', label: 'Not Sent' },
  { id: 'awaiting_guest', label: 'Awaiting Guest' },
  { id: 'received', label: 'ID & Form Received' },
  { id: 'needs_attention', label: 'Needs Attention' },
];

export function deriveBookingYears(bookings: BookingListItem[]): number[] {
  const years = new Set<number>([new Date().getFullYear(), 2027]);
  for (const item of bookings) {
    const y = Number(item.check_in_date.slice(0, 4));
    if (Number.isInteger(y) && y > 0) {
      years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => b - a);
}

export const DATE_PRESET_OPTIONS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
];

export const BOOKING_STATUS_OPTIONS: Array<{
  id: BookingStatus;
  label: string;
}> = [
  { id: 'pending', label: 'Pending' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export const BOOKING_SORT_OPTIONS: Array<{
  id: BookingSortBy;
  label: string;
}> = [
  { id: 'check_in_desc', label: 'Check-in: Newest first' },
  { id: 'check_in_asc', label: 'Check-in: Oldest first' },
  { id: 'booking_code_desc', label: 'Booking #: High to Low' },
  { id: 'booking_code_asc', label: 'Booking #: Low to High' },
  { id: 'amount_desc', label: 'Amount: High to Low' },
  { id: 'amount_asc', label: 'Amount: Low to High' },
  { id: 'upcoming', label: 'Upcoming soonest' },
  { id: 'pending_balance_desc', label: 'Pending balance: High to Low' },
  { id: 'pending_balance_asc', label: 'Pending balance: Low to High' },
];

/**
 * Extracts the leading continuous integer sequence from a booking code (e.g. "1980/27" -> 1980).
 * Falls back to null if the code does not start with digits.
 */
export function parseBookingCodeSequence(code: string): number | null {
  const match = /^(\d+)/.exec(code.trim());
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) ? num : null;
}

function compareBookingCodes(aCode: string, bCode: string): number {
  const aSeq = parseBookingCodeSequence(aCode);
  const bSeq = parseBookingCodeSequence(bCode);
  if (aSeq !== null && bSeq !== null && aSeq !== bSeq) {
    return aSeq - bSeq;
  }
  return aCode.localeCompare(bCode, undefined, { numeric: true });
}

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDatePresetRange(preset: DateRangePreset): {
  from: string;
  to: string;
} {
  const now = new Date();

  if (preset === 'today') {
    const today = toLocalIsoDate(now);
    return { from: today, to: today };
  }

  if (preset === 'this_week') {
    // Monday through Sunday of the current local week
    const dayOfWeek = now.getDay(); // 0 = Sun, 1 = Mon, ...
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + diffToMonday
    );
    const sunday = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + 6
    );
    return { from: toLocalIsoDate(monday), to: toLocalIsoDate(sunday) };
  }

  // this_month
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: toLocalIsoDate(firstDay), to: toLocalIsoDate(lastDay) };
}

function matchesPaymentMedium(item: BookingListItem, medium: string): boolean {
  if (item.final_amount_medium === medium) {
    return true;
  }

  if (medium === FINAL_AMOUNT_MEDIUM_NOT_SET) {
    return false;
  }

  if (medium === 'Cash') {
    return item.payments.some((p) => p.payment_medium === 'cash');
  }

  return item.payments.some(
    (p) => p.payment_medium === 'bank_transfer' && p.bank_account === medium
  );
}

export function filterAndSortBookings(
  bookings: BookingListItem[],
  searchQuery: string,
  filters: BookingFiltersState
): BookingListItem[] {
  const q = searchQuery.trim().toLowerCase();

  const filtered = bookings.filter((item) => {
    // 0. Selected Year
    if (filters.selectedYear !== 'all') {
      const itemYear = Number(item.check_in_date.slice(0, 4));
      if (itemYear !== filters.selectedYear) {
        return false;
      }
    }

    // 1. Check-in date range
    if (filters.dateFrom && item.check_in_date < filters.dateFrom) {
      return false;
    }
    if (filters.dateTo && item.check_in_date > filters.dateTo) {
      return false;
    }

    // 2. Properties (multi-select OR)
    if (
      filters.propertyIds.length > 0 &&
      (!item.property_id || !filters.propertyIds.includes(item.property_id))
    ) {
      return false;
    }

    // 3. Booking status (multi-select OR)
    if (
      filters.bookingStatuses.length > 0 &&
      !filters.bookingStatuses.includes(item.status)
    ) {
      return false;
    }

    // 4. Payment status (excludes cancelled and pending/no-advance bookings so queues stay separate)
    if (filters.paymentStatus === 'pending_balance') {
      if (item.status !== 'confirmed' || item.pending_balance <= 0) {
        return false;
      }
    } else if (filters.paymentStatus === 'fully_paid') {
      if (item.status !== 'confirmed' || item.pending_balance > 0) {
        return false;
      }
    }

    // 5. Payment medium / bank account (multi-select OR, matches Final Amount Medium or any logged payment)
    if (filters.paymentMediums.length > 0) {
      const anyMatch = filters.paymentMediums.some((medium) =>
        matchesPaymentMedium(item, medium)
      );
      if (!anyMatch) return false;
    }

    // 5b. Day types (multi-select OR)
    if (
      filters.dayTypeIds.length > 0 &&
      (!item.day_type_id || !filters.dayTypeIds.includes(item.day_type_id))
    ) {
      return false;
    }

    // 5c. Entry form & ID confirmation status
    if (filters.confirmationStatus !== 'all') {
      const confState = getConfirmationBadgeState(item);
      if (filters.confirmationStatus === 'not_sent' && confState !== 'not_sent') {
        return false;
      }
      if (
        filters.confirmationStatus === 'awaiting_guest' &&
        confState !== 'awaiting_guest'
      ) {
        return false;
      }
      if (
        filters.confirmationStatus === 'received' &&
        confState !== 'received' &&
        confState !== 'id_deleted'
      ) {
        return false;
      }
      if (
        filters.confirmationStatus === 'needs_attention' &&
        confState !== 'reupload_requested' &&
        confState !== 'check_id' &&
        confState !== 'needs_resign'
      ) {
        return false;
      }
    }

    // 6. Free-text search
    if (!q) return true;

    const haystack = [
      item.booking_code,
      `#${item.booking_code}`,
      item.customer?.guest_name ?? '',
      item.customer?.phone ?? '',
      item.customer?.company_name ?? '',
      item.property?.name ?? '',
      item.property?.property_code ?? '',
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  });

  const sorted = [...filtered];
  const today = getTodayIsoDate();

  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case 'check_in_asc': {
        const cmp = a.check_in_date.localeCompare(b.check_in_date);
        return cmp !== 0 ? cmp : a.created_at.localeCompare(b.created_at);
      }
      case 'upcoming': {
        const aUpcoming = a.check_in_date >= today;
        const bUpcoming = b.check_in_date >= today;
        if (aUpcoming && !bUpcoming) return -1;
        if (!aUpcoming && bUpcoming) return 1;
        if (aUpcoming && bUpcoming) {
          const cmp = a.check_in_date.localeCompare(b.check_in_date);
          return cmp !== 0 ? cmp : b.created_at.localeCompare(a.created_at);
        }
        const cmp = b.check_in_date.localeCompare(a.check_in_date);
        return cmp !== 0 ? cmp : b.created_at.localeCompare(a.created_at);
      }
      case 'pending_balance_desc': {
        const aBal = a.status === 'cancelled' ? -1 : a.pending_balance;
        const bBal = b.status === 'cancelled' ? -1 : b.pending_balance;
        if (bBal !== aBal) return bBal - aBal;
        return b.check_in_date.localeCompare(a.check_in_date);
      }
      case 'pending_balance_asc': {
        const aBal =
          a.status === 'cancelled'
            ? Number.POSITIVE_INFINITY
            : a.pending_balance;
        const bBal =
          b.status === 'cancelled'
            ? Number.POSITIVE_INFINITY
            : b.pending_balance;
        if (aBal !== bBal) return aBal - bBal;
        return b.check_in_date.localeCompare(a.check_in_date);
      }
      case 'booking_code_desc': {
        const cmp = compareBookingCodes(b.booking_code, a.booking_code);
        return cmp !== 0 ? cmp : b.check_in_date.localeCompare(a.check_in_date);
      }
      case 'booking_code_asc': {
        const cmp = compareBookingCodes(a.booking_code, b.booking_code);
        return cmp !== 0 ? cmp : a.check_in_date.localeCompare(b.check_in_date);
      }
      case 'amount_desc': {
        if (b.customer_amount !== a.customer_amount) {
          return b.customer_amount - a.customer_amount;
        }
        return b.check_in_date.localeCompare(a.check_in_date);
      }
      case 'amount_asc': {
        if (a.customer_amount !== b.customer_amount) {
          return a.customer_amount - b.customer_amount;
        }
        return b.check_in_date.localeCompare(a.check_in_date);
      }
      case 'check_in_desc':
      default: {
        const cmp = b.check_in_date.localeCompare(a.check_in_date);
        return cmp !== 0 ? cmp : b.created_at.localeCompare(a.created_at);
      }
    }
  });

  return sorted;
}

export function countActiveSheetFilters(filters: BookingFiltersState): number {
  let count = 0;
  if (filters.dateFrom || filters.dateTo) count += 1;
  if (filters.propertyIds.length > 0) count += 1;
  if (filters.paymentStatus !== 'all') count += 1;
  if (filters.bookingStatuses.length > 0) count += 1;
  if (filters.paymentMediums.length > 0) count += 1;
  if (filters.dayTypeIds.length > 0) count += 1;
  if (filters.confirmationStatus !== 'all') count += 1;
  if (filters.sortBy !== 'check_in_desc') count += 1;
  return count;
}

export function hasActiveBookingFilter(
  filters: BookingFiltersState,
  searchQuery = ''
): boolean {
  return (
    Boolean(filters.dateFrom || filters.dateTo) ||
    filters.propertyIds.length > 0 ||
    filters.paymentStatus !== 'all' ||
    filters.bookingStatuses.length > 0 ||
    filters.paymentMediums.length > 0 ||
    filters.dayTypeIds.length > 0 ||
    filters.confirmationStatus !== 'all' ||
    searchQuery.trim().length > 0
  );
}

export function deriveQuickFilter(
  filters: BookingFiltersState
): BookingFilter | null {
  if (
    filters.paymentStatus === 'all' &&
    filters.bookingStatuses.length === 1 &&
    filters.bookingStatuses[0] === 'pending'
  ) {
    return 'pending';
  }
  if (
    filters.paymentStatus === 'all' &&
    filters.bookingStatuses.length === 1 &&
    filters.bookingStatuses[0] === 'cancelled'
  ) {
    return 'cancelled';
  }
  if (
    filters.paymentStatus === 'pending_balance' &&
    filters.bookingStatuses.length === 0
  ) {
    return 'pending_balance';
  }
  if (
    filters.paymentStatus === 'fully_paid' &&
    filters.bookingStatuses.length === 0
  ) {
    return 'fully_paid';
  }
  if (
    filters.paymentStatus === 'all' &&
    filters.bookingStatuses.length === 0
  ) {
    return 'all';
  }
  return null;
}

export function applyQuickFilter(
  filters: BookingFiltersState,
  quick: BookingFilter
): BookingFiltersState {
  if (quick === 'pending') {
    return {
      ...filters,
      paymentStatus: 'all',
      bookingStatuses: ['pending'],
    };
  }
  if (quick === 'cancelled') {
    return {
      ...filters,
      paymentStatus: 'all',
      bookingStatuses: ['cancelled'],
    };
  }
  if (quick === 'pending_balance') {
    return {
      ...filters,
      paymentStatus: 'pending_balance',
      bookingStatuses: [],
    };
  }
  if (quick === 'fully_paid') {
    return {
      ...filters,
      paymentStatus: 'fully_paid',
      bookingStatuses: [],
    };
  }
  return {
    ...filters,
    paymentStatus: 'all',
    bookingStatuses: [],
  };
}

export interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove: (prev: BookingFiltersState) => BookingFiltersState;
}

export function buildActiveFilterChips(
  filters: BookingFiltersState,
  properties: PropertyOption[],
  dayTypes: DayTypeRecord[] = []
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  if (filters.dateFrom || filters.dateTo) {
    let label = '';
    if (filters.datePreset === 'today') {
      label = 'Check-in: Today';
    } else if (filters.datePreset === 'this_week') {
      label = 'Check-in: This Week';
    } else if (filters.datePreset === 'this_month') {
      label = 'Check-in: This Month';
    } else if (filters.dateFrom && filters.dateTo) {
      label =
        filters.dateFrom === filters.dateTo
          ? `Check-in: ${formatShortDate(filters.dateFrom)}`
          : `Check-in: ${formatShortDate(filters.dateFrom)} – ${formatShortDate(filters.dateTo)}`;
    } else if (filters.dateFrom) {
      label = `From ${formatShortDate(filters.dateFrom)}`;
    } else {
      label = `Until ${formatShortDate(filters.dateTo)}`;
    }

    chips.push({
      key: 'date',
      label,
      onRemove: (prev) => ({
        ...prev,
        datePreset: null,
        dateFrom: '',
        dateTo: '',
      }),
    });
  }

  const propertyMap = new Map(properties.map((p) => [p.id, p.name]));
  for (const propId of filters.propertyIds) {
    const name = propertyMap.get(propId) ?? 'Property';
    chips.push({
      key: `prop:${propId}`,
      label: name,
      onRemove: (prev) => ({
        ...prev,
        propertyIds: prev.propertyIds.filter((id) => id !== propId),
      }),
    });
  }

  // Only show Booking Status chips when it's not simply the "Pending" or "Cancelled" quick pill
  const isSingleStatusQuickPill =
    filters.bookingStatuses.length === 1 &&
    (filters.bookingStatuses[0] === 'cancelled' ||
      filters.bookingStatuses[0] === 'pending') &&
    filters.paymentStatus === 'all';

  if (!isSingleStatusQuickPill) {
    for (const status of filters.bookingStatuses) {
      const label =
        status === 'pending'
          ? 'Status: Pending'
          : status === 'confirmed'
            ? 'Status: Confirmed'
            : 'Status: Cancelled';
      chips.push({
        key: `status:${status}`,
        label,
        onRemove: (prev) => ({
          ...prev,
          bookingStatuses: prev.bookingStatuses.filter((s) => s !== status),
        }),
      });
    }
  }

  for (const medium of filters.paymentMediums) {
    chips.push({
      key: `medium:${medium}`,
      label:
        medium === FINAL_AMOUNT_MEDIUM_NOT_SET ? 'Medium: Not Set' : medium,
      onRemove: (prev) => ({
        ...prev,
        paymentMediums: prev.paymentMediums.filter((m) => m !== medium),
      }),
    });
  }

  const dayTypeMap = new Map(dayTypes.map((dt) => [dt.id, dt.name]));
  for (const dtId of filters.dayTypeIds) {
    chips.push({
      key: `dayType:${dtId}`,
      label: dayTypeMap.get(dtId) ?? 'Day Type',
      onRemove: (prev) => ({
        ...prev,
        dayTypeIds: prev.dayTypeIds.filter((id) => id !== dtId),
      }),
    });
  }

  if (filters.confirmationStatus !== 'all') {
    const confOpt = CONFIRMATION_STATUS_FILTER_OPTIONS.find(
      (opt) => opt.id === filters.confirmationStatus
    );
    chips.push({
      key: 'confirmationStatus',
      label: `Form: ${confOpt?.label ?? filters.confirmationStatus}`,
      onRemove: (prev) => ({
        ...prev,
        confirmationStatus: 'all',
      }),
    });
  }

  if (filters.sortBy !== 'check_in_desc') {
    const sortOption = BOOKING_SORT_OPTIONS.find(
      (opt) => opt.id === filters.sortBy
    );
    chips.push({
      key: 'sort',
      label: `Sort: ${sortOption?.label ?? filters.sortBy}`,
      onRemove: (prev) => ({
        ...prev,
        sortBy: 'check_in_desc',
      }),
    });
  }

  return chips;
}
