import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  CheckSquare,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useIsDesktop, useIsTabletOrUp } from '../lib/mediaQuery';
import { computeBookingListTurnovers } from '../lib/availability';
import { fetchBookings, fetchProperties } from '../lib/bookings';
import {
  DEFAULT_BOOKING_FILTERS,
  applyQuickFilter,
  buildActiveFilterChips,
  countActiveSheetFilters,
  deriveBookingYears,
  deriveQuickFilter,
  filterAndSortBookings,
  hasActiveBookingFilter,
} from '../lib/bookingFilters';
import { fetchDayTypes, fetchSpecialDays } from '../lib/dayTypes';
import { formatAed } from '../lib/format';
import type {
  BookingFilter,
  BookingFiltersState,
  BookingListItem,
  DayTypeRecord,
  DayTypesMutationEvent,
  DeleteBookingResult,
  PropertyOption,
  SpecialDayRecord,
} from '../types/bookings';
import type { UserRole } from '../types/auth';
import { BookingCard } from '../components/BookingCard';
import { BookingsTable } from '../components/BookingsTable';
import { BookingFilterSheet } from '../components/BookingFilterSheet';
import { BookingFormSheet } from '../components/BookingFormSheet';
import { BookingsSortSheet } from '../components/BookingsSortSheet';
import { BulkEditBookingsSheet } from '../components/BulkEditBookingsSheet';

interface BookingsPageProps {
  role: UserRole;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  openBookingId?: string | null;
  onOpenBookingHandled?: () => void;
}

const FILTER_OPTIONS: Array<{ id: BookingFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'pending_balance', label: 'Final Amount Pending' },
  { id: 'fully_paid', label: 'Fully Paid' },
  { id: 'cancelled', label: 'Cancelled' },
];

export function BookingsPage({
  role,
  unreadCount = 0,
  onOpenNotifications,
  openBookingId = null,
  onOpenBookingHandled,
}: BookingsPageProps) {
  const { user } = useAuth();
  const [bookings, setBookings] = useState<BookingListItem[]>([]);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [dayTypes, setDayTypes] = useState<DayTypeRecord[]>([]);
  const [specialDays, setSpecialDays] = useState<SpecialDayRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<BookingFiltersState>(
    DEFAULT_BOOKING_FILTERS
  );
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedBookingIds, setSelectedBookingIds] = useState<string[]>([]);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingBooking, setEditingBooking] =
    useState<BookingListItem | null>(null);
  const isDesktop = useIsDesktop();
  const isTabletOrUp = useIsTabletOrUp();
  const [desktopViewMode, setDesktopViewMode] = useState<'table' | 'cards'>(
    'table'
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bookingRows, propertyRows, dayTypeRows, specialDayRows] =
        await Promise.all([
          fetchBookings(),
          fetchProperties(),
          fetchDayTypes(),
          fetchSpecialDays(),
        ]);
      setBookings(bookingRows);
      setProperties(propertyRows);
      setDayTypes(dayTypeRows);
      setSpecialDays(specialDayRows);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load bookings.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-open a booking when staff taps a notification
  useEffect(() => {
    if (!openBookingId || loading) return;
    const match = bookings.find((b) => b.id === openBookingId);
    if (match) {
      setEditingBooking(match);
      setSheetOpen(true);
      onOpenBookingHandled?.();
    } else {
      // Refresh once in case the booking was just created on another device
      let cancelled = false;
      void (async () => {
        try {
          const rows = await fetchBookings();
          if (cancelled) return;
          setBookings(rows);
          const refreshed = rows.find((b) => b.id === openBookingId);
          if (refreshed) {
            setEditingBooking(refreshed);
            setSheetOpen(true);
          }
        } finally {
          if (!cancelled) onOpenBookingHandled?.();
        }
      })();
      return () => {
        cancelled = true;
      };
    }
  }, [openBookingId, loading, bookings, onOpenBookingHandled]);

  const reloadAfterSpecialDaysOrBulk = useCallback(async () => {
    const [bookingRows, dayTypeRows, specialDayRows] = await Promise.all([
      fetchBookings(),
      fetchDayTypes(),
      fetchSpecialDays(),
    ]);
    setBookings(bookingRows);
    setDayTypes(dayTypeRows);
    setSpecialDays(specialDayRows);
    setEditingBooking((prev) =>
      prev ? (bookingRows.find((b) => b.id === prev.id) ?? prev) : null
    );
  }, []);

  const handleDayTypesChanged = useCallback(
    async (event: DayTypesMutationEvent) => {
      await reloadAfterSpecialDaysOrBulk();
      if (event.type === 'deleted') {
        setFilters((prev) =>
          prev.dayTypeIds.includes(event.dayTypeId)
            ? {
                ...prev,
                dayTypeIds: prev.dayTypeIds.filter(
                  (id) => id !== event.dayTypeId
                ),
              }
            : prev
        );
      }
    },
    [reloadAfterSpecialDaysOrBulk]
  );

  const availableYears = useMemo(
    () => deriveBookingYears(bookings),
    [bookings]
  );

  const yearCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const item of bookings) {
      const y = Number(item.check_in_date.slice(0, 4));
      if (Number.isInteger(y) && y > 0) {
        counts.set(y, (counts.get(y) ?? 0) + 1);
      }
    }
    return counts;
  }, [bookings]);

  const filteredBookings = useMemo(
    () => filterAndSortBookings(bookings, searchQuery, filters),
    [bookings, searchQuery, filters]
  );

  const selectedIdSet = useMemo(
    () => new Set(selectedBookingIds),
    [selectedBookingIds]
  );

  const selectedBookings = useMemo(
    () => bookings.filter((b) => selectedIdSet.has(b.id)),
    [bookings, selectedIdSet]
  );

  const hasBookingsInOtherYears = useMemo(() => {
    if (filters.selectedYear === 'all') return false;
    return bookings.some(
      (b) => Number(b.check_in_date.slice(0, 4)) !== filters.selectedYear
    );
  }, [bookings, filters.selectedYear]);

  const tightTurnoversByBookingId = useMemo(
    () => computeBookingListTurnovers(bookings),
    [bookings]
  );

  const knownPropertyCodes = useMemo(
    () =>
      properties
        .map((p) => p.property_code?.trim().toUpperCase() ?? '')
        .filter(Boolean),
    [properties]
  );

  const activeQuickFilter = useMemo(
    () => deriveQuickFilter(filters),
    [filters]
  );

  const activeFilterCount = useMemo(
    () => countActiveSheetFilters(filters),
    [filters]
  );

  const activeChips = useMemo(
    () => buildActiveFilterChips(filters, properties, dayTypes),
    [filters, properties, dayTypes]
  );

  const hasAnyFilterOrSearch =
    activeFilterCount > 0 || searchQuery.trim().length > 0;

  const showSummaryTotal = useMemo(
    () => hasActiveBookingFilter(filters, searchQuery),
    [filters, searchQuery]
  );

  const summaryTotalAmount = useMemo(() => {
    if (!showSummaryTotal) return 0;
    const nonCancelled = filteredBookings.filter(
      (b) => b.status !== 'cancelled'
    );
    if (nonCancelled.length > 0) {
      return nonCancelled.reduce((sum, b) => sum + b.customer_amount, 0);
    }
    return filteredBookings.reduce((sum, b) => sum + b.total_paid, 0);
  }, [filteredBookings, showSummaryTotal]);

  const desktopKpis = useMemo(() => {
    let pendingBalanceCount = 0;
    let pendingBalanceSum = 0;
    let fullyPaidCount = 0;
    let totalActiveValue = 0;

    for (const b of filteredBookings) {
      if (b.status === 'cancelled') continue;
      totalActiveValue += b.customer_amount;
      if (b.status === 'pending' || b.pending_balance > 0) {
        pendingBalanceCount += 1;
        pendingBalanceSum += Math.max(0, b.pending_balance);
      } else {
        fullyPaidCount += 1;
      }
    }

    return {
      totalCount: filteredBookings.length,
      pendingBalanceCount,
      pendingBalanceSum,
      fullyPaidCount,
      totalActiveValue,
    };
  }, [filteredBookings]);

  function handleOpenNew() {
    setEditingBooking(null);
    setSheetOpen(true);
  }

  function handleSelectBooking(item: BookingListItem) {
    setEditingBooking(item);
    setSheetOpen(true);
  }

  function handleBookingSaved(saved: BookingListItem) {
    setBookings((prev) => {
      const exists = prev.some((b) => b.id === saved.id);
      if (exists) {
        return prev.map((b) => (b.id === saved.id ? saved : b));
      }
      return [saved, ...prev];
    });
    setEditingBooking(saved);

    const savedYear = Number(saved.check_in_date.slice(0, 4));
    if (
      Number.isInteger(savedYear) &&
      filters.selectedYear !== 'all' &&
      filters.selectedYear !== savedYear
    ) {
      setFilters((prev) => ({ ...prev, selectedYear: savedYear }));
    }
  }

  function handleBookingDeleted(result: DeleteBookingResult) {
    setBookings((prev) => prev.filter((b) => b.id !== result.deleted_id));
    setSelectedBookingIds((prev) =>
      prev.filter((id) => id !== result.deleted_id)
    );
    setEditingBooking(null);
    setSheetOpen(false);
  }

  function handleClearAllFilters() {
    setFilters((prev) => ({
      ...DEFAULT_BOOKING_FILTERS,
      selectedYear: prev.selectedYear,
    }));
    setSearchQuery('');
  }

  function handleToggleSelectionMode() {
    setSelectionMode((prev) => !prev);
    setSelectedBookingIds([]);
  }

  function handleToggleSelect(bookingId: string) {
    setSelectedBookingIds((prev) =>
      prev.includes(bookingId)
        ? prev.filter((id) => id !== bookingId)
        : [...prev, bookingId]
    );
  }

  function handleSelectAllFiltered() {
    setSelectedBookingIds(filteredBookings.map((b) => b.id));
  }

  function handleClearSelection() {
    setSelectedBookingIds([]);
  }

  function handleCancelSelectionMode() {
    setSelectionMode(false);
    setSelectedBookingIds([]);
  }

  return (
    <section
      className={`px-4 md:px-6 lg:px-8 pt-5 md:pt-6 space-y-3.5 md:space-y-4 ${selectionMode ? 'pb-24' : 'pb-4'}`}
    >
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="ops-screen-title">Bookings</h1>
          <p
            className="mt-0.5 text-[13px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            {role === 'ceo' ? 'All properties · CEO' : 'Operations queue'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="ops-pressable md:hidden relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border cursor-pointer"
              style={{
                backgroundColor: unreadCount > 0 ? 'var(--color-sage)' : 'var(--color-white)',
                borderColor: unreadCount > 0 ? 'var(--color-forest-ink)' : 'var(--color-moss)',
                color: 'var(--color-forest-ink)',
              }}
            >
              <Bell size={18} strokeWidth={2} aria-hidden="true" />
              {unreadCount > 0 && (
                <span
                  className="ops-tabular absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--color-forest-ink)',
                    color: 'var(--color-vivid-lime)',
                  }}
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenNew}
            className="ops-btn-primary px-4 md:px-5 py-2.5 min-h-[44px] text-[14px]"
          >
            <Plus
              size={18}
              strokeWidth={2.2}
              style={{ color: 'var(--color-vivid-lime)' }}
              aria-hidden="true"
            />
            New Booking
          </button>
        </div>
      </header>

      {/* Desktop & Tablet 4-Stat Executive KPI Strip */}
      {!loading && !error && (
        <div
          className="hidden md:grid md:grid-cols-2 xl:grid-cols-4 gap-3"
          aria-label="Bookings summary metrics"
        >
          <div className="ops-card space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.05em]"
                style={{ color: 'var(--color-graphite)' }}
              >
                Bookings
              </span>
              <span
                className="ops-pill ops-tabular text-[11px] py-0.5 px-2"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  color: 'var(--color-graphite)',
                  border: '1px solid var(--color-moss)',
                }}
              >
                {filters.selectedYear === 'all'
                  ? 'All Years'
                  : filters.selectedYear}
              </span>
            </div>
            <div
              className="ops-tabular text-[26px] font-light tracking-[-0.03em] leading-tight"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {desktopKpis.totalCount}
            </div>
            <p
              className="ops-tabular text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              of {bookings.length} total records
            </p>
          </div>

          <div className="ops-card space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.05em]"
                style={{ color: 'var(--color-graphite)' }}
              >
                Pending Balance
              </span>
              <span className="ops-pill ops-pill--peach ops-tabular text-[11px] py-0.5 px-2">
                {desktopKpis.pendingBalanceCount} open
              </span>
            </div>
            <div
              className="ops-tabular text-[26px] font-light tracking-[-0.03em] leading-tight"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {formatAed(desktopKpis.pendingBalanceSum)}
            </div>
            <p
              className="text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Remaining to collect
            </p>
          </div>

          <div className="ops-card space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.05em]"
                style={{ color: 'var(--color-graphite)' }}
              >
                Fully Paid
              </span>
              <span className="ops-pill ops-pill--sage ops-tabular text-[11px] py-0.5 px-2">
                Settled
              </span>
            </div>
            <div
              className="ops-tabular text-[26px] font-light tracking-[-0.03em] leading-tight"
              style={{ color: 'var(--color-forest-ink)' }}
            >
              {desktopKpis.fullyPaidCount}
            </div>
            <p
              className="text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Zero balance remaining
            </p>
          </div>

          <div
            className="rounded-[20px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--color-forest-ink)',
              borderColor: 'var(--color-forest-ink)',
              color: 'var(--color-bone)',
            }}
          >
            <span
              className="block text-[11px] font-semibold uppercase tracking-[0.05em]"
              style={{ color: 'var(--color-bone)', opacity: 0.8 }}
            >
              Active Booking Value
            </span>
            <div
              className="ops-tabular text-[26px] font-light tracking-[-0.03em] leading-tight"
              style={{ color: 'var(--color-vivid-lime)' }}
            >
              {formatAed(desktopKpis.totalActiveValue)}
            </div>
            <p
              className="text-[12px] font-medium"
              style={{ color: 'var(--color-bone)', opacity: 0.78 }}
            >
              Excludes cancelled bookings
            </p>
          </div>
        </div>
      )}

      {/* Responsive Filter & Search Toolbar Container */}
      <div className="space-y-3 md:rounded-[20px] md:border md:border-[var(--color-moss)] md:bg-[var(--color-bone)] md:p-3.5">

      {/* Horizontal Scrollable Year Selector Pill Row */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-0.5"
        role="group"
        aria-label="Filter bookings by year"
      >
        <button
          type="button"
          onClick={() =>
            setFilters((prev) => ({ ...prev, selectedYear: 'all' }))
          }
          className="ops-tabular inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
          style={{
            backgroundColor:
              filters.selectedYear === 'all'
                ? 'var(--color-forest-ink)'
                : 'var(--color-white)',
            borderColor:
              filters.selectedYear === 'all'
                ? 'var(--color-forest-ink)'
                : 'var(--color-moss)',
            color:
              filters.selectedYear === 'all'
                ? 'var(--color-bone)'
                : 'var(--color-charcoal)',
          }}
        >
          <span>All</span>
          <span
            style={{
              color:
                filters.selectedYear === 'all'
                  ? 'var(--color-vivid-lime)'
                  : 'var(--color-graphite)',
            }}
          >
            ({bookings.length})
          </span>
        </button>

        {availableYears.map((year) => {
          const active = filters.selectedYear === year;
          const count = yearCounts.get(year) ?? 0;
          return (
            <button
              key={year}
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, selectedYear: year }))
              }
              className="ops-tabular inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor: active
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-white)',
                borderColor: active
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-moss)',
                color: active ? 'var(--color-bone)' : 'var(--color-charcoal)',
              }}
            >
              <span>{year}</span>
              <span
                style={{
                  color: active
                    ? 'var(--color-vivid-lime)'
                    : 'var(--color-graphite)',
                }}
              >
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Search Bar + Filter Trigger */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            size={17}
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--color-graphite)' }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ID, guest, phone, property..."
            aria-label="Search bookings"
            className="ops-input pl-11 pr-3"
            style={{ borderRadius: 'var(--radius-search)' }}
          />
        </div>

        <button
          type="button"
          onClick={() => setFilterSheetOpen(true)}
          aria-label={
            activeFilterCount > 0
              ? `Open filters (${activeFilterCount} active)`
              : 'Open filters'
          }
          className="inline-flex shrink-0 items-center justify-center gap-1.5 min-h-[48px] rounded-full border px-3.5 text-[13px] font-semibold cursor-pointer"
          style={{
            backgroundColor:
              activeFilterCount > 0
                ? 'var(--color-forest-ink)'
                : 'var(--color-white)',
            borderColor:
              activeFilterCount > 0
                ? 'var(--color-forest-ink)'
                : 'var(--color-moss)',
            color:
              activeFilterCount > 0
                ? 'var(--color-bone)'
                : 'var(--color-charcoal)',
          }}
        >
          <SlidersHorizontal
            size={16}
            strokeWidth={2}
            style={{
              color:
                activeFilterCount > 0
                  ? 'var(--color-vivid-lime)'
                  : 'var(--color-charcoal)',
            }}
            aria-hidden="true"
          />
          <span>Filter</span>
          {activeFilterCount > 0 && (
            <span
              className="ops-tabular inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--color-vivid-lime)',
                color: 'var(--color-forest-ink)',
              }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Quick Filter Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto pb-0.5"
        role="group"
        aria-label="Quick filter bookings"
      >
        {FILTER_OPTIONS.map((filter) => {
          const active = activeQuickFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              onClick={() =>
                setFilters((prev) => applyQuickFilter(prev, filter.id))
              }
              className="shrink-0 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor: active
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-white)',
                borderColor: active
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-moss)',
                color: active ? 'var(--color-bone)' : 'var(--color-charcoal)',
              }}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      {/* Removable Active Filter Chips */}
      {activeChips.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Active filters"
        >
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setFilters((prev) => chip.onRemove(prev))}
              className="ops-pill ops-pill--sage border cursor-pointer"
              style={{ borderColor: 'var(--color-moss)' }}
              aria-label={`Remove ${chip.label} filter`}
            >
              <span>{chip.label}</span>
              <X size={13} strokeWidth={2.2} aria-hidden="true" />
            </button>
          ))}

          <button
            type="button"
            onClick={() =>
              setFilters((prev) => ({
                ...DEFAULT_BOOKING_FILTERS,
                selectedYear: prev.selectedYear,
              }))
            }
            className="rounded-full px-2.5 py-1 text-[12px] font-semibold cursor-pointer bg-transparent border-0"
            style={{ color: 'var(--color-forest-ink)' }}
          >
            Clear all
          </button>
        </div>
      )}
      </div>

      {/* Active Selection Bar */}
      <div
        className="ops-collapse"
        data-open={selectionMode}
        aria-hidden={!selectionMode}
      >
        <div>
          {selectionMode && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border px-3.5 py-2.5"
              style={{
                backgroundColor: 'var(--color-forest-ink)',
                borderColor: 'var(--color-forest-ink)',
                color: 'var(--color-bone)',
              }}
            >
              <span className="ops-tabular text-[13px] font-semibold">
                <span style={{ color: 'var(--color-vivid-lime)' }}>
                  {selectedBookingIds.length}
                </span>{' '}
                selected
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  disabled={filteredBookings.length === 0}
                  className="ops-pressable ops-tabular rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'rgba(241, 239, 223, 0.14)',
                    borderColor: 'rgba(241, 239, 223, 0.28)',
                    color: 'var(--color-bone)',
                  }}
                >
                  Select all ({filteredBookings.length})
                </button>

                <button
                  type="button"
                  onClick={handleClearSelection}
                  disabled={selectedBookingIds.length === 0}
                  className="ops-pressable rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'rgba(241, 239, 223, 0.14)',
                    borderColor: 'rgba(241, 239, 223, 0.28)',
                    color: 'var(--color-bone)',
                  }}
                >
                  Clear
                </button>

                <button
                  type="button"
                  onClick={handleCancelSelectionMode}
                  className="ops-pressable rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor: 'var(--color-bone)',
                    color: 'var(--color-forest-ink)',
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Compact Result Count, Total Summary & Select Pill */}
      {!loading && !error && bookings.length > 0 && (
        <div
          className="flex items-center justify-between gap-2 rounded-[16px] border px-3.5 py-2.5 text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
            color: 'var(--color-graphite)',
          }}
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="ops-tabular">
              {hasAnyFilterOrSearch || filters.selectedYear !== 'all' ? (
                <>
                  <strong style={{ color: 'var(--color-charcoal)' }}>
                    {filteredBookings.length}
                  </strong>{' '}
                  of {bookings.length}{' '}
                  {bookings.length === 1 ? 'booking' : 'bookings'}
                </>
              ) : (
                <>
                  <strong style={{ color: 'var(--color-charcoal)' }}>
                    {bookings.length}
                  </strong>{' '}
                  {bookings.length === 1 ? 'booking' : 'bookings'}
                </>
              )}
            </span>

            {showSummaryTotal && (
              <span
                className="ops-tabular text-[13px] font-semibold"
                style={{ color: 'var(--color-forest-ink)' }}
              >
                {formatAed(summaryTotalAmount)}
              </span>
            )}
          </div>

          {!selectionMode && (
            <div className="flex shrink-0 items-center gap-1.5">
              {/* Desktop Table / Cards View Switcher */}
              <div
                className="hidden lg:inline-flex items-center rounded-full border p-0.5 mr-1"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  borderColor: 'var(--color-moss)',
                }}
                role="group"
                aria-label="Bookings layout view"
              >
                {(
                  [
                    { id: 'table', label: 'Table', Icon: Table2 },
                    { id: 'cards', label: 'Cards', Icon: LayoutGrid },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = desktopViewMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setDesktopViewMode(id)}
                      aria-pressed={active}
                      className="inline-flex items-center gap-1.5 rounded-full border-0 px-3 py-1 text-[12px] font-semibold cursor-pointer transition-colors duration-150"
                      style={{
                        backgroundColor: active
                          ? 'var(--color-forest-ink)'
                          : 'transparent',
                        color: active
                          ? 'var(--color-bone)'
                          : 'var(--color-graphite)',
                      }}
                    >
                      <Icon
                        size={13}
                        strokeWidth={2}
                        style={{
                          color: active
                            ? 'var(--color-vivid-lime)'
                            : 'var(--color-graphite)',
                        }}
                        aria-hidden="true"
                      />
                      {label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setSortSheetOpen(true)}
                disabled={loading || bookings.length === 0}
                aria-label={
                  filters.sortBy !== DEFAULT_BOOKING_FILTERS.sortBy
                    ? 'Open sort options (custom sort active)'
                    : 'Open sort options'
                }
                className="ops-pressable inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 min-h-[36px] text-[12px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  backgroundColor:
                    filters.sortBy !== DEFAULT_BOOKING_FILTERS.sortBy
                      ? 'var(--color-forest-ink)'
                      : 'var(--color-bone)',
                  borderColor:
                    filters.sortBy !== DEFAULT_BOOKING_FILTERS.sortBy
                      ? 'var(--color-forest-ink)'
                      : 'var(--color-moss)',
                  color:
                    filters.sortBy !== DEFAULT_BOOKING_FILTERS.sortBy
                      ? 'var(--color-bone)'
                      : 'var(--color-charcoal)',
                }}
              >
                <ArrowUpDown
                  size={14}
                  strokeWidth={2}
                  style={{
                    color:
                      filters.sortBy !== DEFAULT_BOOKING_FILTERS.sortBy
                        ? 'var(--color-vivid-lime)'
                        : 'var(--color-forest-ink)',
                  }}
                  aria-hidden="true"
                />
                Sort
              </button>

              <button
                type="button"
                onClick={handleToggleSelectionMode}
                disabled={loading || filteredBookings.length === 0}
                className="ops-pressable inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 min-h-[36px] text-[12px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  borderColor: 'var(--color-moss)',
                  color: 'var(--color-charcoal)',
                }}
              >
                <CheckSquare
                  size={14}
                  strokeWidth={2}
                  style={{ color: 'var(--color-forest-ink)' }}
                  aria-hidden="true"
                />
                Select
              </button>
            </div>
          )}
        </div>
      )}

      {/* Bookings List */}
      {loading ? (
        <div
          className="space-y-3"
          role="status"
          aria-label="Loading bookings"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="ops-card space-y-3" aria-hidden="true">
              <div className="flex items-center justify-between gap-2">
                <span className="ops-skeleton h-6 w-20 rounded-full" />
                <span className="ops-skeleton h-6 w-28 rounded-full" />
              </div>
              <div className="space-y-2">
                <span className="ops-skeleton block h-5 w-40" />
                <span className="ops-skeleton block h-3.5 w-60" />
              </div>
              <div
                className="flex items-center justify-between gap-3 border-t pt-3"
                style={{ borderColor: 'var(--color-moss)' }}
              >
                <div className="space-y-1.5">
                  <span className="ops-skeleton block h-4 w-24" />
                  <span className="ops-skeleton block h-3 w-20" />
                </div>
                <span className="ops-skeleton h-8 w-24 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="ops-card space-y-3">
          <div
            role="alert"
            className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--color-terracotta)',
              color: 'var(--color-deep-rust)',
            }}
          >
            {error}
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="ops-btn-secondary w-full"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : filteredBookings.length === 0 ? (
        <div className="ops-card py-8 text-center space-y-3">
          <div className="space-y-1">
            <p
              className="text-[15px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {bookings.length === 0
                ? 'No bookings yet'
                : 'No matching bookings'}
            </p>
            <p
              className="text-[13px]"
              style={{ color: 'var(--color-graphite)' }}
            >
              {bookings.length === 0
                ? 'Tap + New Booking to record your first reservation.'
                : 'Try adjusting your search or filters.'}
            </p>
          </div>

          {(hasAnyFilterOrSearch || hasBookingsInOtherYears) && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hasBookingsInOtherYears && (
                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, selectedYear: 'all' }))
                  }
                  className="ops-btn-primary px-5 min-h-[42px] text-[13px]"
                >
                  View All Years
                </button>
              )}
              {bookings.length > 0 && hasAnyFilterOrSearch && (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="ops-btn-secondary px-5 min-h-[42px] text-[13px]"
                >
                  Reset filters
                </button>
              )}
            </div>
          )}
        </div>
      ) : isDesktop && desktopViewMode === 'table' ? (
        <BookingsTable
          bookings={filteredBookings}
          tightTurnoversByBookingId={tightTurnoversByBookingId}
          knownPropertyCodes={knownPropertyCodes}
          onSelect={handleSelectBooking}
          selectionMode={selectionMode}
          selectedIdSet={selectedIdSet}
          onToggleSelect={handleToggleSelect}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-3.5">
          {filteredBookings.map((item) => (
            <BookingCard
              key={item.id}
              booking={item}
              tightTurnovers={tightTurnoversByBookingId.get(item.id)}
              knownPropertyCodes={knownPropertyCodes}
              onSelect={handleSelectBooking}
              selectionMode={selectionMode}
              selected={selectedIdSet.has(item.id)}
              onToggleSelect={handleToggleSelect}
            />
          ))}
        </div>
      )}

      {/* Sticky Bottom Bulk Action Bar */}
      {selectionMode && (
        <div
          className="ops-animate-bar-up fixed inset-x-0 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-5 z-30 border-t md:border px-4 md:px-5 py-3 md:rounded-full"
          style={{
            bottom: isTabletOrUp
              ? undefined
              : 'calc(var(--bottom-nav-height) + var(--safe-bottom))',
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
          }}
        >
          <div className="mx-auto max-w-[430px] md:max-w-none md:min-w-[340px] flex items-center justify-between gap-4">
            <span
              className="ops-tabular text-[13px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {selectedBookingIds.length}{' '}
              {selectedBookingIds.length === 1 ? 'booking' : 'bookings'}
            </span>
            <button
              type="button"
              onClick={() => setBulkEditOpen(true)}
              disabled={selectedBookingIds.length === 0}
              className="ops-btn-primary ops-tabular px-5 min-h-[44px] text-[14px]"
            >
              Bulk Edit ({selectedBookingIds.length})
            </button>
          </div>
        </div>
      )}

      {sortSheetOpen && (
        <BookingsSortSheet
          value={filters.sortBy}
          onSelect={(sortBy) => setFilters((prev) => ({ ...prev, sortBy }))}
          onClose={() => setSortSheetOpen(false)}
        />
      )}

      {filterSheetOpen && (
        <BookingFilterSheet
          initialFilters={filters}
          bookings={bookings}
          searchQuery={searchQuery}
          properties={properties}
          dayTypes={dayTypes}
          onApply={setFilters}
          onClose={() => setFilterSheetOpen(false)}
        />
      )}

      {bulkEditOpen && selectedBookings.length > 0 && (
        <BulkEditBookingsSheet
          selectedBookings={selectedBookings}
          dayTypes={dayTypes}
          onDayTypesChanged={handleDayTypesChanged}
          onApplied={async () => {
            await reloadAfterSpecialDaysOrBulk();
            handleCancelSelectionMode();
          }}
          onClose={() => setBulkEditOpen(false)}
        />
      )}

      {sheetOpen && user && (
        <BookingFormSheet
          initialBooking={editingBooking}
          properties={properties}
          currentUserId={user.id}
          dayTypes={dayTypes}
          specialDays={specialDays}
          onDayTypesChanged={handleDayTypesChanged}
          onClose={() => setSheetOpen(false)}
          onBookingSaved={handleBookingSaved}
          onBookingDeleted={handleBookingDeleted}
        />
      )}
    </section>
  );
}
