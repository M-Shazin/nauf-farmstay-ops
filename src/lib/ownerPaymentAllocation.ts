import { getStayCoveredDates } from './availability.ts';
import { formatShortDate } from './format.ts';
import type {
  OwnerPendingBooking,
  OwnerPrepaidDateRecord,
  OwnerTransferRecord,
} from '../types/ownerAmounts.ts';

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function computePropertyUnallocatedCredit(
  transfers: Pick<OwnerTransferRecord, 'amount_transferred' | 'bookings'>[],
  prepaidDates: Pick<OwnerPrepaidDateRecord, 'allocated_amount'>[] = []
): number {
  let transferredCents = 0;
  let allocatedCents = 0;

  for (const transfer of transfers) {
    transferredCents += toCents(transfer.amount_transferred);
    for (const link of transfer.bookings) {
      allocatedCents += toCents(link.allocated_amount);
    }
  }

  for (const prepaid of prepaidDates) {
    allocatedCents += toCents(prepaid.allocated_amount);
  }

  return (transferredCents - allocatedCents) / 100;
}

export function computeBookingPrepaidCoverage(
  booking: Pick<OwnerPendingBooking, 'check_in_date' | 'num_days'>,
  unmatchedPrepaidDates: Pick<
    OwnerPrepaidDateRecord,
    'stay_date' | 'allocated_amount'
  >[]
): {
  coveredAmount: number;
  coveredDates: string[];
  totalNights: number;
} {
  const stayDates = getStayCoveredDates(booking.check_in_date, booking.num_days);
  if (stayDates.length === 0 || unmatchedPrepaidDates.length === 0) {
    return {
      coveredAmount: 0,
      coveredDates: [],
      totalNights: stayDates.length,
    };
  }

  const staySet = new Set(stayDates);
  let coveredCents = 0;
  const coveredDates: string[] = [];

  for (const prepaid of unmatchedPrepaidDates) {
    if (staySet.has(prepaid.stay_date)) {
      coveredCents += toCents(prepaid.allocated_amount);
      coveredDates.push(prepaid.stay_date);
    }
  }

  coveredDates.sort((a, b) => a.localeCompare(b));

  return {
    coveredAmount: coveredCents / 100,
    coveredDates,
    totalNights: stayDates.length,
  };
}

export function computeAllocationSummary(
  existingCredit: number,
  newPaymentAmount: number,
  allocatedAmounts: number[]
): {
  availableCash: number;
  totalAllocated: number;
  cashLeft: number;
  isOverAllocated: boolean;
} {
  const availableCents = toCents(existingCredit) + toCents(newPaymentAmount);
  let allocatedCents = 0;
  for (const amount of allocatedAmounts) {
    allocatedCents += toCents(amount);
  }
  const cashLeftCents = availableCents - allocatedCents;

  return {
    availableCash: availableCents / 100,
    totalAllocated: allocatedCents / 100,
    cashLeft: cashLeftCents / 100,
    isOverAllocated: cashLeftCents < 0,
  };
}

export function filterBookingsForAllocation<
  T extends Pick<
    OwnerPendingBooking,
    | 'booking_code'
    | 'guest_name'
    | 'company_name'
    | 'check_in_date'
    | 'check_out_date'
    | 'num_days'
  >,
>(bookings: T[], searchQuery: string, selectedDate: string): T[] {
  const cleanDate = selectedDate.trim();
  const cleanQuery = searchQuery.trim().toLowerCase();
  const tokens = cleanQuery
    ? cleanQuery.split(/\s+/).filter((token) => token.length > 0)
    : [];

  return bookings.filter((booking) => {
    if (cleanDate) {
      const coveredDates = getStayCoveredDates(
        booking.check_in_date,
        booking.num_days
      );
      if (!coveredDates.includes(cleanDate)) {
        return false;
      }
    }

    if (tokens.length === 0) {
      return true;
    }

    const haystack = [
      booking.booking_code,
      `#${booking.booking_code}`,
      booking.guest_name,
      booking.company_name ?? '',
      booking.check_in_date,
      booking.check_out_date,
      formatShortDate(booking.check_in_date),
      formatShortDate(booking.check_out_date),
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });
}
