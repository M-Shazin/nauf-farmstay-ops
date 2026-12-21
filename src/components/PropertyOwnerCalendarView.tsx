import { useMemo, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, X } from 'lucide-react';
import { formatAed, formatShortDate, getTodayIsoDate } from '../lib/format';
import {
  buildOwnerCalendarMonth,
  formatCompactCalendarAmount,
  formatDaysLabel,
  type OwnerCalendarSpanSegment,
  type OwnerCalendarWeekRow,
} from '../lib/ownerCalendar';
import type {
  OwnerPayoutStatus,
  OwnerPrepaidDateRecord,
  OwnerPropertyBooking,
} from '../types/ownerAmounts';

interface PropertyOwnerCalendarViewProps {
  propertyName: string;
  bookings: OwnerPropertyBooking[];
  unmatchedPrepaidDates: OwnerPrepaidDateRecord[];
  loadingBookingId: string | null;
  hidePrepaidHighlight: boolean;
  onToggleHidePrepaidHighlight: () => void;
  onOpenBooking: (bookingId: string) => void;
  onReleasePrepaidDate: (prepaidDateId: string) => Promise<void>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parseInitialYearMonth(todayIso: string): {
  year: number;
  month: number; // 0-indexed
} {
  const [y, m] = todayIso.split('-').map(Number);
  if (y && m) {
    return { year: y, month: m - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function getDayFillColor(status: OwnerPayoutStatus | null): string {
  switch (status) {
    case 'paid':
      return 'rgba(230, 236, 213, 0.55)';
    case 'unpaid':
      return 'rgba(252, 234, 206, 0.6)';
    case 'not_set':
      return 'rgba(252, 234, 206, 0.45)';
    default:
      return 'transparent';
  }
}

function getSegmentStyle(status: OwnerPayoutStatus): CSSProperties {
  switch (status) {
    case 'not_set':
      return {
        backgroundColor: 'var(--color-peach)',
        color: 'var(--color-deep-rust)',
        border: '1px dashed #c97a2b',
      };
    case 'unpaid':
      return {
        backgroundColor: 'var(--color-peach)',
        color: 'var(--color-charcoal)',
        border: '1px solid #c97a2b',
      };
    case 'paid':
      return {
        backgroundColor: 'var(--color-sage)',
        color: 'var(--color-forest-ink)',
        border: '1px solid var(--color-moss)',
      };
  }
}

function getSegmentLabel(seg: OwnerCalendarSpanSegment): string {
  if (seg.booking.payout_status === 'not_set') {
    return 'Pending';
  }
  const amountText = formatCompactCalendarAmount(seg.booking.owner_amount ?? 0);
  return seg.spanCols >= 2 ? `AED ${amountText}` : amountText;
}

function getDayCellSpanClasses(
  connectsLeft: boolean,
  connectsRight: boolean,
  isSelected: boolean
): { insetClass: string; radiusClass: string } {
  if (isSelected) {
    return {
      insetClass: 'left-[3px] right-[3px] md:left-[5px] md:right-[5px]',
      radiusClass: 'rounded-[10px] md:rounded-[12px]',
    };
  }

  const leftInset = connectsLeft ? 'left-0' : 'left-[3px] md:left-[5px]';
  const rightInset = connectsRight ? 'right-0' : 'right-[3px] md:right-[5px]';
  const leftRadius = connectsLeft
    ? 'rounded-l-none'
    : 'rounded-l-[10px] md:rounded-l-[12px]';
  const rightRadius = connectsRight
    ? 'rounded-r-none'
    : 'rounded-r-[10px] md:rounded-r-[12px]';

  return {
    insetClass: `${leftInset} ${rightInset}`,
    radiusClass: `${leftRadius} ${rightRadius}`,
  };
}

export function PropertyOwnerCalendarView({
  propertyName,
  bookings,
  unmatchedPrepaidDates,
  loadingBookingId,
  hidePrepaidHighlight,
  onToggleHidePrepaidHighlight,
  onOpenBooking,
  onReleasePrepaidDate,
}: PropertyOwnerCalendarViewProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const initialYm = useMemo(() => parseInitialYearMonth(todayIso), [todayIso]);

  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth, setViewMonth] = useState(initialYm.month);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [confirmingReleaseId, setConfirmingReleaseId] = useState<string | null>(
    null
  );
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);

  const { weeks, bookingsByDate, prepaidByDate, summary } = useMemo(
    () =>
      buildOwnerCalendarMonth(
        viewYear,
        viewMonth,
        bookings,
        unmatchedPrepaidDates
      ),
    [viewYear, viewMonth, bookings, unmatchedPrepaidDates]
  );

  async function handleConfirmRelease(prepaidId: string) {
    setReleasingId(prepaidId);
    setReleaseError(null);
    try {
      await onReleasePrepaidDate(prepaidId);
      setConfirmingReleaseId(null);
    } catch (err) {
      setReleaseError(
        err instanceof Error ? err.message : 'Failed to release pre-paid date.'
      );
    } finally {
      setReleasingId(null);
    }
  }

  function handlePrevMonth() {
    setSelectedDate(null);
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    setSelectedDate(null);
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    setSelectedDate(null);
    const [y, m] = todayIso.split('-').map(Number);
    if (y && m) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
  }

  const selectedDayBookings = selectedDate
    ? (bookingsByDate[selectedDate] ?? [])
    : [];
  const selectedDayPrepaid = selectedDate
    ? (prepaidByDate[selectedDate] ?? [])
    : [];
  const monthPrepaidCount = useMemo(
    () =>
      Object.values(prepaidByDate).reduce(
        (sum, items) => sum + items.length,
        0
      ),
    [prepaidByDate]
  );

  function renderWeekRow(week: OwnerCalendarWeekRow) {
    // Pack each pre-paid date pill into the lowest lane not occupied by a booking segment in that column
    const prepaidItems: Array<{
      isoDate: string;
      col: number;
      lane: number;
      totalPrepaid: number;
    }> = [];
    let maxPrepaidLane = -1;

    week.days.forEach((cell, colIdx) => {
      if (cell.kind !== 'day' || cell.prepaidDates.length === 0) return;
      const col = colIdx + 1;
      const occupiedLanes = new Set<number>();
      for (const seg of week.segments) {
        const segEnd = seg.startCol + seg.spanCols - 1;
        if (seg.startCol <= col && col <= segEnd) {
          occupiedLanes.add(seg.lane);
        }
      }
      let lane = 0;
      while (occupiedLanes.has(lane)) {
        lane += 1;
      }
      if (lane > maxPrepaidLane) {
        maxPrepaidLane = lane;
      }
      const totalPrepaid = cell.prepaidDates.reduce(
        (sum, item) => sum + item.allocated_amount,
        0
      );
      prepaidItems.push({ isoDate: cell.isoDate, col, lane, totalPrepaid });
    });

    const totalLanes = Math.max(week.laneCount, maxPrepaidLane + 1);
    const rowMinHeight = `${60 + Math.max(0, totalLanes - 1) * 24}px`;

    return (
      <div
        key={week.weekIndex}
        className="relative"
        style={{ minHeight: rowMinHeight }}
      >
        {/* Base 7-Column Day Grid (gap-0 so multi-day stays connect seamlessly; separate days get edge insets) */}
        <div className="grid grid-cols-7">
          {week.days.map((cell, colIdx) => {
            if (cell.kind === 'empty') {
              return <div key={cell.key} aria-hidden="true" />;
            }

            const col = colIdx + 1;
            const connectsLeft = week.segments.some((seg) => {
              const segEnd = seg.startCol + seg.spanCols - 1;
              return (
                (seg.startCol < col && col <= segEnd) ||
                (!seg.startsInWeek && seg.startCol === col)
              );
            });
            const connectsRight = week.segments.some((seg) => {
              const segEnd = seg.startCol + seg.spanCols - 1;
              return (
                (seg.startCol <= col && col < segEnd) ||
                (!seg.endsInWeek && segEnd === col)
              );
            });

            const isSelected = selectedDate === cell.isoDate;
            const isToday = cell.isoDate === todayIso;
            const hasPrepaid = cell.prepaidDates.length > 0;
            const { insetClass, radiusClass } = getDayCellSpanClasses(
              connectsLeft,
              connectsRight,
              isSelected
            );
            const fillColor =
              cell.primaryStatus !== null
                ? getDayFillColor(cell.primaryStatus)
                : hasPrepaid
                  ? hidePrepaidHighlight
                    ? 'rgba(230, 236, 213, 0.55)'
                    : 'rgba(178, 206, 231, 0.45)'
                  : 'transparent';
            const dayBadgeBg = cell.isRangeStart
              ? cell.primaryStatus === 'paid'
                ? 'rgba(7, 80, 63, 0.14)'
                : 'rgba(201, 122, 43, 0.2)'
              : 'transparent';

            return (
              <button
                key={cell.isoDate}
                type="button"
                onClick={() => {
                  setSelectedDate(cell.isoDate);
                  setConfirmingReleaseId(null);
                  setReleaseError(null);
                }}
                aria-pressed={isSelected}
                aria-label={`${formatShortDate(cell.isoDate)}${
                  cell.bookings.length > 0
                    ? `, ${cell.bookings.length} booking${
                        cell.bookings.length === 1 ? '' : 's'
                      }`
                    : ''
                }${hasPrepaid ? ', pre-paid date' : ''}${
                  cell.bookings.length === 0 && !hasPrepaid
                    ? ', no bookings'
                    : ''
                }`}
                className="relative flex flex-col items-center justify-start border-0 bg-transparent p-0 pt-1.5 cursor-pointer transition-opacity"
                style={{
                  minHeight: rowMinHeight,
                }}
              >
                {/* Edge-aware background tile: seamless across multi-day spans, padded between separate dates */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 ${insetClass} ${radiusClass}`}
                  style={{
                    backgroundColor: fillColor,
                    border: isSelected
                      ? '2px solid var(--color-forest-ink)'
                      : '2px solid transparent',
                  }}
                />

                <span
                  className="relative z-10 inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-1 text-[13px] font-semibold leading-none ops-tabular"
                  style={{
                    backgroundColor: dayBadgeBg,
                    color:
                      cell.isRangeStart && cell.primaryStatus === 'paid'
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-charcoal)',
                  }}
                >
                  {cell.dayNum}
                </span>

                {isToday && (
                  <span
                    className="relative z-10 mt-[2px] h-[2px] w-3 rounded-full"
                    style={{ backgroundColor: 'var(--color-forest-ink)' }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Spanning Booking-Bar & Pre-Paid Overlay */}
        {totalLanes > 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-[31px] space-y-1">
            {Array.from({ length: totalLanes }, (_, lane) => {
              const laneSegments = week.segments.filter(
                (seg) => seg.lane === lane
              );
              const lanePrepaid = prepaidItems.filter(
                (item) => item.lane === lane
              );

              return (
                <div key={lane} className="grid grid-cols-7 h-[20px]">
                  {laneSegments.map((seg) => {
                    const segStyle = getSegmentStyle(seg.booking.payout_status);
                    const leftRoundClass = seg.startsInWeek
                      ? 'rounded-l-full ml-[6px] md:ml-[11px]'
                      : 'rounded-l-none';
                    const rightRoundClass = seg.endsInWeek
                      ? 'rounded-r-full mr-[6px] md:mr-[11px]'
                      : 'rounded-r-none';

                    return (
                      <div
                        key={seg.key}
                        className={`flex h-[20px] items-center justify-center overflow-hidden px-1.5 text-[10px] font-semibold leading-none ops-tabular ${leftRoundClass} ${rightRoundClass}`}
                        style={{
                          ...segStyle,
                          gridColumn: `${seg.startCol} / span ${seg.spanCols}`,
                          gridRow: 1,
                        }}
                      >
                        {seg.showLabel ? (
                          <span className="truncate">
                            {getSegmentLabel(seg)}
                          </span>
                        ) : (
                          <span className="opacity-75" aria-hidden="true">
                            →
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {lanePrepaid.map((item) => (
                    <div
                      key={`prepaid-${item.isoDate}`}
                      className="mx-[6px] md:mx-[11px] flex h-[20px] items-center justify-center overflow-hidden rounded-full px-1.5 text-[10px] font-semibold leading-none ops-tabular"
                      style={{
                        backgroundColor: hidePrepaidHighlight
                          ? 'var(--color-sage)'
                          : 'var(--color-sky)',
                        color: hidePrepaidHighlight
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-charcoal)',
                        border: hidePrepaidHighlight
                          ? '1px solid var(--color-moss)'
                          : '1px solid #6e99c2',
                        gridColumn: `${item.col} / span 1`,
                        gridRow: 1,
                      }}
                    >
                      <span className="truncate">
                        {formatCompactCalendarAmount(item.totalPrepaid)}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Pre-Paid Highlight Toggle */}
      <div className="flex justify-end">
        <button
          type="button"
          aria-pressed={hidePrepaidHighlight}
          onClick={onToggleHidePrepaidHighlight}
          className="ops-pressable inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer"
          style={{
            backgroundColor: hidePrepaidHighlight
              ? 'var(--color-forest-ink)'
              : 'var(--color-white)',
            borderColor: hidePrepaidHighlight
              ? 'var(--color-forest-ink)'
              : 'var(--color-moss)',
            color: hidePrepaidHighlight
              ? 'var(--color-bone)'
              : 'var(--color-charcoal)',
          }}
        >
          {hidePrepaidHighlight ? (
            <>
              <Eye
                size={14}
                strokeWidth={2}
                style={{ color: 'var(--color-vivid-lime)' }}
                aria-hidden="true"
              />
              Pre-Paid Shown as Paid
            </>
          ) : (
            <>
              <EyeOff size={14} strokeWidth={2} aria-hidden="true" />
              Hide Pre-Paid Highlight
            </>
          )}
        </button>
      </div>

      {/* Monthly Calendar Card */}
      <div className="ops-card space-y-3">
        {/* 0. Resort Name Header */}
        <h2
          className="truncate border-b pb-2.5 text-center text-[17px] font-semibold leading-snug"
          style={{
            color: 'var(--color-charcoal)',
            borderColor: 'var(--color-moss)',
          }}
        >
          {propertyName}
        </h2>

        {/* 1. Month Navigation Row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="Previous month"
            className="ops-pressable flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <ChevronLeft size={18} strokeWidth={2} />
          </button>

          <div className="flex items-center gap-2">
            <span
              className="ops-tabular text-[15px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleJumpToday}
              className="ops-pressable rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-forest-ink)',
              }}
            >
              Today
            </button>
          </div>

          <button
            type="button"
            onClick={handleNextMonth}
            aria-label="Next month"
            className="ops-pressable flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <ChevronRight size={18} strokeWidth={2} />
          </button>
        </div>

        {/* 2. Compact Legend Row */}
        <div
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-[12px] px-3 py-2 text-[11px] font-semibold"
          style={{
            backgroundColor: 'var(--color-bone)',
            color: 'var(--color-graphite)',
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-[4px]"
              style={{
                backgroundColor: 'var(--color-peach)',
                border: '1px dashed #c97a2b',
              }}
              aria-hidden="true"
            />
            Not Set
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-[4px]"
              style={{
                backgroundColor: 'var(--color-peach)',
                border: '1px solid #c97a2b',
              }}
              aria-hidden="true"
            />
            Unpaid
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-[4px]"
              style={{
                backgroundColor: 'var(--color-sage)',
                border: '1px solid var(--color-moss)',
              }}
              aria-hidden="true"
            />
            Paid
          </span>
          {!hidePrepaidHighlight && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-3 rounded-[4px]"
                style={{
                  backgroundColor: 'var(--color-sky)',
                  border: '1px solid #6e99c2',
                }}
                aria-hidden="true"
              />
              Pre-Paid
            </span>
          )}
        </div>

        {/* 3. Compact Monthly Summary Row */}
        <div
          className="flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-[12px] font-semibold ops-tabular"
          style={{
            backgroundColor: 'var(--color-bone)',
            borderColor: 'var(--color-moss)',
            color: 'var(--color-charcoal)',
          }}
        >
          <span style={{ color: 'var(--color-graphite)' }}>
            {monthPrepaidCount > 0 && hidePrepaidHighlight
              ? `${summary.bookingCount + monthPrepaidCount} booked · ${summary.notSetCount} pending`
              : monthPrepaidCount > 0
                ? `${summary.bookingCount} booked · ${monthPrepaidCount} pre-paid · ${summary.notSetCount} pending`
                : `${summary.bookingCount} booked · ${summary.notSetCount} pending`}
          </span>
          <span style={{ color: 'var(--color-forest-ink)' }}>
            Total: AED {formatCompactCalendarAmount(summary.totalSetAmount)}
          </span>
        </div>

        {/* 4. Weekday Header */}
        <div className="grid grid-cols-7 text-center">
          {WEEKDAYS.map((wd) => (
            <div
              key={wd}
              className="py-1 text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              {wd}
            </div>
          ))}
        </div>

        {/* 5. Week Rows */}
        <div className="space-y-1.5 md:space-y-2.5">{weeks.map(renderWeekRow)}</div>
      </div>

      {/* Selected-Day Panel */}
      {selectedDate && (
        <div className="ops-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3
              className="ops-tabular text-[15px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {formatShortDate(selectedDate)} {selectedDate.slice(0, 4)}
            </h3>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(null);
              }}
              aria-label="Close selected date details"
              className="ops-pressable flex h-8 w-8 items-center justify-center rounded-full border cursor-pointer"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-charcoal)',
              }}
            >
              <X size={15} strokeWidth={2} />
            </button>
          </div>

          {releaseError && (
            <p
              role="alert"
              className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
              style={{
                backgroundColor: 'var(--color-terracotta)',
                color: 'var(--color-deep-rust)',
              }}
            >
              {releaseError}
            </p>
          )}

          {selectedDayPrepaid.length > 0 && (
            <div className="space-y-2">
              {selectedDayPrepaid.map((item) => {
                const isPast = item.stay_date < todayIso;
                const isConfirming = confirmingReleaseId === item.id;
                const isReleasing = releasingId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-[16px] border p-3 space-y-2"
                    style={{
                      backgroundColor: 'var(--color-sky)',
                      borderColor: '#6e99c2',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="ops-pill"
                        style={{
                          backgroundColor: isPast
                            ? 'var(--color-peach)'
                            : 'var(--color-white)',
                          color: 'var(--color-charcoal)',
                        }}
                      >
                        {isPast ? 'Unsold · Past Date' : 'Awaiting Booking'}
                      </span>
                      <span
                        className="ops-tabular text-[15px] font-semibold"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {formatAed(item.allocated_amount)}
                      </span>
                    </div>

                    <p
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      Pre-Paid Date
                      {item.notes ? ` · ${item.notes}` : ''}
                    </p>

                    {isConfirming ? (
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleConfirmRelease(item.id)}
                          disabled={isReleasing}
                          className="ops-btn-primary min-h-[38px] flex-1 px-3 text-[12px]"
                        >
                          {isReleasing ? 'Releasing...' : 'Confirm Release'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmingReleaseId(null);
                            setReleaseError(null);
                          }}
                          disabled={isReleasing}
                          className="ops-btn-secondary min-h-[38px] px-3 text-[12px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingReleaseId(item.id);
                          setReleaseError(null);
                        }}
                        className="ops-pressable min-h-[36px] rounded-full border px-3.5 text-[12px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--color-white)',
                          borderColor: '#6e99c2',
                          color: 'var(--color-charcoal)',
                        }}
                      >
                        Release to Credit
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {selectedDayBookings.length === 0 &&
          selectedDayPrepaid.length === 0 ? (
            <p
              className="rounded-[12px] px-3 py-4 text-center text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--color-bone)',
                color: 'var(--color-graphite)',
              }}
            >
              No confirmed bookings on this date.
            </p>
          ) : selectedDayBookings.length > 0 ? (
            <div className="space-y-2.5">
              {selectedDayBookings.map((booking) => {
                const isOpening = loadingBookingId === booking.id;

                return (
                  <div
                    key={booking.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenBooking(booking.id)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenBooking(booking.id);
                      }
                    }}
                    className="ops-card ops-card--interactive space-y-2.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--color-bone)' }}
                  >
                    {/* Top Row: Booking Code + Half-Day + Payout Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="ops-pill ops-tabular"
                          style={{
                            backgroundColor: 'var(--color-white)',
                            color: 'var(--color-charcoal)',
                            border: '1px solid var(--color-moss)',
                          }}
                        >
                          #{booking.booking_code}
                        </span>
                        {booking.status === 'cancelled' && (
                          <span className="ops-pill ops-pill--terracotta">
                            Cancelled
                          </span>
                        )}
                        {booking.num_days === 0.5 && (
                          <span className="ops-pill ops-pill--sky">
                            Half-Day
                          </span>
                        )}
                      </div>

                      {booking.payout_status === 'not_set' ? (
                        <span
                          className="ops-pill ops-pill--peach"
                          style={{
                            color: 'var(--color-deep-rust)',
                            border: '1px dashed #c97a2b',
                          }}
                        >
                          Amount Not Set
                        </span>
                      ) : booking.payout_status === 'unpaid' ? (
                        <span
                          className="ops-pill ops-pill--peach ops-tabular"
                          style={{ border: '1px solid #c97a2b' }}
                        >
                          Unpaid · {formatAed(booking.owner_amount ?? 0)}
                        </span>
                      ) : (
                        <span
                          className="ops-pill ops-pill--sage ops-tabular"
                          style={{ border: '1px solid var(--color-moss)' }}
                        >
                          Paid · {formatAed(booking.owner_amount ?? 0)}
                        </span>
                      )}
                    </div>

                    {/* Middle Row: Guest Name, Date Range & Days, Customer Amount */}
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className="truncate text-[16px] font-semibold leading-snug"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {booking.guest_name}
                        </p>
                        {isOpening && (
                          <span
                            className="shrink-0 text-[11px] font-semibold"
                            style={{ color: 'var(--color-forest-ink)' }}
                          >
                            Opening...
                          </span>
                        )}
                      </div>

                      <p
                        className="ops-tabular text-[13px]"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {booking.num_days > 0.5
                          ? `${formatShortDate(booking.check_in_date)} → ${formatShortDate(booking.check_out_date)}`
                          : formatShortDate(booking.check_in_date)}{' '}
                        · {formatDaysLabel(booking.num_days)}
                      </p>

                      <p
                        className="ops-tabular text-[12px] font-medium"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {booking.status === 'cancelled'
                          ? `Retained: ${formatAed(booking.total_paid ?? booking.customer_amount)}`
                          : `Customer: ${formatAed(booking.customer_amount)}`}
                      </p>
                    </div>

                    {/* Bottom Row: Read-only Payout Status */}
                    <div
                      className="flex items-center justify-between gap-2 border-t pt-2"
                      style={{ borderColor: 'var(--color-moss)' }}
                    >
                      <span
                        className="text-[12px] font-semibold"
                        style={{
                          color: booking.is_paid
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-graphite)',
                        }}
                      >
                        {booking.is_paid
                          ? 'Paid to owner'
                          : 'Pending owner payment'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
