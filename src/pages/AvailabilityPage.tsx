import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  evaluateCalendarDay,
  formatTime12h,
  getItemsTouchingDate,
  getPropertyDefaultTimes,
  type CalendarDayEvaluation,
} from '../lib/availability';
import {
  deletePropertyBlock,
  fetchBookingById,
  fetchProperties,
  fetchPropertyActiveBookings,
  fetchPropertyBlocks,
} from '../lib/bookings';
import { formatShortDate, getTodayIsoDate } from '../lib/format';
import { useToast } from '../lib/toast';
import type {
  BookingListItem,
  PropertyBlockRecord,
  PropertyBookingSlot,
  PropertyOption,
} from '../types/bookings';
import { BlockDatesDrawer } from '../components/BlockDatesDrawer';
import { BookingFormSheet } from '../components/BookingFormSheet';
import { PropertySelect } from '../components/PropertySelect';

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

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function formatBlockRangeLabel(block: PropertyBlockRecord): string {
  if (block.is_full_day) {
    return block.start_date === block.end_date
      ? `${formatShortDate(block.start_date)} · Full Stay-Day`
      : `${formatShortDate(block.start_date)} → ${formatShortDate(block.end_date)} · Full Stay-Days`;
  }
  return `${formatShortDate(block.start_date)}, ${formatTime12h(block.start_time)} → ${formatShortDate(block.end_date)}, ${formatTime12h(block.end_time)}`;
}

export function AvailabilityPage() {
  const { user } = useAuth();
  const toast = useToast();
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [loadingProps, setLoadingProps] = useState(true);
  const [propsError, setPropsError] = useState<string | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [propertySearch, setPropertySearch] = useState('');

  const [propertyBookings, setPropertyBookings] = useState<
    PropertyBookingSlot[]
  >([]);
  const [propertyBlocks, setPropertyBlocks] = useState<PropertyBlockRecord[]>(
    []
  );
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  const initialYm = useMemo(() => {
    const [y, m] = todayIso.split('-').map(Number);
    return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
  }, [todayIso]);

  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth, setViewMonth] = useState(initialYm.month);
  const [selectedDate, setSelectedDate] = useState(todayIso);

  // Drawers / sheets
  const [blockDrawerOpen, setBlockDrawerOpen] = useState(false);
  const [blockDrawerRangeMode, setBlockDrawerRangeMode] = useState(false);
  const [confirmingUnblockId, setConfirmingUnblockId] = useState<string | null>(
    null
  );
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  const [bookingSheetOpen, setBookingSheetOpen] = useState(false);
  const [editingBooking, setEditingBooking] =
    useState<BookingListItem | null>(null);
  const [loadingBookingId, setLoadingBookingId] = useState<string | null>(null);
  const [dateTapSeq, setDateTapSeq] = useState(0);
  const [monthDirection, setMonthDirection] = useState<'prev' | 'next' | 'none'>('none');
  const selectedDateCardRef = useRef<HTMLDivElement | null>(null);

  const activeProperties = useMemo(
    () => properties.filter((p) => p.is_active !== false),
    [properties]
  );

  const filteredSidebarProperties = useMemo(() => {
    const q = propertySearch.trim().toLowerCase();
    if (!q) return activeProperties;
    return activeProperties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.property_code ?? '').toLowerCase().includes(q)
    );
  }, [activeProperties, propertySearch]);

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) ?? null,
    [properties, selectedPropertyId]
  );

  const defaultTimes = useMemo(
    () => getPropertyDefaultTimes(selectedProperty, false),
    [selectedProperty]
  );

  const loadProperties = useCallback(async () => {
    setLoadingProps(true);
    setPropsError(null);
    try {
      const rows = await fetchProperties();
      setProperties(rows);
      const firstActive = rows.find((p) => p.is_active !== false) ?? rows[0];
      setSelectedPropertyId((prev) => prev || firstActive?.id || '');
    } catch (err) {
      setPropsError(
        err instanceof Error ? err.message : 'Unable to load properties.'
      );
    } finally {
      setLoadingProps(false);
    }
  }, []);

  useEffect(() => {
    void loadProperties();
  }, [loadProperties]);

  const loadPropertyCalendar = useCallback(async (propId: string) => {
    if (!propId) {
      setPropertyBookings([]);
      setPropertyBlocks([]);
      return;
    }
    setLoadingCalendar(true);
    setCalendarError(null);
    try {
      const [slots, blocks] = await Promise.all([
        fetchPropertyActiveBookings(propId),
        fetchPropertyBlocks(propId),
      ]);
      setPropertyBookings(slots);
      setPropertyBlocks(blocks);
    } catch (err) {
      setCalendarError(
        err instanceof Error
          ? err.message
          : 'Unable to load property availability.'
      );
    } finally {
      setLoadingCalendar(false);
    }
  }, []);

  useEffect(() => {
    if (selectedPropertyId) {
      void loadPropertyCalendar(selectedPropertyId);
    }
  }, [selectedPropertyId, loadPropertyCalendar]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0)
    ).getUTCDate();

    const cells: Array<
      | { kind: 'empty'; key: string }
      | {
          kind: 'day';
          dayNum: number;
          evalData: CalendarDayEvaluation;
          hasAnyBlockTouching: boolean;
        }
    > = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ kind: 'empty', key: `empty-${i}` });
    }

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
      const isoDate = toIsoDate(viewYear, viewMonth, dayNum);
      const evalData = evaluateCalendarDay({
        isoDate,
        checkInTime: defaultTimes.checkInTime,
        numDays: 1,
        checkOutTime: defaultTimes.checkOutTime,
        propertyBookings,
        propertyBlocks,
      });
      const hasAnyBlockTouching = propertyBlocks.some(
        (blk) => blk.start_date <= isoDate && isoDate <= blk.end_date
      );
      cells.push({ kind: 'day', dayNum, evalData, hasAnyBlockTouching });
    }

    return cells;
  }, [
    viewYear,
    viewMonth,
    defaultTimes.checkInTime,
    defaultTimes.checkOutTime,
    propertyBookings,
    propertyBlocks,
  ]);

  const selectedDateEval = useMemo(
    () =>
      evaluateCalendarDay({
        isoDate: selectedDate,
        checkInTime: defaultTimes.checkInTime,
        numDays: 1,
        checkOutTime: defaultTimes.checkOutTime,
        propertyBookings,
        propertyBlocks,
      }),
    [
      selectedDate,
      defaultTimes.checkInTime,
      defaultTimes.checkOutTime,
      propertyBookings,
      propertyBlocks,
    ]
  );

  const selectedDateItems = useMemo(
    () => getItemsTouchingDate(selectedDate, propertyBookings, propertyBlocks),
    [selectedDate, propertyBookings, propertyBlocks]
  );

  const upcomingBlocks = useMemo(
    () => propertyBlocks.filter((blk) => blk.end_date >= todayIso),
    [propertyBlocks, todayIso]
  );

  function handlePrevMonth() {
    setMonthDirection('prev');
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    setMonthDirection('next');
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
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
    setSelectedDate(todayIso);
  }

  function handleOpenNewBooking() {
    setEditingBooking(null);
    setBookingSheetOpen(true);
  }

  async function handleOpenExistingBooking(bookingId: string) {
    setLoadingBookingId(bookingId);
    try {
      const full = await fetchBookingById(bookingId);
      setEditingBooking(full);
      setBookingSheetOpen(true);
    } catch (err) {
      toast.warning(
        err instanceof Error ? err.message : 'Unable to open booking.'
      );
    } finally {
      setLoadingBookingId(null);
    }
  }

  async function handleUnblock(block: PropertyBlockRecord) {
    setUnblockingId(block.id);
    try {
      await deletePropertyBlock(block.id);
      setPropertyBlocks((prev) => prev.filter((b) => b.id !== block.id));
      setConfirmingUnblockId(null);
      toast.success('Dates unblocked');
    } catch (err) {
      toast.warning(
        err instanceof Error ? err.message : 'Failed to unblock dates.'
      );
    } finally {
      setUnblockingId(null);
    }
  }

  const canCreateBookingOnSelected =
    Boolean(selectedPropertyId) &&
    (selectedDateEval.status === 'available' ||
      selectedDateEval.status === 'available_tight');

  const selectedStatusBadge =
    selectedDateEval.status === 'booked'
      ? {
          label: 'Booked',
          className: 'ops-pill',
          style: {
            backgroundColor: 'var(--color-deep-rust)',
            color: 'var(--color-bone)',
          },
        }
      : selectedDateEval.status === 'booked_pending'
        ? { label: 'Pending', className: 'ops-pill ops-pill--pending' }
        : selectedDateEval.status === 'blocked'
          ? {
              label: 'Blocked',
              className: 'ops-pill',
              style: {
                backgroundColor: 'var(--color-charcoal)',
                color: 'var(--color-bone)',
              },
            }
          : { label: 'Available', className: 'ops-pill ops-pill--sage' };

  return (
    <section className="px-4 md:px-6 lg:px-8 pt-5 md:pt-6 pb-4 space-y-3.5 md:space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="ops-screen-title">Availability</h1>
          <p
            className="mt-0.5 text-[13px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Property calendar, bookings &amp; blocks
          </p>
        </div>

        {selectedProperty && (
          <button
            type="button"
            onClick={() => {
              setBlockDrawerRangeMode(true);
              setBlockDrawerOpen(true);
            }}
            className="ops-btn-secondary shrink-0 px-3.5 md:px-4 py-2 min-h-[42px] text-[13px]"
          >
            <CalendarRange size={16} strokeWidth={2} aria-hidden="true" />
            Block Range
          </button>
        )}
      </header>

      {/* Property Selector & Calendar Workspace */}
      {loadingProps ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4" role="status" aria-label="Loading properties">
          <div className="ops-card md:col-span-7 space-y-3" aria-hidden="true">
            <div className="flex items-center justify-between">
              <span className="ops-skeleton h-9 w-9 rounded-full" />
              <span className="ops-skeleton h-5 w-32" />
              <span className="ops-skeleton h-9 w-9 rounded-full" />
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: 28 }).map((_, i) => (
                <span
                  key={i}
                  className="ops-skeleton h-11 md:h-14 rounded-[12px]"
                />
              ))}
            </div>
          </div>
          <div className="ops-card md:col-span-5 space-y-3" aria-hidden="true">
            <span className="ops-skeleton block h-5 w-36" />
            <span className="ops-skeleton block h-11 w-full rounded-full" />
            <span className="ops-skeleton block h-24 w-full rounded-[14px]" />
          </div>
        </div>
      ) : propsError ? (
        <div className="ops-card space-y-3">
          <div
            role="alert"
            className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--color-terracotta)',
              color: 'var(--color-deep-rust)',
            }}
          >
            {propsError}
          </div>
          <button
            type="button"
            onClick={() => void loadProperties()}
            className="ops-btn-secondary w-full md:w-auto"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 lg:gap-5 items-start">
          {/* Desktop 3-Pane Left Column: Searchable Property List (≥1280px) */}
          <aside
            aria-label="Properties list"
            className="hidden xl:flex xl:col-span-3 xl:sticky xl:top-5 flex-col ops-card p-3.5 space-y-3 max-h-[calc(100dvh-140px)]"
            style={{ backgroundColor: 'var(--color-bone)' }}
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span
                className="text-[12px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--color-graphite)' }}
              >
                Properties
              </span>
              <span
                className="ops-tabular rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--color-white)',
                  border: '1px solid var(--color-moss)',
                  color: 'var(--color-charcoal)',
                }}
              >
                {activeProperties.length}
              </span>
            </div>

            <div className="relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--color-graphite)' }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={propertySearch}
                onChange={(e) => setPropertySearch(e.target.value)}
                placeholder="Filter properties..."
                aria-label="Filter properties"
                className="ops-input min-h-[40px] py-2 pl-9 pr-8 text-[13px]"
                style={{ borderRadius: 'var(--radius-search)' }}
              />
              {propertySearch && (
                <button
                  type="button"
                  onClick={() => setPropertySearch('')}
                  aria-label="Clear property filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full border-0 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    color: 'var(--color-graphite)',
                  }}
                >
                  <X size={13} strokeWidth={2} />
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1.5 pr-0.5">
              {filteredSidebarProperties.length === 0 ? (
                <p
                  className="py-6 text-center text-[12px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  No matching properties.
                </p>
              ) : (
                filteredSidebarProperties.map((prop) => {
                  const isSelected = prop.id === selectedPropertyId;
                  return (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => {
                        setSelectedPropertyId(prop.id);
                        setConfirmingUnblockId(null);
                      }}
                      aria-pressed={isSelected}
                      className="ops-pressable flex w-full items-center justify-between gap-2 rounded-[14px] border px-3 py-2.5 text-left cursor-pointer transition-colors duration-150"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-white)',
                        borderColor: isSelected
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-moss)',
                        color: isSelected
                          ? 'var(--color-bone)'
                          : 'var(--color-charcoal)',
                      }}
                    >
                      <span className="truncate text-[13px] font-semibold">
                        {prop.name}
                      </span>
                      {prop.property_code && (
                        <span
                          className="ops-tabular shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            backgroundColor: isSelected
                              ? 'rgba(232, 254, 133, 0.16)'
                              : 'var(--color-bone)',
                            color: isSelected
                              ? 'var(--color-vivid-lime)'
                              : 'var(--color-graphite)',
                          }}
                        >
                          {prop.property_code}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Center Column: Property Selector (<xl) + Monthly Calendar */}
          <div className="md:col-span-7 xl:col-span-5 space-y-3.5">
          <div className="ops-card space-y-2 xl:hidden">
            <label
              htmlFor="availability-property"
              className="block text-[12px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Property
            </label>
            <PropertySelect
              id="availability-property"
              value={selectedPropertyId}
              properties={activeProperties}
              onChange={(nextId) => {
                setSelectedPropertyId(nextId);
                setConfirmingUnblockId(null);
              }}
              placeholder="Select property..."
            />
          </div>

          {/* Monthly Calendar Card */}
          <div className="ops-card space-y-3">
            {selectedProperty && (
              <div className="hidden xl:flex items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--color-moss)' }}>
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                    {selectedProperty.name}
                  </div>
                </div>
                {selectedProperty.property_code && (
                  <span
                    className="ops-pill ops-tabular shrink-0"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      color: 'var(--color-charcoal)',
                      border: '1px solid var(--color-moss)',
                    }}
                  >
                    {selectedProperty.property_code}
                  </span>
                )}
              </div>
            )}
            {/* Month Navigation */}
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
                  key={`title-${viewYear}-${viewMonth}`}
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
                  style={{ borderColor: 'var(--color-graphite)' }}
                  aria-hidden="true"
                />
                Blocked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: '#c97a2b' }}
                  aria-hidden="true"
                />
                &lt; 2 hr gap
              </span>
            </div>

            {loadingCalendar ? (
              <div
                className="grid grid-cols-7 gap-1.5 py-2"
                role="status"
                aria-label="Loading calendar"
              >
                {Array.from({ length: 28 }).map((_, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    className="ops-skeleton h-11 rounded-[12px]"
                  />
                ))}
              </div>
            ) : calendarError ? (
              <div className="space-y-3">
                <div
                  role="alert"
                  className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  {calendarError}
                </div>
                <button
                  type="button"
                  onClick={() => void loadPropertyCalendar(selectedPropertyId)}
                  className="ops-btn-secondary w-full"
                >
                  <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
                  Retry
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-7 gap-1.5 md:gap-2.5 text-center">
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

                <div className="overflow-hidden">
                  <div
                    key={`${viewYear}-${viewMonth}`}
                    className={`grid grid-cols-7 gap-1.5 md:gap-2.5 ${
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

                    const { dayNum, evalData, hasAnyBlockTouching } = cell;
                    const { isoDate, status } = evalData;
                    const isFocused = isoDate === selectedDate;
                    const isToday = isoDate === todayIso;
                    const isPast = isoDate < todayIso;
                    const isBooked = status === 'booked';
                    const isBookedPending = status === 'booked_pending';
                    const isBlocked = status === 'blocked';
                    const isTight = status === 'available_tight';

                    let bgColor: string | undefined = 'var(--color-sage)';
                    let textColor = 'var(--color-forest-ink)';
                    let borderColor = 'var(--color-moss)';
                    let borderWidth = '1px';
                    let borderStyle: 'solid' | 'dashed' = 'solid';

                    if (isBooked) {
                      bgColor = 'var(--color-deep-rust)';
                      textColor = 'var(--color-bone)';
                      borderColor = isFocused
                        ? 'var(--color-charcoal)'
                        : 'var(--color-deep-rust)';
                      borderWidth = isFocused ? '2px' : '1px';
                    } else if (isBookedPending) {
                      bgColor = 'var(--color-terracotta)';
                      textColor = 'var(--color-deep-rust)';
                      borderColor = 'var(--color-deep-rust)';
                      borderStyle = 'dashed';
                      borderWidth = isFocused ? '2px' : '1.5px';
                    } else if (isBlocked) {
                      bgColor = undefined; // styled by .ops-cal-blocked
                      textColor = 'var(--color-charcoal)';
                      borderColor = isFocused
                        ? 'var(--color-charcoal)'
                        : 'var(--color-graphite)';
                      borderWidth = isFocused ? '2px' : '1px';
                    } else if (isFocused) {
                      bgColor = 'var(--color-forest-ink)';
                      textColor = 'var(--color-bone)';
                      borderColor = 'var(--color-forest-ink)';
                      borderWidth = '2px';
                    }

                    return (
                      <button
                        key={isoDate}
                        type="button"
                        onClick={() => {
                          setSelectedDate(isoDate);
                          setConfirmingUnblockId(null);
                          setDateTapSeq((n) => n + 1);
                          window.requestAnimationFrame(() => {
                            selectedDateCardRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'nearest',
                            });
                          });
                        }}
                        aria-label={`${formatShortDate(isoDate)}, ${
                          isBooked
                            ? 'Booked'
                            : isBookedPending
                              ? 'Pending (no advance)'
                              : isBlocked
                                ? 'Blocked'
                                : 'Available'
                        }`}
                        aria-pressed={isFocused}
                        className={`ops-pressable relative flex min-h-[44px] md:min-h-[54px] xl:min-h-[60px] flex-col items-center justify-center rounded-[12px] ops-tabular text-[14px] md:text-[15px] font-semibold cursor-pointer ${
                          isBlocked ? 'ops-cal-blocked' : ''
                        } ${isPast && !isFocused ? 'opacity-70' : ''}`}
                        style={{
                          ...(bgColor ? { backgroundColor: bgColor } : {}),
                          color: textColor,
                          borderStyle,
                          borderWidth,
                          borderColor,
                        }}
                      >
                        <span>{dayNum}</span>

                        {(isBlocked || hasAnyBlockTouching) && (
                          <Ban
                            size={10}
                            strokeWidth={2.4}
                            className="absolute right-1 top-1"
                            style={{
                              color:
                                isBooked
                                  ? 'var(--color-bone)'
                                  : isFocused && !isBlocked && !isBookedPending
                                    ? 'var(--color-vivid-lime)'
                                    : 'var(--color-graphite)',
                            }}
                            aria-hidden="true"
                          />
                        )}

                        {isTight &&
                          !isBooked &&
                          !isBookedPending &&
                          !isBlocked &&
                          !hasAnyBlockTouching && (
                            <span
                              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                              style={{
                                backgroundColor: isFocused
                                  ? 'var(--color-vivid-lime)'
                                  : '#c97a2b',
                              }}
                              aria-hidden="true"
                            />
                          )}

                        {isToday && (
                          <span
                            className="mt-0.5 h-[2px] w-3.5 rounded-full"
                            style={{
                              backgroundColor:
                                isFocused &&
                                !isBooked &&
                                !isBookedPending &&
                                !isBlocked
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
              </>
            )}
          </div>
          </div>

          {/* Right Column: Sticky Selected Date Inspector + Upcoming Blocks */}
          <div className="md:col-span-5 xl:col-span-4 md:sticky md:top-5 space-y-3.5">
          {/* Selected Date Action & Detail Card */}
          {selectedProperty && (
            <div
              ref={selectedDateCardRef}
              key={dateTapSeq > 0 ? `${selectedDate}-${dateTapSeq}` : 'initial-date-card'}
              className={`ops-card space-y-3.5 ${
                dateTapSeq > 0 ? 'ops-animate-highlight' : ''
              }`}
              style={{
                scrollMarginBottom:
                  'calc(var(--bottom-nav-height) + var(--safe-bottom) + 16px)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span
                    className="block text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Selected Date
                  </span>
                  <h2
                    className="ops-tabular text-[17px] font-semibold"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    {formatShortDate(selectedDate)}{' '}
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      ({selectedDate})
                    </span>
                  </h2>
                </div>

                <span
                  className={selectedStatusBadge.className}
                  style={selectedStatusBadge.style}
                >
                  {selectedStatusBadge.label}
                </span>
              </div>

              {/* Action Buttons: New Booking + Block Date */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!canCreateBookingOnSelected}
                  onClick={handleOpenNewBooking}
                  className="ops-btn-primary px-3 min-h-[44px] text-[13px]"
                >
                  <Plus
                    size={16}
                    strokeWidth={2.2}
                    style={{ color: 'var(--color-vivid-lime)' }}
                    aria-hidden="true"
                  />
                  New Booking
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBlockDrawerRangeMode(false);
                    setBlockDrawerOpen(true);
                  }}
                  className="ops-btn-secondary px-3 min-h-[44px] text-[13px]"
                >
                  <Ban size={15} strokeWidth={2} aria-hidden="true" />
                  Block Date
                </button>
              </div>

              {/* Blocks touching selected date */}
              {selectedDateItems.blocks.length > 0 && (
                <div className="space-y-2">
                  <span
                    className="block text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Blocked Schedule
                  </span>
                  {selectedDateItems.blocks.map((blk) => {
                    const isConfirming = confirmingUnblockId === blk.id;
                    const isDeleting = unblockingId === blk.id;
                    return (
                      <div
                        key={blk.id}
                        className="rounded-[14px] border p-3 space-y-2"
                        style={{
                          backgroundColor: 'var(--color-bone)',
                          borderColor: 'var(--color-moss)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                                style={{
                                  backgroundColor: 'var(--color-charcoal)',
                                  color: 'var(--color-bone)',
                                }}
                              >
                                <Ban size={10} strokeWidth={2.2} aria-hidden="true" />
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
                                className="text-[14px] font-semibold"
                                style={{ color: 'var(--color-charcoal)' }}
                              >
                                {blk.reason}
                              </p>
                            )}
                            <p
                              className="ops-tabular text-[12px] font-medium"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              {formatBlockRangeLabel(blk)}
                            </p>
                          </div>

                          {isConfirming ? (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => void handleUnblock(blk)}
                                className="rounded-full border-0 px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--color-deep-rust)',
                                  color: 'var(--color-white)',
                                }}
                              >
                                {isDeleting ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmingUnblockId(null)}
                                className="rounded-full border px-2.5 py-1.5 text-[12px] font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--color-white)',
                                  borderColor: 'var(--color-moss)',
                                  color: 'var(--color-charcoal)',
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmingUnblockId(blk.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
                              style={{
                                backgroundColor: 'var(--color-white)',
                                borderColor: 'var(--color-moss)',
                                color: 'var(--color-deep-rust)',
                              }}
                            >
                              <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                              Unblock
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Bookings touching selected date */}
              {selectedDateItems.bookings.length > 0 && (
                <div className="space-y-2">
                  <span
                    className="block text-[11px] font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Bookings on {formatShortDate(selectedDate)}
                  </span>
                  {selectedDateItems.bookings.map((slot) => {
                    const isCheckoutDayOnly =
                      slot.check_out_date === selectedDate &&
                      slot.check_in_date < selectedDate;
                    const openingThis = loadingBookingId === slot.id;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={Boolean(loadingBookingId)}
                        onClick={() => void handleOpenExistingBooking(slot.id)}
                        className="w-full rounded-[14px] border p-3 text-left space-y-1.5 cursor-pointer"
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
                              className="truncate text-[14px] font-semibold"
                              style={{ color: 'var(--color-charcoal)' }}
                            >
                              {openingThis ? 'Opening...' : slot.guest_name}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {isCheckoutDayOnly && (
                              <span className="ops-pill ops-pill--sky text-[11px] py-0.5 px-2">
                                Checks out {formatTime12h(slot.check_out_time)}
                              </span>
                            )}
                            <span
                              className={
                                slot.status === 'pending'
                                  ? 'ops-pill ops-pill--pending text-[11px] py-0.5 px-2'
                                  : 'ops-pill ops-pill--sage text-[11px] py-0.5 px-2'
                              }
                            >
                              {slot.status === 'pending'
                                ? 'Pending'
                                : 'Confirmed'}
                            </span>
                          </div>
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
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedDateItems.bookings.length === 0 &&
                selectedDateItems.blocks.length === 0 && (
                  <p
                    className="rounded-[12px] px-3 py-2.5 text-[13px] font-medium"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      color: 'var(--color-graphite)',
                    }}
                  >
                    Property is free on {formatShortDate(selectedDate)}. Tap{' '}
                    <strong>New Booking</strong> to reserve or{' '}
                    <strong>Block Date</strong> to mark unavailable.
                  </p>
                )}
            </div>
          )}

          {/* Upcoming Blocked Dates List for Selected Property */}
          {selectedProperty && upcomingBlocks.length > 0 && (
            <div className="ops-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2
                  className="text-[13px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Upcoming Blocked Dates
                </h2>
                <span
                  className="ops-tabular rounded-full px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    color: 'var(--color-charcoal)',
                    border: '1px solid var(--color-moss)',
                  }}
                >
                  {upcomingBlocks.length}
                </span>
              </div>

              <div className="space-y-2">
                {upcomingBlocks.map((blk) => {
                  const isConfirming = confirmingUnblockId === blk.id;
                  const isDeleting = unblockingId === blk.id;
                  return (
                    <div
                      key={blk.id}
                      className="flex items-start justify-between gap-2.5 rounded-[14px] border p-3"
                      style={{
                        backgroundColor: 'var(--color-bone)',
                        borderColor: 'var(--color-moss)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const [y, m] = blk.start_date.split('-').map(Number);
                          if (y && m) {
                            setViewYear(y);
                            setViewMonth(m - 1);
                          }
                          setSelectedDate(blk.start_date);
                        }}
                        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left space-y-0.5 cursor-pointer"
                      >
                        <p
                          className="ops-tabular text-[13px] font-semibold"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {formatBlockRangeLabel(blk)}
                        </p>
                        {blk.reason && (
                          <p
                            className="text-[12px] font-medium"
                            style={{ color: 'var(--color-graphite)' }}
                          >
                            {blk.reason}
                          </p>
                        )}
                      </button>

                      {isConfirming ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleUnblock(blk)}
                            className="rounded-full border-0 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                            style={{
                              backgroundColor: 'var(--color-deep-rust)',
                              color: 'var(--color-white)',
                            }}
                          >
                            {isDeleting ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingUnblockId(null)}
                            className="rounded-full border px-2 py-1 text-[11px] font-semibold cursor-pointer"
                            style={{
                              backgroundColor: 'var(--color-white)',
                              borderColor: 'var(--color-moss)',
                              color: 'var(--color-charcoal)',
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingUnblockId(blk.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--color-white)',
                            borderColor: 'var(--color-moss)',
                            color: 'var(--color-deep-rust)',
                          }}
                        >
                          <Trash2 size={12} strokeWidth={2} aria-hidden="true" />
                          Unblock
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          </div>
        </div>
      )}

      {/* Block Dates Drawer */}
      {blockDrawerOpen && selectedProperty && user && (
        <BlockDatesDrawer
          propertyId={selectedProperty.id}
          propertyName={selectedProperty.name}
          propertyCode={selectedProperty.property_code}
          initialDate={selectedDate}
          initialRangeMode={blockDrawerRangeMode}
          currentUserId={user.id}
          propertyBookings={propertyBookings}
          propertyBlocks={propertyBlocks}
          onBlocked={(created) => {
            setPropertyBlocks((prev) =>
              [...prev, created].sort((a, b) =>
                a.start_date.localeCompare(b.start_date)
              )
            );
            setBlockDrawerOpen(false);
            toast.success(
              created.start_date === created.end_date
                ? `Blocked ${formatShortDate(created.start_date)}`
                : `Blocked ${formatShortDate(created.start_date)} → ${formatShortDate(created.end_date)}`
            );
          }}
          onClose={() => setBlockDrawerOpen(false)}
        />
      )}

      {/* Pre-filled New / Edit Booking Sheet */}
      {bookingSheetOpen && user && (
        <BookingFormSheet
          initialBooking={editingBooking}
          initialPropertyId={editingBooking ? undefined : selectedPropertyId}
          initialCheckInDate={editingBooking ? undefined : selectedDate}
          properties={properties}
          currentUserId={user.id}
          onClose={() => setBookingSheetOpen(false)}
          onBookingSaved={(saved) => {
            setEditingBooking(saved);
            if (selectedPropertyId) {
              void loadPropertyCalendar(selectedPropertyId);
            }
          }}
          onBookingDeleted={() => {
            setEditingBooking(null);
            setBookingSheetOpen(false);
            if (selectedPropertyId) {
              void loadPropertyCalendar(selectedPropertyId);
            }
          }}
        />
      )}
    </section>
  );
}
