import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  evaluateCalendarDay,
  formatTime12h,
  getStayCoveredDates,
  type CalendarDayEvaluation,
} from '../lib/availability';
import { formatShortDate, getTodayIsoDate } from '../lib/format';
import { BottomSheet } from './ViewportSheet';
import type {
  PropertyBlockRecord,
  PropertyBookingSlot,
} from '../types/bookings';

interface AvailabilityCalendarSheetProps {
  propertyName: string;
  propertyCode: string | null;
  selectedDate: string;
  checkInTime: string;
  checkOutTime: string;
  numDays: number;
  propertyBookings: PropertyBookingSlot[];
  propertyBlocks: PropertyBlockRecord[];
  loading: boolean;
  loadError: string | null;
  excludeBookingId?: string | null;
  onRetryLoad: () => void;
  onSelectDate: (isoDate: string) => void;
  onClose: () => void;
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

function parseInitialYearMonth(selectedDate: string, todayIso: string): {
  year: number;
  month: number; // 0-indexed
} {
  const source = selectedDate || todayIso;
  const [y, m] = source.split('-').map(Number);
  if (y && m) {
    return { year: y, month: m - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export function AvailabilityCalendarSheet({
  propertyName,
  propertyCode,
  selectedDate,
  checkInTime,
  checkOutTime,
  numDays,
  propertyBookings,
  propertyBlocks,
  loading,
  loadError,
  excludeBookingId,
  onRetryLoad,
  onSelectDate,
  onClose,
}: AvailabilityCalendarSheetProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const initialYm = useMemo(
    () => parseInitialYearMonth(selectedDate, todayIso),
    [selectedDate, todayIso]
  );

  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth, setViewMonth] = useState(initialYm.month);
  const [monthDirection, setMonthDirection] = useState<'prev' | 'next' | 'none'>('none');
  const [inspectedDay, setInspectedDay] =
    useState<CalendarDayEvaluation | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const stayCoveredSet = useMemo(
    () => new Set(getStayCoveredDates(selectedDate, numDays)),
    [selectedDate, numDays]
  );

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0)
    ).getUTCDate();

    const cells: Array<
      | { kind: 'empty'; key: string }
      | { kind: 'day'; dayNum: number; evalData: CalendarDayEvaluation }
    > = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ kind: 'empty', key: `empty-${i}` });
    }

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
      const isoDate = toIsoDate(viewYear, viewMonth, dayNum);
      const evalData = evaluateCalendarDay({
        isoDate,
        checkInTime,
        numDays,
        checkOutTime,
        propertyBookings,
        propertyBlocks,
        excludeBookingId,
      });
      cells.push({ kind: 'day', dayNum, evalData });
    }

    return cells;
  }, [
    viewYear,
    viewMonth,
    checkInTime,
    numDays,
    checkOutTime,
    propertyBookings,
    propertyBlocks,
    excludeBookingId,
  ]);

  function handlePrevMonth() {
    setInspectedDay(null);
    setMonthDirection('prev');
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    setInspectedDay(null);
    setMonthDirection('next');
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    setInspectedDay(null);
    const [y, m] = todayIso.split('-').map(Number);
    if (y && m) {
      const targetIdx = y * 12 + (m - 1);
      const currentIdx = viewYear * 12 + viewMonth;
      if (targetIdx !== currentIdx) {
        setMonthDirection(targetIdx > currentIdx ? 'next' : 'prev');
      }
      setViewYear(y);
      setViewMonth(m - 1);
    }
  }

  const durationSummary =
    numDays === 0.5
      ? 'Half-Day'
      : numDays === 1
        ? '1 Full Day'
        : `${numDays} Full Days`;

  return (
    <BottomSheet
      zIndex={60}
      onBackdropClick={onClose}
      sheetBackgroundColor="var(--color-white)"
    >
      {({ isKeyboardOpen, isDesktop }) => (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="availability-calendar-title"
          className={`${
            isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
          } pointer-events-auto w-full max-w-[430px] md:max-w-[520px] max-h-full overflow-y-auto overscroll-contain rounded-t-[20px] md:rounded-[20px] border-t md:border px-4 md:px-6 pt-4 md:pt-5`}
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
            paddingBottom: isDesktop
              ? '24px'
              : isKeyboardOpen
                ? '12px'
                : 'max(20px, var(--safe-bottom))',
          }}
          onClick={(e) => e.stopPropagation()}
        >
        {/* Header */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2
              id="availability-calendar-title"
              className="truncate text-[17px] font-semibold leading-snug"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {propertyName}
              {propertyCode ? ` (${propertyCode})` : ''}
            </h2>
            <p
              className="ops-tabular inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium"
              style={{
                backgroundColor: 'var(--color-bone)',
                color: 'var(--color-graphite)',
                border: '1px solid var(--color-moss)',
              }}
            >
              <Clock size={12} strokeWidth={2} aria-hidden="true" />
              <span>
                {durationSummary} · {formatTime12h(checkInTime)} →{' '}
                {formatTime12h(checkOutTime)}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close availability calendar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-bone)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <X size={18} strokeWidth={2} />
          </button>
        </div>

        {/* Loading / Error State */}
        {loading ? (
          <div
            className="rounded-[16px] border py-12 text-center"
            style={{
              backgroundColor: 'var(--color-bone)',
              borderColor: 'var(--color-moss)',
            }}
          >
            <p
              className="text-[14px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Checking live availability...
            </p>
          </div>
        ) : loadError ? (
          <div className="space-y-3 py-4">
            <div
              role="alert"
              className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--color-terracotta)',
                color: 'var(--color-deep-rust)',
              }}
            >
              {loadError}
            </div>
            <button
              type="button"
              onClick={onRetryLoad}
              className="ops-btn-secondary w-full"
            >
              <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
              Retry loading calendar
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Month Navigation Row */}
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

              <div className="flex items-center gap-2 overflow-hidden">
                <span
                  key={`sheet-title-${viewYear}-${viewMonth}`}
                  className={`ops-tabular text-[15px] font-semibold ${
                    monthDirection === 'next'
                      ? 'ops-animate-cal-next'
                      : monthDirection === 'prev'
                        ? 'ops-animate-cal-prev'
                        : ''
                  }`}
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

            {/* Legend */}
            <div
              className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 rounded-[12px] px-3 py-2 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--color-bone)',
                color: 'var(--color-graphite)',
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-3 w-3 rounded-[4px] border"
                  style={{
                    backgroundColor: 'var(--color-sage)',
                    borderColor: 'var(--color-moss)',
                  }}
                  aria-hidden="true"
                />
                Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-3 w-3 rounded-[4px] border"
                  style={{
                    backgroundColor: 'var(--color-deep-rust)',
                    borderColor: 'var(--color-deep-rust)',
                  }}
                  aria-hidden="true"
                />
                Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-3 w-3 rounded-[4px]"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    border: '1.5px dashed var(--color-deep-rust)',
                  }}
                  aria-hidden="true"
                />
                Pending
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="ops-cal-blocked inline-block h-3 w-3 rounded-[4px] border"
                  style={{
                    borderColor: 'var(--color-graphite)',
                  }}
                  aria-hidden="true"
                />
                Blocked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: '#c97a2b',
                  }}
                  aria-hidden="true"
                />
                &lt; 2 hr gap
              </span>
            </div>

            {/* Weekday Header */}
            <div className="grid grid-cols-7 gap-1.5 md:gap-2 text-center">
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

            {/* Day Grid */}
            <div className="overflow-hidden">
              <div
                key={`sheet-grid-${viewYear}-${viewMonth}`}
                className={`grid grid-cols-7 gap-1.5 md:gap-2 ${
                  monthDirection === 'next'
                    ? 'ops-animate-cal-next'
                    : monthDirection === 'prev'
                      ? 'ops-animate-cal-prev'
                      : 'ops-animate-fade-in'
                }`}
              >
              {calendarCells.map((cell) => {
                if (cell.kind === 'empty') {
                  return <div key={cell.key} aria-hidden="true" />;
                }

                const { dayNum, evalData } = cell;
                const { isoDate, status } = evalData;
                const isSelectedStart = isoDate === selectedDate;
                const isInSelectedSpan =
                  !isSelectedStart && stayCoveredSet.has(isoDate);
                const isToday = isoDate === todayIso;
                const isPast = isoDate < todayIso;
                const isInspected = inspectedDay?.isoDate === isoDate;
                const isBooked = status === 'booked';
                const isBookedPending = status === 'booked_pending';
                const isBlocked = status === 'blocked';
                const isUnavailable = isBooked || isBookedPending || isBlocked;
                const isTight = status === 'available_tight';

                let bgColor: string | undefined = 'var(--color-sage)';
                let textColor = 'var(--color-forest-ink)';
                let borderColor = 'var(--color-moss)';
                let borderWidth = '1px';
                let borderStyle: 'solid' | 'dashed' = 'solid';

                if (isSelectedStart && !isUnavailable) {
                  bgColor = 'var(--color-forest-ink)';
                  textColor = 'var(--color-bone)';
                  borderColor = 'var(--color-forest-ink)';
                } else if (isBooked) {
                  bgColor = 'var(--color-deep-rust)';
                  textColor = 'var(--color-bone)';
                  borderColor = isInspected
                    ? 'var(--color-charcoal)'
                    : 'var(--color-deep-rust)';
                  if (isInspected) borderWidth = '2px';
                } else if (isBookedPending) {
                  bgColor = 'var(--color-terracotta)';
                  textColor = 'var(--color-deep-rust)';
                  borderColor = 'var(--color-deep-rust)';
                  borderStyle = 'dashed';
                  borderWidth = isInspected ? '2px' : '1.5px';
                } else if (isBlocked) {
                  bgColor = undefined; // styled via .ops-cal-blocked
                  textColor = 'var(--color-charcoal)';
                  borderColor = isInspected
                    ? 'var(--color-charcoal)'
                    : 'var(--color-graphite)';
                  borderWidth = isInspected ? '2px' : '1px';
                } else if (isInSelectedSpan) {
                  bgColor = 'var(--color-sage)';
                  textColor = 'var(--color-forest-ink)';
                  borderColor = 'var(--color-forest-ink)';
                  borderWidth = '2px';
                }

                return (
                  <button
                    key={isoDate}
                    type="button"
                    onClick={() => {
                      if (isUnavailable) {
                        setInspectedDay(evalData);
                      } else {
                        onSelectDate(isoDate);
                      }
                    }}
                    aria-label={`${formatShortDate(isoDate)}, ${
                      isBooked
                        ? 'Booked, tap for details'
                        : isBookedPending
                          ? 'Pending booking (no advance), tap for details'
                          : isBlocked
                            ? 'Blocked, tap for details'
                            : isTight
                              ? 'Available with tight turnover under 2 hours'
                              : 'Available'
                    }`}
                    aria-pressed={isSelectedStart}
                    className={`relative flex min-h-[44px] flex-col items-center justify-center rounded-[12px] ops-tabular text-[14px] font-semibold cursor-pointer transition-opacity ${
                      isBlocked ? 'ops-cal-blocked' : ''
                    } ${
                      isPast && !isSelectedStart && !isInspected
                        ? 'opacity-70'
                        : ''
                    }`}
                    style={{
                      ...(bgColor ? { backgroundColor: bgColor } : {}),
                      color: textColor,
                      borderStyle,
                      borderWidth,
                      borderColor,
                    }}
                  >
                    <span>{dayNum}</span>

                    {/* Blocked corner icon */}
                    {isBlocked && (
                      <Ban
                        size={10}
                        strokeWidth={2.4}
                        className="absolute right-1 top-1"
                        style={{ color: 'var(--color-graphite)' }}
                        aria-hidden="true"
                      />
                    )}

                    {/* Tight-turnover indicator dot (< 2 hr gap) */}
                    {isTight && !isUnavailable && (
                      <span
                        className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: isSelectedStart
                            ? 'var(--color-vivid-lime)'
                            : '#c97a2b',
                        }}
                        aria-hidden="true"
                      />
                    )}

                    {/* Today underline indicator */}
                    {isToday && (
                      <span
                        className="mt-0.5 h-[2px] w-3.5 rounded-full"
                        style={{
                          backgroundColor: isSelectedStart
                            ? 'var(--color-vivid-lime)'
                            : isBooked
                              ? 'var(--color-bone)'
                              : isBookedPending
                                ? 'var(--color-deep-rust)'
                                : isBlocked
                                  ? 'var(--color-charcoal)'
                                  : 'var(--color-forest-ink)',
                        }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
              </div>
            </div>

            {/* Booked / Blocked Date Details Panel */}
            {inspectedDay &&
              (inspectedDay.conflicts.length > 0 ||
                inspectedDay.blockConflicts.length > 0) && (
                <div
                  role="status"
                  className="rounded-[16px] border p-3 space-y-2"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor:
                      inspectedDay.status === 'blocked'
                        ? 'var(--color-charcoal)'
                        : 'var(--color-deep-rust)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className="text-[12px] font-semibold"
                      style={{
                        color:
                          inspectedDay.status === 'blocked'
                            ? 'var(--color-charcoal)'
                            : 'var(--color-deep-rust)',
                      }}
                    >
                      {inspectedDay.isMultiDaySpilloverConflict
                        ? `${durationSummary} starting ${formatShortDate(inspectedDay.isoDate)} overlaps an unavailable date:`
                        : inspectedDay.status === 'blocked'
                          ? `${formatShortDate(inspectedDay.isoDate)} is blocked for this property:`
                          : `${formatShortDate(inspectedDay.isoDate)} is unavailable — overlaps:`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setInspectedDay(null)}
                      aria-label="Dismiss date details"
                      className="shrink-0 rounded-full border-0 bg-transparent p-0.5 cursor-pointer"
                      style={{
                        color:
                          inspectedDay.status === 'blocked'
                            ? 'var(--color-charcoal)'
                            : 'var(--color-deep-rust)',
                      }}
                    >
                      <X size={14} strokeWidth={2.2} />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {inspectedDay.blockConflicts.map((blk) => (
                      <div
                        key={blk.id}
                        className="rounded-[12px] border px-3 py-2 space-y-1"
                        style={{
                          backgroundColor: 'var(--color-white)',
                          borderColor: 'var(--color-moss)',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              backgroundColor: 'var(--color-charcoal)',
                              color: 'var(--color-bone)',
                            }}
                          >
                            <Ban size={11} strokeWidth={2.2} aria-hidden="true" />
                            Blocked
                          </span>
                          {blk.created_by_name && (
                            <span
                              className="text-[11px] font-medium"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              by {blk.created_by_name}
                            </span>
                          )}
                        </div>

                        {blk.reason && (
                          <p
                            className="text-[13px] font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {blk.reason}
                          </p>
                        )}

                        <p
                          className="ops-tabular text-[12px] font-medium"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          {blk.is_full_day
                            ? blk.start_date === blk.end_date
                              ? `${formatShortDate(blk.start_date)} · Full Stay-Day`
                              : `${formatShortDate(blk.start_date)} → ${formatShortDate(blk.end_date)} · Full Stay-Days`
                            : `${formatShortDate(blk.start_date)}, ${formatTime12h(blk.start_time)} → ${formatShortDate(blk.end_date)}, ${formatTime12h(blk.end_time)}`}
                        </p>
                      </div>
                    ))}

                    {inspectedDay.conflicts.map((slot) => (
                      <div
                        key={slot.id}
                        className="rounded-[12px] border px-3 py-2 space-y-1"
                        style={{
                          backgroundColor: 'var(--color-white)',
                          borderColor: 'var(--color-moss)',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="ops-tabular rounded-full px-2 py-0.5 text-[11px] font-semibold"
                              style={{
                                backgroundColor: 'var(--color-bone)',
                                color: 'var(--color-charcoal)',
                                border: '1px solid var(--color-moss)',
                              }}
                            >
                              #{slot.booking_code}
                            </span>
                            <span
                              className="truncate text-[13px] font-semibold"
                              style={{ color: 'var(--color-charcoal)' }}
                            >
                              {slot.guest_name}
                            </span>
                          </div>

                          <span
                            className={
                              slot.status === 'pending'
                                ? 'ops-pill ops-pill--pending text-[11px] py-0.5 px-2'
                                : 'ops-pill ops-pill--sage text-[11px] py-0.5 px-2'
                            }
                          >
                            {slot.status === 'pending' ? 'Pending' : 'Confirmed'}
                          </span>
                        </div>

                        <p
                          className="ops-tabular text-[12px] font-medium"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          {formatShortDate(slot.check_in_date)},{' '}
                          {formatTime12h(slot.check_in_time)} →{' '}
                          {formatShortDate(slot.check_out_date)},{' '}
                          {formatTime12h(slot.check_out_time)}
                          {slot.num_days === 0.5 ? ' · Half-Day' : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            <p
              className="text-center text-[11px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Tap a green date to select check-in, or tap a red/striped date to
              see booking or block details.
            </p>
          </div>
        )}
        </div>
      )}
    </BottomSheet>
  );
}
