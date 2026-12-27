import { getStayCoveredDates } from './availability.ts';
import { resolvePreviewDayType } from './dayTypes.ts';
import { roundCurrency } from './ownerPaymentAllocation.ts';
import type {
  BookingStatus,
  DayTypeRecord,
  SpecialDayRecord,
} from '../types/bookings.ts';
import type {
  OwnerPrepaidDateRecord,
  OwnerPropertyBooking,
  OwnerTransferRecord,
} from '../types/ownerAmounts.ts';

export interface OwnerRateHistoryEntry {
  kind: 'booking' | 'prepaid_date';
  /** ISO timestamp when this owner transfer/payment was recorded */
  paidAt: string;
  /** Primary ISO stay date (check_in_date for bookings, stay_date for pre-paid dates) */
  stayDate: string;
  /** 0.5 for half-day, 1 for 1-day/pre-paid date, >= 2 for multi-day */
  numDays: number;
  /** Full owner amount paid (> 0; 0-amount and cancelled records are excluded) */
  ownerAmount: number;
  /** Booking status (only relevant when kind === 'booking') */
  status?: BookingStatus;
  /** Booking day_type_id if known */
  dayTypeId?: string | null;
  /** Whether day_type_id was manually set on the booking */
  dayTypeManual?: boolean;
  /** Display name for booking's day type if already resolved */
  dayTypeName?: string | null;
}

export interface DefaultOwnerAmountTarget {
  checkInDate: string;
  numDays: number;
  status?: BookingStatus;
  dayTypeId?: string | null;
  dayTypeManual?: boolean;
  dayTypeName?: string | null;
  /** Stay dates already covered by pre-paid dates (excluded from remaining-due calculation) */
  excludeDates?: string[];
}

export interface DefaultOwnerAmountResult {
  amount: number;
  isFallback: boolean;
  label: string;
}

interface ResolvedDayType {
  key: string;
  name: string;
}

interface NormalizedHistoryItem {
  kind: 'booking' | 'prepaid_date';
  paidAtMs: number;
  stayDate: string;
  numDays: number;
  isHalfDay: boolean;
  /** True for 1-day bookings, pre-paid dates, and multi-day stays where all nights share one Day Type */
  isPureDayType: boolean;
  isSingleDay: boolean;
  primaryDayType: ResolvedDayType;
  /** For half-day: full half-day rate; for full-day: per-night rate */
  unitRate: number;
}

function parseIsoDateParts(
  isoDate: string
): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return null;
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function resolveDateDayType(
  isoDate: string,
  dayTypes: DayTypeRecord[],
  specialDays: SpecialDayRecord[]
): ResolvedDayType | null {
  const resolved = resolvePreviewDayType(isoDate, dayTypes, specialDays);
  if (resolved) {
    return { key: resolved.id, name: resolved.name };
  }

  const parts = parseIsoDateParts(isoDate);
  if (!parts) return null;
  const dow = new Date(parts.year, parts.month - 1, parts.day).getDay();
  const isHoliday = dow === 5 || dow === 6;
  return isHoliday
    ? { key: 'slug:holiday', name: 'Holiday' }
    : { key: 'slug:working_day', name: 'Working Day' };
}

function resolveExplicitOrAutoDayType(
  isoDate: string,
  dayTypeId: string | null | undefined,
  dayTypeManual: boolean | undefined,
  dayTypeName: string | null | undefined,
  dayTypes: DayTypeRecord[],
  specialDays: SpecialDayRecord[]
): ResolvedDayType | null {
  if (dayTypeId) {
    const matched = dayTypes.find((dt) => dt.id === dayTypeId);
    if (matched) {
      return { key: matched.id, name: matched.name };
    }
    if (dayTypeManual || dayTypeName) {
      return { key: dayTypeId, name: dayTypeName?.trim() || 'Custom Day' };
    }
  }
  return resolveDateDayType(isoDate, dayTypes, specialDays);
}

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function normalizeHistory(
  history: OwnerRateHistoryEntry[],
  dayTypes: DayTypeRecord[],
  specialDays: SpecialDayRecord[]
): NormalizedHistoryItem[] {
  const items: NormalizedHistoryItem[] = [];

  for (const entry of history) {
    if (entry.status === 'cancelled') continue;
    if (!Number.isFinite(entry.ownerAmount) || entry.ownerAmount <= 0) continue;
    if (!Number.isFinite(entry.numDays) || entry.numDays <= 0) continue;
    if (!parseIsoDateParts(entry.stayDate)) continue;

    const isHalfDay = entry.kind === 'booking' && entry.numDays === 0.5;
    const isSingleDay = entry.kind === 'prepaid_date' || entry.numDays === 1;

    const primaryDayType =
      entry.kind === 'booking'
        ? resolveExplicitOrAutoDayType(
            entry.stayDate,
            entry.dayTypeId,
            entry.dayTypeManual,
            entry.dayTypeName,
            dayTypes,
            specialDays
          )
        : resolveDateDayType(entry.stayDate, dayTypes, specialDays);

    if (!primaryDayType) continue;

    let isPureDayType = isSingleDay || isHalfDay;
    if (!isSingleDay && !isHalfDay) {
      const coveredDates = getStayCoveredDates(entry.stayDate, entry.numDays);
      if (coveredDates.length <= 1) {
        isPureDayType = true;
      } else {
        isPureDayType = coveredDates.every((date, idx) => {
          const nightDt =
            idx === 0 && entry.dayTypeManual
              ? primaryDayType
              : resolveDateDayType(date, dayTypes, specialDays);
          return nightDt !== null && nightDt.key === primaryDayType.key;
        });
      }
    }

    const unitRate = isHalfDay
      ? roundCurrency(entry.ownerAmount)
      : roundCurrency(entry.ownerAmount / entry.numDays);

    if (unitRate <= 0) continue;

    items.push({
      kind: entry.kind,
      paidAtMs: parseTimestampMs(entry.paidAt),
      stayDate: entry.stayDate,
      numDays: entry.numDays,
      isHalfDay,
      isPureDayType,
      isSingleDay,
      primaryDayType,
      unitRate,
    });
  }

  // Sort most recently paid first; tie-break by single-day purity, then stayDate desc
  items.sort((a, b) => {
    if (b.paidAtMs !== a.paidAtMs) return b.paidAtMs - a.paidAtMs;
    if (a.isSingleDay !== b.isSingleDay) return a.isSingleDay ? -1 : 1;
    return b.stayDate.localeCompare(a.stayDate);
  });

  return items;
}

interface NightRateResolution {
  rate: number;
  isFallback: boolean;
  sourceDayTypeName: string;
  fromHalfDay: boolean;
}

function resolveFullDayUnitRate(
  targetDayType: ResolvedDayType,
  items: NormalizedHistoryItem[]
): NightRateResolution | null {
  const fullDayItems = items.filter((item) => !item.isHalfDay);

  // Tier 1: Most recent pure-day-type full-day payout (1-day, pre-paid date, or homogeneous multi-day)
  const exactPure = fullDayItems.find(
    (item) => item.isPureDayType && item.primaryDayType.key === targetDayType.key
  );
  if (exactPure) {
    return {
      rate: exactPure.unitRate,
      isFallback: false,
      sourceDayTypeName: exactPure.primaryDayType.name,
      fromHalfDay: false,
    };
  }

  // Tier 2: Most recent mixed multi-day payout with matching check-in day type
  const exactMixed = fullDayItems.find(
    (item) => !item.isPureDayType && item.primaryDayType.key === targetDayType.key
  );
  if (exactMixed) {
    return {
      rate: exactMixed.unitRate,
      isFallback: false,
      sourceDayTypeName: exactMixed.primaryDayType.name,
      fromHalfDay: false,
    };
  }

  // Tier 3: Fallback to most recent full-day payout across any Day Type (prefer pure on tie)
  const fallbackFull = fullDayItems[0];
  if (fallbackFull) {
    return {
      rate: fallbackFull.unitRate,
      isFallback: true,
      sourceDayTypeName: fallbackFull.primaryDayType.name,
      fromHalfDay: false,
    };
  }

  // Tier 4: Only Half-Day history exists for this property
  const fallbackHalf = items[0];
  if (fallbackHalf) {
    return {
      rate: fallbackHalf.unitRate,
      isFallback: true,
      sourceDayTypeName: fallbackHalf.primaryDayType.name,
      fromHalfDay: true,
    };
  }

  return null;
}

/**
 * Computes the default owner payout amount for a booking (or single pre-paid date)
 * based on the property's most recent paid owner history.
 */
export function computeDefaultOwnerAmount(
  target: DefaultOwnerAmountTarget,
  history: OwnerRateHistoryEntry[],
  dayTypes: DayTypeRecord[],
  specialDays: SpecialDayRecord[]
): DefaultOwnerAmountResult | null {
  if (target.status === 'cancelled') return null;
  if (!parseIsoDateParts(target.checkInDate)) return null;
  if (!Number.isFinite(target.numDays) || target.numDays <= 0) return null;

  const items = normalizeHistory(history, dayTypes, specialDays);
  if (items.length === 0) return null;

  // Half-Day branch (0.5 days)
  if (target.numDays === 0.5) {
    const excludeSet = new Set(target.excludeDates ?? []);
    if (excludeSet.has(target.checkInDate)) {
      return {
        amount: 0,
        isFallback: false,
        label: 'Covered by pre-paid date',
      };
    }

    const targetDt = resolveExplicitOrAutoDayType(
      target.checkInDate,
      target.dayTypeId,
      target.dayTypeManual,
      target.dayTypeName,
      dayTypes,
      specialDays
    );
    if (!targetDt) return null;

    const halfDayItems = items.filter((item) => item.isHalfDay);

    const exactHalf = halfDayItems.find(
      (item) => item.primaryDayType.key === targetDt.key
    );
    if (exactHalf) {
      return {
        amount: exactHalf.unitRate,
        isFallback: false,
        label: `Default from last ${exactHalf.primaryDayType.name} Half-Day payout`,
      };
    }

    const fallbackHalf = halfDayItems[0];
    if (fallbackHalf) {
      return {
        amount: fallbackHalf.unitRate,
        isFallback: true,
        label: `Fallback from last ${fallbackHalf.primaryDayType.name} Half-Day payout`,
      };
    }

    const fullFallback = resolveFullDayUnitRate(targetDt, items);
    if (!fullFallback) return null;

    return {
      amount: fullFallback.rate,
      isFallback: true,
      label: `Fallback from last ${fullFallback.sourceDayTypeName} full-day payout`,
    };
  }

  // Full-Day (1-day or multi-day) branch
  const allStayDates = getStayCoveredDates(target.checkInDate, target.numDays);
  if (allStayDates.length === 0) return null;

  const excludeSet = new Set(target.excludeDates ?? []);
  const billableDates = allStayDates.filter((date) => !excludeSet.has(date));
  const hadPrepaidExclusions = billableDates.length < allStayDates.length;

  if (billableDates.length === 0) {
    return {
      amount: 0,
      isFallback: false,
      label: 'Covered by pre-paid dates',
    };
  }

  const nightResults: Array<{
    targetDayType: ResolvedDayType;
    resolved: NightRateResolution;
  }> = [];

  for (const date of billableDates) {
    const isCheckInDate = date === target.checkInDate;
    const nightDt =
      isCheckInDate && (target.dayTypeManual || allStayDates.length === 1)
        ? resolveExplicitOrAutoDayType(
            date,
            target.dayTypeId,
            target.dayTypeManual,
            target.dayTypeName,
            dayTypes,
            specialDays
          )
        : resolveDateDayType(date, dayTypes, specialDays);

    if (!nightDt) return null;

    const resolved = resolveFullDayUnitRate(nightDt, items);
    if (!resolved) return null;

    nightResults.push({ targetDayType: nightDt, resolved });
  }

  const totalAmount = roundCurrency(
    nightResults.reduce((sum, n) => sum + n.resolved.rate, 0)
  );
  const anyFallback = nightResults.some((n) => n.resolved.isFallback);
  const allFallback = nightResults.every((n) => n.resolved.isFallback);

  // Single billable night (normal 1-day stay, pre-paid date, or multi-day stay with 1 remaining night)
  if (nightResults.length === 1) {
    const { resolved } = nightResults[0];
    const remainingSuffix = hadPrepaidExclusions ? ' (1 remaining night)' : '';
    if (!resolved.isFallback) {
      return {
        amount: totalAmount,
        isFallback: false,
        label: `Default from last ${resolved.sourceDayTypeName} payout${remainingSuffix}`,
      };
    }
    const kindWord = resolved.fromHalfDay ? ' Half-Day' : '';
    return {
      amount: totalAmount,
      isFallback: true,
      label: `Fallback from last ${resolved.sourceDayTypeName}${kindWord} payout${remainingSuffix}`,
    };
  }

  // Multi-night label summary
  const remainingSuffix = hadPrepaidExclusions ? ' remaining' : '';
  const distinctTargetNames = Array.from(
    new Set(nightResults.map((n) => n.targetDayType.name))
  );
  const distinctSourceNames = Array.from(
    new Set(
      nightResults.map((n) =>
        n.resolved.fromHalfDay
          ? `${n.resolved.sourceDayTypeName} Half-Day`
          : n.resolved.sourceDayTypeName
      )
    )
  );

  if (!anyFallback) {
    if (distinctTargetNames.length === 1) {
      return {
        amount: totalAmount,
        isFallback: false,
        label: `Default from last ${distinctTargetNames[0]} payout (${nightResults.length}${remainingSuffix} nights)`,
      };
    }

    const counts = new Map<string, number>();
    for (const n of nightResults) {
      counts.set(
        n.targetDayType.name,
        (counts.get(n.targetDayType.name) ?? 0) + 1
      );
    }
    const parts = Array.from(counts.entries()).map(
      ([name, count]) => `${count}× ${name}`
    );
    return {
      amount: totalAmount,
      isFallback: false,
      label: `Default: ${parts.join(' + ')}`,
    };
  }

  if (allFallback && distinctSourceNames.length === 1) {
    return {
      amount: totalAmount,
      isFallback: true,
      label: `Fallback from last ${distinctSourceNames[0]} payout (${nightResults.length}${remainingSuffix} nights)`,
    };
  }

  const fallbackSources = Array.from(
    new Set(
      nightResults
        .filter((n) => n.resolved.isFallback)
        .map((n) =>
          n.resolved.fromHalfDay
            ? `${n.resolved.sourceDayTypeName} Half-Day`
            : n.resolved.sourceDayTypeName
        )
    )
  );
  return {
    amount: totalAmount,
    isFallback: true,
    label: `Includes fallback from last ${fallbackSources.join(', ')} payout (${nightResults.length}${remainingSuffix} nights)`,
  };
}

/**
 * Convenience helper for a single Pre-Paid Future Date entry.
 */
export function computeDefaultPrepaidDateAmount(
  stayDate: string,
  history: OwnerRateHistoryEntry[],
  dayTypes: DayTypeRecord[],
  specialDays: SpecialDayRecord[]
): DefaultOwnerAmountResult | null {
  return computeDefaultOwnerAmount(
    {
      checkInDate: stayDate,
      numDays: 1,
    },
    history,
    dayTypes,
    specialDays
  );
}

/**
 * Builds eligible paid rate history for a property from OwnerAmounts summary data.
 */
export function buildPropertyRateHistoryFromSummary(
  allBookings: OwnerPropertyBooking[],
  transfers: OwnerTransferRecord[],
  prepaidDates: OwnerPrepaidDateRecord[]
): OwnerRateHistoryEntry[] {
  const transferCreatedAtById = new Map<string, string>();
  for (const transfer of transfers) {
    transferCreatedAtById.set(transfer.id, transfer.created_at);
  }

  const entries: OwnerRateHistoryEntry[] = [];

  for (const booking of allBookings) {
    if (!booking.is_paid || booking.status === 'cancelled') continue;
    if (booking.owner_amount === null || booking.owner_amount <= 0) continue;

    const paidAt =
      (booking.transfer_id
        ? transferCreatedAtById.get(booking.transfer_id)
        : null) ?? booking.created_at;

    entries.push({
      kind: 'booking',
      paidAt,
      stayDate: booking.check_in_date,
      numDays: booking.num_days,
      ownerAmount: booking.owner_amount,
      status: booking.status,
      dayTypeId: booking.day_type_id ?? null,
      dayTypeManual: booking.day_type_manual ?? false,
      dayTypeName: booking.day_type?.name ?? null,
    });
  }

  for (const prepaid of prepaidDates) {
    if (prepaid.allocated_amount <= 0) continue;
    const paidAt =
      transferCreatedAtById.get(prepaid.transfer_id) ?? prepaid.created_at;

    entries.push({
      kind: 'prepaid_date',
      paidAt,
      stayDate: prepaid.stay_date,
      numDays: 1,
      ownerAmount: prepaid.allocated_amount,
    });
  }

  return entries;
}
