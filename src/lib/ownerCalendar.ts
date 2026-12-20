import { getStayCoveredDates } from './availability.ts';
import type {
  OwnerPayoutStatus,
  OwnerPendingBooking,
  OwnerPrepaidDateRecord,
  OwnerPropertyBooking,
} from '../types/ownerAmounts.ts';

export type OwnerPendingDatePreset =
  | 'all'
  | 'this_month'
  | 'last_month'
  | 'custom';

export interface OwnerPendingDateFilterState {
  preset: OwnerPendingDatePreset;
  dateFrom: string; // YYYY-MM-DD or ''
  dateTo: string; // YYYY-MM-DD or ''
  onlyMissingAmount: boolean;
}

export const DEFAULT_OWNER_PENDING_FILTER: OwnerPendingDateFilterState = {
  preset: 'all',
  dateFrom: '',
  dateTo: '',
  onlyMissingAmount: false,
};

export interface OwnerCalendarSpanSegment {
  key: string; // `${booking.id}-w${weekIndex}`
  booking: OwnerPropertyBooking;
  startCol: number; // 1..7
  spanCols: number; // 1..7
  lane: number; // 0-indexed vertical lane inside the week
  startsInWeek: boolean;
  endsInWeek: boolean;
  showLabel: boolean;
}

export type OwnerCalendarDayCell =
  | { kind: 'empty'; key: string }
  | {
      kind: 'day';
      isoDate: string;
      dayNum: number;
      bookings: OwnerPropertyBooking[];
      prepaidDates: OwnerPrepaidDateRecord[];
      primaryStatus: OwnerPayoutStatus | null; // 'not_set' > 'unpaid' > 'paid' > null
      isRangeStart: boolean;
      isRangeMiddle: boolean;
      isRangeEnd: boolean;
    };

export interface OwnerCalendarWeekRow {
  weekIndex: number;
  days: OwnerCalendarDayCell[]; // always length 7
  segments: OwnerCalendarSpanSegment[];
  laneCount: number;
}

export interface OwnerCalendarMonthSummary {
  bookingCount: number; // unique confirmed bookings whose check_in_date falls in the month
  notSetCount: number;
  unpaidCount: number;
  paidCount: number;
  totalSetAmount: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatLocalIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatDaysLabel(numDays: number): string {
  if (numDays === 0.5) return 'Half-Day';
  const rounded = Math.round(numDays);
  if (rounded === 1) return '1 Day';
  return `${rounded} Days`;
}

export function formatCompactCalendarAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);

  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }

  if (abs >= 100_000) {
    const kVal = abs / 1_000;
    if (kVal >= 999.95) {
      return `${sign}1M`;
    }
    return `${sign}${kVal.toFixed(1).replace(/\.0$/, '')}k`;
  }

  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}${formatted}`;
}

export function getOwnerDatePresetRange(
  preset: 'this_month' | 'last_month',
  referenceDate: Date = new Date()
): { from: string; to: string } {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const targetMonth = preset === 'this_month' ? month : month - 1;
  const start = new Date(year, targetMonth, 1);
  const end = new Date(year, targetMonth + 1, 0);
  return {
    from: formatLocalIsoDate(start),
    to: formatLocalIsoDate(end),
  };
}

export function hasActiveOwnerPendingFilter(
  filter: OwnerPendingDateFilterState
): boolean {
  return (
    filter.preset !== 'all' ||
    Boolean(filter.dateFrom.trim()) ||
    Boolean(filter.dateTo.trim()) ||
    filter.onlyMissingAmount
  );
}

export function filterOwnerPendingBookings<
  T extends Pick<OwnerPendingBooking, 'check_in_date' | 'owner_amount'>,
>(bookings: T[], filter: OwnerPendingDateFilterState): T[] {
  let from = filter.dateFrom.trim();
  let to = filter.dateTo.trim();

  if (
    (filter.preset === 'this_month' || filter.preset === 'last_month') &&
    !from &&
    !to
  ) {
    const range = getOwnerDatePresetRange(filter.preset);
    from = range.from;
    to = range.to;
  }

  return bookings.filter((booking) => {
    if (filter.onlyMissingAmount && booking.owner_amount !== null) {
      return false;
    }
    if (from && booking.check_in_date < from) {
      return false;
    }
    if (to && booking.check_in_date > to) {
      return false;
    }
    return true;
  });
}

function resolvePrimaryPayoutStatus(
  bookings: OwnerPropertyBooking[]
): OwnerPayoutStatus | null {
  if (bookings.length === 0) return null;
  let hasUnpaid = false;
  for (const booking of bookings) {
    if (booking.payout_status === 'not_set') return 'not_set';
    if (booking.payout_status === 'unpaid') hasUnpaid = true;
  }
  return hasUnpaid ? 'unpaid' : 'paid';
}

export function buildOwnerCalendarMonth(
  year: number,
  monthIndex: number,
  bookings: OwnerPropertyBooking[],
  prepaidDates: OwnerPrepaidDateRecord[] = []
): {
  weeks: OwnerCalendarWeekRow[];
  bookingsByDate: Record<string, OwnerPropertyBooking[]>;
  prepaidByDate: Record<string, OwnerPrepaidDateRecord[]>;
  summary: OwnerCalendarMonthSummary;
} {
  const monthPrefix = `${year}-${pad2(monthIndex + 1)}`;
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const daysInMonth = new Date(
    Date.UTC(year, monthIndex + 1, 0)
  ).getUTCDate();

  type DayCell = Extract<OwnerCalendarDayCell, { kind: 'day' }>;

  const cells: OwnerCalendarDayCell[] = [];
  const dayCellByIso = new Map<string, DayCell>();

  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push({ kind: 'empty', key: `empty-start-${i}` });
  }

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const isoDate = `${monthPrefix}-${pad2(dayNum)}`;
    const dayCell: DayCell = {
      kind: 'day',
      isoDate,
      dayNum,
      bookings: [],
      prepaidDates: [],
      primaryStatus: null,
      isRangeStart: false,
      isRangeMiddle: false,
      isRangeEnd: false,
    };
    cells.push(dayCell);
    dayCellByIso.set(isoDate, dayCell);
  }

  let trailingIdx = 0;
  while (cells.length % 7 !== 0) {
    cells.push({ kind: 'empty', key: `empty-end-${trailingIdx}` });
    trailingIdx += 1;
  }

  const confirmedBookings: OwnerPropertyBooking[] = [];
  const seenBookingIds = new Set<string>();
  for (const booking of bookings) {
    if (booking.status !== 'confirmed') continue;
    if (seenBookingIds.has(booking.id)) continue;
    seenBookingIds.add(booking.id);
    confirmedBookings.push(booking);
  }

  const coveredDatesById = new Map<string, string[]>();
  for (const booking of confirmedBookings) {
    const coveredDates = getStayCoveredDates(
      booking.check_in_date,
      booking.num_days
    );
    coveredDatesById.set(booking.id, coveredDates);

    const isMultiDay = coveredDates.length > 1;
    const firstDate = coveredDates[0];
    const lastDate = coveredDates[coveredDates.length - 1];

    for (const isoDate of coveredDates) {
      const dayCell = dayCellByIso.get(isoDate);
      if (!dayCell) continue;
      dayCell.bookings.push(booking);
      if (isMultiDay) {
        if (isoDate === firstDate) {
          dayCell.isRangeStart = true;
        } else if (isoDate === lastDate) {
          dayCell.isRangeEnd = true;
        } else {
          dayCell.isRangeMiddle = true;
        }
      }
    }
  }

  const bookingsByDate: Record<string, OwnerPropertyBooking[]> = {};
  const prepaidByDate: Record<string, OwnerPrepaidDateRecord[]> = {};

  for (const prepaid of prepaidDates) {
    if (prepaid.matched_booking_id !== null) continue;
    const dayCell = dayCellByIso.get(prepaid.stay_date);
    if (!dayCell) continue;
    dayCell.prepaidDates.push(prepaid);
    if (!prepaidByDate[prepaid.stay_date]) {
      prepaidByDate[prepaid.stay_date] = [];
    }
    prepaidByDate[prepaid.stay_date].push(prepaid);
  }

  for (const dayCell of dayCellByIso.values()) {
    dayCell.bookings.sort(
      (a, b) =>
        a.check_in_date.localeCompare(b.check_in_date) ||
        a.booking_code.localeCompare(b.booking_code)
    );
    dayCell.primaryStatus = resolvePrimaryPayoutStatus(dayCell.bookings);
    if (dayCell.bookings.length > 0) {
      bookingsByDate[dayCell.isoDate] = dayCell.bookings;
    }
  }

  const weeks: OwnerCalendarWeekRow[] = [];
  const shownLabelIds = new Set<string>();

  for (let i = 0; i < cells.length; i += 7) {
    const weekIndex = i / 7;
    const weekDays = cells.slice(i, i + 7);
    const colByIso = new Map<string, number>();

    for (let colIdx = 0; colIdx < weekDays.length; colIdx += 1) {
      const cell = weekDays[colIdx];
      if (cell.kind === 'day') {
        colByIso.set(cell.isoDate, colIdx);
      }
    }

    const weekSegments: OwnerCalendarSpanSegment[] = [];

    for (const booking of confirmedBookings) {
      const coveredDates = coveredDatesById.get(booking.id) ?? [];
      if (coveredDates.length === 0) continue;

      let minCol = Number.POSITIVE_INFINITY;
      let maxCol = Number.NEGATIVE_INFINITY;
      let firstWeekIso = '';
      let lastWeekIso = '';

      for (const isoDate of coveredDates) {
        const colIdx = colByIso.get(isoDate);
        if (colIdx === undefined) continue;
        if (colIdx < minCol) {
          minCol = colIdx;
          firstWeekIso = isoDate;
        }
        if (colIdx > maxCol) {
          maxCol = colIdx;
          lastWeekIso = isoDate;
        }
      }

      if (!Number.isFinite(minCol) || !Number.isFinite(maxCol)) continue;

      const showLabel = !shownLabelIds.has(booking.id);
      if (showLabel) {
        shownLabelIds.add(booking.id);
      }

      weekSegments.push({
        key: `${booking.id}-w${weekIndex}`,
        booking,
        startCol: minCol + 1,
        spanCols: maxCol - minCol + 1,
        lane: 0,
        startsInWeek: firstWeekIso === coveredDates[0],
        endsInWeek: lastWeekIso === coveredDates[coveredDates.length - 1],
        showLabel,
      });
    }

    weekSegments.sort(
      (a, b) =>
        a.startCol - b.startCol ||
        b.spanCols - a.spanCols ||
        a.booking.booking_code.localeCompare(b.booking.booking_code)
    );

    const laneEndCols: number[] = [];
    for (const segment of weekSegments) {
      const endCol = segment.startCol + segment.spanCols - 1;
      let assignedLane = -1;
      for (let laneIdx = 0; laneIdx < laneEndCols.length; laneIdx += 1) {
        if (laneEndCols[laneIdx] < segment.startCol) {
          assignedLane = laneIdx;
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = laneEndCols.length;
        laneEndCols.push(endCol);
      } else {
        laneEndCols[assignedLane] = endCol;
      }
      segment.lane = assignedLane;
    }

    weeks.push({
      weekIndex,
      days: weekDays,
      segments: weekSegments,
      laneCount: laneEndCols.length,
    });
  }

  let bookingCount = 0;
  let notSetCount = 0;
  let unpaidCount = 0;
  let paidCount = 0;
  let totalSetAmount = 0;

  const monthCheckInPrefix = `${monthPrefix}-`;
  for (const booking of confirmedBookings) {
    if (!booking.check_in_date.startsWith(monthCheckInPrefix)) continue;
    bookingCount += 1;
    if (booking.payout_status === 'not_set') {
      notSetCount += 1;
    } else if (booking.payout_status === 'unpaid') {
      unpaidCount += 1;
    } else {
      paidCount += 1;
    }
    if (booking.owner_amount !== null) {
      totalSetAmount += booking.owner_amount;
    }
  }

  for (const prepaid of prepaidDates) {
    if (prepaid.matched_booking_id !== null) continue;
    if (!prepaid.stay_date.startsWith(monthCheckInPrefix)) continue;
    totalSetAmount =
      Math.round((totalSetAmount + prepaid.allocated_amount) * 100) / 100;
  }

  return {
    weeks,
    bookingsByDate,
    prepaidByDate,
    summary: {
      bookingCount,
      notSetCount,
      unpaidCount,
      paidCount,
      totalSetAmount,
    },
  };
}
