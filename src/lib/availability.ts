import type {
  BookingListItem,
  PropertyBlockRecord,
  PropertyBookingSlot,
  PropertyOption,
  TightTurnoverWarning,
} from '../types/bookings';

export const DEFAULT_FULL_DAY_CHECK_IN_TIME = '15:00';
export const DEFAULT_FULL_DAY_CHECK_OUT_TIME = '12:00';
export const DEFAULT_HALF_DAY_CHECK_IN_TIME = '15:00';
export const DEFAULT_HALF_DAY_CHECK_OUT_TIME = '23:00';
export const DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME = '12:00';
export const TIGHT_TURNOVER_THRESHOLD_MINUTES = 120;

export type CalendarDayStatus =
  | 'available'
  | 'available_tight'
  | 'booked'
  | 'booked_pending'
  | 'blocked';

export interface CandidateStayEvaluation {
  isValidWindow: boolean;
  checkOutDate: string;
  conflicts: PropertyBookingSlot[];
  blockConflicts: PropertyBlockRecord[];
  tightTurnovers: TightTurnoverWarning[];
}

export interface CalendarDayEvaluation {
  isoDate: string;
  status: CalendarDayStatus;
  conflicts: PropertyBookingSlot[];
  blockConflicts: PropertyBlockRecord[];
  tightTurnovers: TightTurnoverWarning[];
  /** True when isoDate itself isn't occupied at check-in, but a multi-day stay starting on isoDate runs into a later booking or block. */
  isMultiDaySpilloverConflict: boolean;
}

export interface CandidateBlockEvaluation {
  isValidWindow: boolean;
  bookingConflicts: PropertyBookingSlot[];
  blockConflicts: PropertyBlockRecord[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Parses property/DB time text like "3:00 PM", "12:00 PM", "12:00 AM", "15:00", or "15:00:00"
 * into normalized 24-hour "HH:MM" suitable for <input type="time">.
 */
export function parsePropertyTimeTo24h(
  raw: string | null | undefined,
  fallback: string
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Match 12-hour format: e.g. "3:00 PM", "12:30 am", "9 AM"
  const match12 = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (match12) {
    const rawHours = Number(match12[1]);
    const mins = Number(match12[2] ?? '0');
    const period = match12[3].toUpperCase();
    if (
      !Number.isInteger(rawHours) ||
      rawHours < 1 ||
      rawHours > 12 ||
      !Number.isInteger(mins) ||
      mins < 0 ||
      mins > 59
    ) {
      return fallback;
    }
    let hours24 = rawHours % 12;
    if (period === 'PM') {
      hours24 += 12;
    }
    return `${pad2(hours24)}:${pad2(mins)}`;
  }

  // Match 24-hour format: e.g. "15:00", "15:00:00", "9:30"
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match24) {
    const hours24 = Number(match24[1]);
    const mins = Number(match24[2]);
    if (
      !Number.isInteger(hours24) ||
      hours24 < 0 ||
      hours24 > 23 ||
      !Number.isInteger(mins) ||
      mins < 0 ||
      mins > 59
    ) {
      return fallback;
    }
    return `${pad2(hours24)}:${pad2(mins)}`;
  }

  return fallback;
}

export function normalizeDbTime(
  raw: string | null | undefined,
  fallback: string
): string {
  return parsePropertyTimeTo24h(raw, fallback);
}

export function formatTime12h(hhmm: string): string {
  const normalized = parsePropertyTimeTo24h(hhmm, '');
  if (!normalized) return hhmm || '—';
  const [hStr, mStr] = normalized.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${period}`;
}

export function formatGapDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) {
    return '0 min (back-to-back)';
  }
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  if (hrs === 0) {
    return `${rem} min`;
  }
  if (rem === 0) {
    return `${hrs} hr`;
  }
  return `${hrs} hr ${rem} min`;
}

export function addIsoDays(isoDate: string, deltaDays: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return '';
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function computeCheckOutIsoDate(
  checkInDate: string,
  numDays: number
): string {
  if (!checkInDate) return '';
  if (numDays === 0.5) return checkInDate;
  const daysToAdd = Math.max(1, Math.round(numDays));
  return addIsoDays(checkInDate, daysToAdd);
}

export function toEpochMinutes(isoDate: string, hhmm: string): number {
  if (!isoDate || !hhmm) return Number.NaN;
  const dateParts = isoDate.split('-').map(Number);
  if (dateParts.length !== 3) return Number.NaN;
  const [year, month, day] = dateParts;
  if (!year || !month || !day) return Number.NaN;

  const normalized = parsePropertyTimeTo24h(hhmm, '');
  if (!normalized) return Number.NaN;
  const [hours, minutes] = normalized.split(':').map(Number);

  return Math.floor(Date.UTC(year, month - 1, day, hours, minutes) / 60000);
}

export function getPropertyDefaultTimes(
  property: PropertyOption | null | undefined,
  isHalfDay: boolean
): { checkInTime: string; checkOutTime: string } {
  const propCheckIn = parsePropertyTimeTo24h(
    property?.check_in,
    DEFAULT_FULL_DAY_CHECK_IN_TIME
  );
  if (isHalfDay) {
    const startMin = toEpochMinutes('2026-01-01', propCheckIn);
    const defaultEndMin = toEpochMinutes(
      '2026-01-01',
      DEFAULT_HALF_DAY_CHECK_OUT_TIME
    );
    return {
      checkInTime:
        startMin < defaultEndMin ? propCheckIn : DEFAULT_HALF_DAY_CHECK_IN_TIME,
      checkOutTime: DEFAULT_HALF_DAY_CHECK_OUT_TIME,
    };
  }

  return {
    checkInTime: propCheckIn,
    checkOutTime: parsePropertyTimeTo24h(
      property?.check_out,
      DEFAULT_FULL_DAY_CHECK_OUT_TIME
    ),
  };
}

export function isTimeWindowValid(
  checkInDate: string,
  checkInTime: string,
  numDays: number,
  checkOutTime: string
): boolean {
  const refDate = checkInDate || '2026-01-01';
  const refOutDate = computeCheckOutIsoDate(refDate, numDays);
  const startMin = toEpochMinutes(refDate, checkInTime);
  const endMin = toEpochMinutes(refOutDate, checkOutTime);
  return Number.isFinite(startMin) && Number.isFinite(endMin) && endMin > startMin;
}

export function getBlockWindowMinutes(block: {
  start_date: string;
  end_date: string;
  is_full_day: boolean;
  start_time: string;
  end_time: string;
}): { startMin: number; endMin: number } {
  if (block.is_full_day) {
    if (!block.start_date || !block.end_date || block.end_date < block.start_date) {
      return { startMin: Number.NaN, endMin: Number.NaN };
    }
    const startMin = toEpochMinutes(
      block.start_date,
      DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME
    );
    const endMin = toEpochMinutes(
      addIsoDays(block.end_date, 1),
      DEFAULT_BLOCK_FULL_DAY_BOUNDARY_TIME
    );
    return { startMin, endMin };
  }

  return {
    startMin: toEpochMinutes(block.start_date, block.start_time),
    endMin: toEpochMinutes(block.end_date, block.end_time),
  };
}

export function evaluateCandidateStay(params: {
  checkInDate: string;
  checkInTime: string;
  numDays: number;
  checkOutTime: string;
  propertyBookings: PropertyBookingSlot[];
  propertyBlocks?: PropertyBlockRecord[];
  excludeBookingId?: string | null;
}): CandidateStayEvaluation {
  const {
    checkInDate,
    checkInTime,
    numDays,
    checkOutTime,
    propertyBookings,
    propertyBlocks = [],
    excludeBookingId,
  } = params;

  const checkOutDate = computeCheckOutIsoDate(checkInDate, numDays);
  const startMin = toEpochMinutes(checkInDate, checkInTime);
  const endMin = toEpochMinutes(checkOutDate, checkOutTime);

  if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
    return {
      isValidWindow: false,
      checkOutDate,
      conflicts: [],
      blockConflicts: [],
      tightTurnovers: [],
    };
  }

  const conflicts: PropertyBookingSlot[] = [];
  const blockConflicts: PropertyBlockRecord[] = [];
  const tightTurnovers: TightTurnoverWarning[] = [];

  for (const slot of propertyBookings) {
    if (slot.status === 'cancelled') continue;
    if (excludeBookingId && slot.id === excludeBookingId) continue;

    const slotStart = toEpochMinutes(slot.check_in_date, slot.check_in_time);
    const slotEnd = toEpochMinutes(slot.check_out_date, slot.check_out_time);
    if (!Number.isFinite(slotStart) || !Number.isFinite(slotEnd)) continue;

    // 0-minute hard overlap check: strict interval intersection [start, end)
    if (slotStart < endMin && startMin < slotEnd) {
      conflicts.push(slot);
      continue;
    }

    // Tight turnover check (< 120 minutes between non-overlapping bookings)
    if (startMin >= slotEnd) {
      const gap = startMin - slotEnd;
      if (gap < TIGHT_TURNOVER_THRESHOLD_MINUTES) {
        tightTurnovers.push({
          direction: 'before_checkin',
          gapMinutes: gap,
          otherBookingId: slot.id,
          otherBookingCode: slot.booking_code,
          otherGuestName: slot.guest_name,
          otherCheckInDate: slot.check_in_date,
          otherCheckInTime: slot.check_in_time,
          otherCheckOutDate: slot.check_out_date,
          otherCheckOutTime: slot.check_out_time,
        });
      }
    } else if (slotStart >= endMin) {
      const gap = slotStart - endMin;
      if (gap < TIGHT_TURNOVER_THRESHOLD_MINUTES) {
        tightTurnovers.push({
          direction: 'after_checkout',
          gapMinutes: gap,
          otherBookingId: slot.id,
          otherBookingCode: slot.booking_code,
          otherGuestName: slot.guest_name,
          otherCheckInDate: slot.check_in_date,
          otherCheckInTime: slot.check_in_time,
          otherCheckOutDate: slot.check_out_date,
          otherCheckOutTime: slot.check_out_time,
        });
      }
    }
  }

  for (const block of propertyBlocks) {
    const { startMin: blockStart, endMin: blockEnd } =
      getBlockWindowMinutes(block);
    if (!Number.isFinite(blockStart) || !Number.isFinite(blockEnd)) continue;
    if (blockStart < endMin && startMin < blockEnd) {
      blockConflicts.push(block);
    }
  }

  conflicts.sort((a, b) => {
    const cmp = a.check_in_date.localeCompare(b.check_in_date);
    return cmp !== 0 ? cmp : a.check_in_time.localeCompare(b.check_in_time);
  });

  blockConflicts.sort((a, b) => {
    const cmp = a.start_date.localeCompare(b.start_date);
    return cmp !== 0 ? cmp : a.start_time.localeCompare(b.start_time);
  });

  tightTurnovers.sort((a, b) => a.gapMinutes - b.gapMinutes);

  return {
    isValidWindow: true,
    checkOutDate,
    conflicts,
    blockConflicts,
    tightTurnovers,
  };
}

export function evaluateCandidateBlock(params: {
  startDate: string;
  endDate: string;
  isFullDay: boolean;
  startTime: string;
  endTime: string;
  propertyBookings: PropertyBookingSlot[];
  propertyBlocks: PropertyBlockRecord[];
  excludeBlockId?: string | null;
}): CandidateBlockEvaluation {
  const {
    startDate,
    endDate,
    isFullDay,
    startTime,
    endTime,
    propertyBookings,
    propertyBlocks,
    excludeBlockId,
  } = params;

  const { startMin, endMin } = getBlockWindowMinutes({
    start_date: startDate,
    end_date: endDate,
    is_full_day: isFullDay,
    start_time: startTime,
    end_time: endTime,
  });

  if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
    return {
      isValidWindow: false,
      bookingConflicts: [],
      blockConflicts: [],
    };
  }

  const bookingConflicts: PropertyBookingSlot[] = [];
  for (const slot of propertyBookings) {
    if (slot.status === 'cancelled') continue;
    const slotStart = toEpochMinutes(slot.check_in_date, slot.check_in_time);
    const slotEnd = toEpochMinutes(slot.check_out_date, slot.check_out_time);
    if (!Number.isFinite(slotStart) || !Number.isFinite(slotEnd)) continue;
    if (slotStart < endMin && startMin < slotEnd) {
      bookingConflicts.push(slot);
    }
  }

  const blockConflicts: PropertyBlockRecord[] = [];
  for (const block of propertyBlocks) {
    if (excludeBlockId && block.id === excludeBlockId) continue;
    const { startMin: existingStart, endMin: existingEnd } =
      getBlockWindowMinutes(block);
    if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) {
      continue;
    }
    if (existingStart < endMin && startMin < existingEnd) {
      blockConflicts.push(block);
    }
  }

  bookingConflicts.sort((a, b) => a.check_in_date.localeCompare(b.check_in_date));
  blockConflicts.sort((a, b) => a.start_date.localeCompare(b.start_date));

  return {
    isValidWindow: true,
    bookingConflicts,
    blockConflicts,
  };
}

export function evaluateCalendarDay(params: {
  isoDate: string;
  checkInTime: string;
  numDays: number;
  checkOutTime: string;
  propertyBookings: PropertyBookingSlot[];
  propertyBlocks?: PropertyBlockRecord[];
  excludeBookingId?: string | null;
}): CalendarDayEvaluation {
  const {
    isoDate,
    checkInTime,
    numDays,
    checkOutTime,
    propertyBookings,
    propertyBlocks = [],
    excludeBookingId,
  } = params;

  const stayEval = evaluateCandidateStay({
    checkInDate: isoDate,
    checkInTime,
    numDays,
    checkOutTime,
    propertyBookings,
    propertyBlocks,
    excludeBookingId,
  });

  const hasBookingConflicts = stayEval.conflicts.length > 0;
  const hasBlockConflicts = stayEval.blockConflicts.length > 0;

  if (hasBookingConflicts || hasBlockConflicts) {
    const directBookings = stayEval.conflicts.filter(
      (c) => c.check_in_date <= isoDate
    );
    const hasDirectBooking = directBookings.length > 0;
    const hasDirectBlock = stayEval.blockConflicts.some(
      (b) => b.start_date <= isoDate
    );

    const relevantBookings = hasDirectBooking
      ? directBookings
      : stayEval.conflicts;
    const bookingDayStatus: CalendarDayStatus = relevantBookings.some(
      (c) => c.status === 'confirmed'
    )
      ? 'booked'
      : 'booked_pending';

    const status: CalendarDayStatus = hasDirectBooking
      ? bookingDayStatus
      : hasDirectBlock
        ? 'blocked'
        : hasBookingConflicts
          ? bookingDayStatus
          : 'blocked';

    const isMultiDaySpilloverConflict =
      numDays > 1 && !hasDirectBooking && !hasDirectBlock;

    return {
      isoDate,
      status,
      conflicts: stayEval.conflicts,
      blockConflicts: stayEval.blockConflicts,
      tightTurnovers: [],
      isMultiDaySpilloverConflict,
    };
  }

  return {
    isoDate,
    status:
      stayEval.tightTurnovers.length > 0 ? 'available_tight' : 'available',
    conflicts: [],
    blockConflicts: [],
    tightTurnovers: stayEval.tightTurnovers,
    isMultiDaySpilloverConflict: false,
  };
}

/**
 * Returns bookings and blocks touching a given calendar day (for inspection in the Availability tab).
 */
export function getItemsTouchingDate(
  isoDate: string,
  propertyBookings: PropertyBookingSlot[],
  propertyBlocks: PropertyBlockRecord[]
): {
  bookings: PropertyBookingSlot[];
  blocks: PropertyBlockRecord[];
} {
  const bookings = propertyBookings.filter(
    (b) =>
      b.status !== 'cancelled' &&
      b.check_in_date <= isoDate &&
      isoDate <= b.check_out_date
  );
  const blocks = propertyBlocks.filter(
    (b) => b.start_date <= isoDate && isoDate <= b.end_date
  );
  return { bookings, blocks };
}

/**
 * Returns the list of YYYY-MM-DD dates occupied by a stay starting on checkInDate.
 * Used to visually highlight multi-day spans in the calendar.
 */
export function getStayCoveredDates(
  checkInDate: string,
  numDays: number
): string[] {
  if (!checkInDate) return [];
  if (numDays === 0.5 || numDays <= 1) return [checkInDate];
  const count = Math.max(1, Math.round(numDays));
  const dates: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const next = addIsoDays(checkInDate, i);
    if (next) dates.push(next);
  }
  return dates;
}

/**
 * Computes tight-turnover warnings (< 2 hours gap between non-overlapping active bookings
 * on the same property) for the main Bookings list cards.
 */
export function computeBookingListTurnovers(
  bookings: BookingListItem[]
): Map<string, TightTurnoverWarning[]> {
  const result = new Map<string, TightTurnoverWarning[]>();
  const byProperty = new Map<string, BookingListItem[]>();

  for (const booking of bookings) {
    if (booking.status === 'cancelled' || !booking.property_id) continue;
    const list = byProperty.get(booking.property_id) ?? [];
    list.push(booking);
    byProperty.set(booking.property_id, list);
  }

  for (const propBookings of byProperty.values()) {
    if (propBookings.length < 2) continue;

    const withTimes = propBookings
      .map((booking) => ({
        booking,
        startMin: toEpochMinutes(booking.check_in_date, booking.check_in_time),
        endMin: toEpochMinutes(booking.check_out_date, booking.check_out_time),
      }))
      .filter(
        (item) =>
          Number.isFinite(item.startMin) && Number.isFinite(item.endMin)
      );

    for (let i = 0; i < withTimes.length; i += 1) {
      for (let j = i + 1; j < withTimes.length; j += 1) {
        const a = withTimes[i];
        const b = withTimes[j];

        // Case 1: a finishes before or right when b starts
        if (b.startMin >= a.endMin) {
          const gap = b.startMin - a.endMin;
          if (gap < TIGHT_TURNOVER_THRESHOLD_MINUTES) {
            pushWarning(result, a.booking.id, {
              direction: 'after_checkout',
              gapMinutes: gap,
              otherBookingId: b.booking.id,
              otherBookingCode: b.booking.booking_code,
              otherGuestName: b.booking.customer?.guest_name ?? 'Guest',
              otherCheckInDate: b.booking.check_in_date,
              otherCheckInTime: b.booking.check_in_time,
              otherCheckOutDate: b.booking.check_out_date,
              otherCheckOutTime: b.booking.check_out_time,
            });
            pushWarning(result, b.booking.id, {
              direction: 'before_checkin',
              gapMinutes: gap,
              otherBookingId: a.booking.id,
              otherBookingCode: a.booking.booking_code,
              otherGuestName: a.booking.customer?.guest_name ?? 'Guest',
              otherCheckInDate: a.booking.check_in_date,
              otherCheckInTime: a.booking.check_in_time,
              otherCheckOutDate: a.booking.check_out_date,
              otherCheckOutTime: a.booking.check_out_time,
            });
          }
        }
        // Case 2: b finishes before or right when a starts
        else if (a.startMin >= b.endMin) {
          const gap = a.startMin - b.endMin;
          if (gap < TIGHT_TURNOVER_THRESHOLD_MINUTES) {
            pushWarning(result, b.booking.id, {
              direction: 'after_checkout',
              gapMinutes: gap,
              otherBookingId: a.booking.id,
              otherBookingCode: a.booking.booking_code,
              otherGuestName: a.booking.customer?.guest_name ?? 'Guest',
              otherCheckInDate: a.booking.check_in_date,
              otherCheckInTime: a.booking.check_in_time,
              otherCheckOutDate: a.booking.check_out_date,
              otherCheckOutTime: a.booking.check_out_time,
            });
            pushWarning(result, a.booking.id, {
              direction: 'before_checkin',
              gapMinutes: gap,
              otherBookingId: b.booking.id,
              otherBookingCode: b.booking.booking_code,
              otherGuestName: b.booking.customer?.guest_name ?? 'Guest',
              otherCheckInDate: b.booking.check_in_date,
              otherCheckInTime: b.booking.check_in_time,
              otherCheckOutDate: b.booking.check_out_date,
              otherCheckOutTime: b.booking.check_out_time,
            });
          }
        }
      }
    }
  }

  for (const list of result.values()) {
    list.sort((a, b) => a.gapMinutes - b.gapMinutes);
  }

  return result;
}

function pushWarning(
  map: Map<string, TightTurnoverWarning[]>,
  bookingId: string,
  warning: TightTurnoverWarning
) {
  const existing = map.get(bookingId) ?? [];
  existing.push(warning);
  map.set(bookingId, existing);
}

export function formatTurnoverDetail(warning: TightTurnoverWarning): string {
  const gap = formatGapDuration(warning.gapMinutes);
  if (warning.direction === 'before_checkin') {
    return `${gap} gap after #${warning.otherBookingCode} (checks out ${formatTime12h(warning.otherCheckOutTime)})`;
  }
  return `${gap} gap before #${warning.otherBookingCode} (checks in ${formatTime12h(warning.otherCheckInTime)})`;
}
