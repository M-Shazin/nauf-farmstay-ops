import { useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw, Search, X } from 'lucide-react';
import { OpsSelect } from './OpsSelect';
import { BottomSheet } from './ViewportSheet';
import { FINAL_AMOUNT_MEDIUMS } from '../lib/constants';
import {
  BOOKING_SORT_OPTIONS,
  BOOKING_STATUS_OPTIONS,
  CONFIRMATION_STATUS_FILTER_OPTIONS,
  DATE_PRESET_OPTIONS,
  DEFAULT_BOOKING_FILTERS,
  countActiveSheetFilters,
  filterAndSortBookings,
  getDatePresetRange,
} from '../lib/bookingFilters';
import type {
  BookingFiltersState,
  BookingListItem,
  BookingSortBy,
  BookingStatus,
  DateRangePreset,
  DayTypeRecord,
  PaymentStatusFilter,
  PropertyOption,
} from '../types/bookings';

interface BookingFilterSheetProps {
  initialFilters: BookingFiltersState;
  bookings: BookingListItem[];
  searchQuery: string;
  properties: PropertyOption[];
  dayTypes?: DayTypeRecord[];
  onApply: (next: BookingFiltersState) => void;
  onClose: () => void;
}

const PAYMENT_STATUS_OPTIONS: Array<{
  id: PaymentStatusFilter;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'pending_balance', label: 'Final Pending' },
  { id: 'fully_paid', label: 'Fully Paid' },
];

export function BookingFilterSheet({
  initialFilters,
  bookings,
  searchQuery,
  properties,
  dayTypes = [],
  onApply,
  onClose,
}: BookingFilterSheetProps) {
  const [draft, setDraft] = useState<BookingFiltersState>(initialFilters);
  const [propertySearch, setPropertySearch] = useState('');

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const previewCount = useMemo(
    () => filterAndSortBookings(bookings, searchQuery, draft).length,
    [bookings, searchQuery, draft]
  );

  const activeDraftCount = useMemo(
    () => countActiveSheetFilters(draft),
    [draft]
  );

  const visibleProperties = useMemo(() => {
    const q = propertySearch.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.property_code?.toLowerCase().includes(q) ?? false)
    );
  }, [properties, propertySearch]);

  function handlePresetClick(preset: DateRangePreset) {
    setDraft((prev) => {
      if (prev.datePreset === preset) {
        return { ...prev, datePreset: null, dateFrom: '', dateTo: '' };
      }
      const { from, to } = getDatePresetRange(preset);
      return { ...prev, datePreset: preset, dateFrom: from, dateTo: to };
    });
  }

  function handleDateChange(field: 'dateFrom' | 'dateTo', value: string) {
    setDraft((prev) => {
      const next: BookingFiltersState = {
        ...prev,
        datePreset: null,
        [field]: value,
      };
      // Keep range valid if user sets From after To or To before From
      if (field === 'dateFrom' && value && next.dateTo && value > next.dateTo) {
        next.dateTo = value;
      }
      if (field === 'dateTo' && value && next.dateFrom && value < next.dateFrom) {
        next.dateFrom = value;
      }
      return next;
    });
  }

  function toggleProperty(propertyId: string) {
    setDraft((prev) => {
      const exists = prev.propertyIds.includes(propertyId);
      return {
        ...prev,
        propertyIds: exists
          ? prev.propertyIds.filter((id) => id !== propertyId)
          : [...prev.propertyIds, propertyId],
      };
    });
  }

  function toggleBookingStatus(status: BookingStatus) {
    setDraft((prev) => {
      const exists = prev.bookingStatuses.includes(status);
      return {
        ...prev,
        bookingStatuses: exists
          ? prev.bookingStatuses.filter((s) => s !== status)
          : [...prev.bookingStatuses, status],
      };
    });
  }

  function togglePaymentMedium(medium: string) {
    setDraft((prev) => {
      const exists = prev.paymentMediums.includes(medium);
      return {
        ...prev,
        paymentMediums: exists
          ? prev.paymentMediums.filter((m) => m !== medium)
          : [...prev.paymentMediums, medium],
      };
    });
  }

  function toggleDayType(dayTypeId: string) {
    setDraft((prev) => {
      const exists = prev.dayTypeIds.includes(dayTypeId);
      return {
        ...prev,
        dayTypeIds: exists
          ? prev.dayTypeIds.filter((id) => id !== dayTypeId)
          : [...prev.dayTypeIds, dayTypeId],
      };
    });
  }

  function handleReset() {
    setDraft((prev) => ({
      ...DEFAULT_BOOKING_FILTERS,
      selectedYear: prev.selectedYear,
    }));
    setPropertySearch('');
  }

  function handleApply() {
    onApply(draft);
    onClose();
  }

  return (
    <BottomSheet
      zIndex={50}
      onBackdropClick={onClose}
      sheetBackgroundColor="var(--color-white)"
    >
      {({ isKeyboardOpen, isDesktop }) => (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-filters-title"
          className={`${
            isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
          } pointer-events-auto flex w-full max-w-[430px] md:max-w-[580px] max-h-full md:max-h-[85dvh] flex-col rounded-t-[20px] md:rounded-[20px] border-t md:border overflow-hidden`}
          style={{
            backgroundColor: 'var(--color-bone)',
            borderColor: 'var(--color-moss)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
        {/* Sticky Header */}
        <div
          className="flex shrink-0 items-center justify-between border-b px-4 py-3.5"
          style={{ borderColor: 'var(--color-moss)' }}
        >
          <div>
            <h2
              id="booking-filters-title"
              className="ops-screen-title"
              style={{ fontSize: '24px' }}
            >
              Filter &amp; Sort
            </h2>
            <p
              className="ops-tabular text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              {activeDraftCount === 0
                ? 'No filters active'
                : `${activeDraftCount} ${activeDraftCount === 1 ? 'filter' : 'filters'} active`}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Filter Sections */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-3">
          {/* 1. Check-in Date */}
          <div className="ops-card space-y-3">
            <div className="flex items-center justify-between">
              <span
                className="text-[13px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Check-in Date
              </span>
              {(draft.dateFrom || draft.dateTo) && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      datePreset: null,
                      dateFrom: '',
                      dateTo: '',
                    }))
                  }
                  className="text-[12px] font-semibold cursor-pointer bg-transparent border-0 p-0"
                  style={{ color: 'var(--color-forest-ink)' }}
                >
                  Clear dates
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {DATE_PRESET_OPTIONS.map((preset) => {
                const active = draft.datePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetClick(preset.id)}
                    className="rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-bone)',
                      borderColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-moss)',
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-charcoal)',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="filter-date-from"
                  className="mb-1 block text-[12px] font-medium"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  From
                </label>
                <input
                  id="filter-date-from"
                  type="date"
                  value={draft.dateFrom}
                  onChange={(e) => handleDateChange('dateFrom', e.target.value)}
                  className="ops-input ops-tabular px-3"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="filter-date-to"
                  className="mb-1 block text-[12px] font-medium"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  To
                </label>
                <input
                  id="filter-date-to"
                  type="date"
                  value={draft.dateTo}
                  min={draft.dateFrom || undefined}
                  onChange={(e) => handleDateChange('dateTo', e.target.value)}
                  className="ops-input ops-tabular px-3"
                />
              </div>
            </div>
          </div>

          {/* 2. Property Name (Multi-select) */}
          <div className="ops-card space-y-3">
            <div className="flex items-center justify-between">
              <span
                className="text-[13px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Property
                {draft.propertyIds.length > 0 && (
                  <span
                    className="ops-tabular ml-1.5 text-[12px] font-semibold"
                    style={{ color: 'var(--color-forest-ink)' }}
                  >
                    ({draft.propertyIds.length})
                  </span>
                )}
              </span>
              {draft.propertyIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, propertyIds: [] }))
                  }
                  className="text-[12px] font-semibold cursor-pointer bg-transparent border-0 p-0"
                  style={{ color: 'var(--color-forest-ink)' }}
                >
                  Clear
                </button>
              )}
            </div>

            {properties.length > 0 && (
              <div className="relative">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--color-graphite)' }}
                />
                <input
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  value={propertySearch}
                  onChange={(e) => setPropertySearch(e.target.value)}
                  placeholder="Search by name or code..."
                  aria-label="Filter properties list"
                  className="ops-input"
                  style={{
                    minHeight: '42px',
                    borderRadius: 'var(--radius-search)',
                    paddingTop: '8px',
                    paddingBottom: '8px',
                    paddingLeft: '40px',
                    paddingRight: propertySearch.trim() ? '40px' : '16px',
                  }}
                />
                {propertySearch.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPropertySearch('')}
                    aria-label="Clear property filter search"
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border-0 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      color: 'var(--color-graphite)',
                    }}
                  >
                    <X size={14} strokeWidth={2} />
                  </button>
                )}
              </div>
            )}

            {visibleProperties.length === 0 ? (
              <p
                className="text-[13px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                No properties match &ldquo;{propertySearch}&rdquo;.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {visibleProperties.map((prop) => {
                  const active = draft.propertyIds.includes(prop.id);
                  return (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => toggleProperty(prop.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: active
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-bone)',
                        borderColor: active
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-moss)',
                        color: active
                          ? 'var(--color-bone)'
                          : 'var(--color-charcoal)',
                      }}
                    >
                      {active && (
                        <Check
                          size={13}
                          strokeWidth={2.5}
                          style={{ color: 'var(--color-vivid-lime)' }}
                          aria-hidden="true"
                        />
                      )}
                      {prop.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Payment Status */}
          <div className="ops-card space-y-2.5">
            <span
              className="block text-[13px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              Payment Status
            </span>
            <div
              className="grid grid-cols-3 gap-1 rounded-full border p-1"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
              }}
            >
              {PAYMENT_STATUS_OPTIONS.map((opt) => {
                const active = draft.paymentStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, paymentStatus: opt.id }))
                    }
                    className="min-h-[40px] rounded-full border-0 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? 'var(--color-forest-ink)'
                        : 'transparent',
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-graphite)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Booking Status (Multi-select) */}
          <div className="ops-card space-y-2.5">
            <div className="flex items-center justify-between">
              <span
                className="text-[13px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Booking Status
              </span>
              {draft.bookingStatuses.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, bookingStatuses: [] }))
                  }
                  className="text-[12px] font-semibold cursor-pointer bg-transparent border-0 p-0"
                  style={{ color: 'var(--color-forest-ink)' }}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {BOOKING_STATUS_OPTIONS.map((opt) => {
                const active = draft.bookingStatuses.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleBookingStatus(opt.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-bone)',
                      borderColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-moss)',
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-charcoal)',
                    }}
                  >
                    {active && (
                      <Check
                        size={13}
                        strokeWidth={2.5}
                        style={{ color: 'var(--color-vivid-lime)' }}
                        aria-hidden="true"
                      />
                    )}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Payment Medium / Bank Account (Multi-select) */}
          <div className="ops-card space-y-2.5">
            <div className="flex items-center justify-between">
              <span
                className="text-[13px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Payment Medium / Account
              </span>
              {draft.paymentMediums.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, paymentMediums: [] }))
                  }
                  className="text-[12px] font-semibold cursor-pointer bg-transparent border-0 p-0"
                  style={{ color: 'var(--color-forest-ink)' }}
                >
                  Clear
                </button>
              )}
            </div>

            <p
              className="text-[12px]"
              style={{ color: 'var(--color-graphite)' }}
            >
              Matches Final Amount Medium or any logged payment.
            </p>

            <div className="flex flex-wrap gap-2">
              {FINAL_AMOUNT_MEDIUMS.map((medium) => {
                const active = draft.paymentMediums.includes(medium);
                return (
                  <button
                    key={medium}
                    type="button"
                    onClick={() => togglePaymentMedium(medium)}
                    className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-bone)',
                      borderColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-moss)',
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-charcoal)',
                    }}
                  >
                    {active && (
                      <Check
                        size={13}
                        strokeWidth={2.5}
                        style={{ color: 'var(--color-vivid-lime)' }}
                        aria-hidden="true"
                      />
                    )}
                    {medium}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5b. Day Type (Multi-select) */}
          {dayTypes.length > 0 && (
            <div className="ops-card space-y-2.5">
              <div className="flex items-center justify-between">
                <span
                  className="text-[13px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  Day Type
                  {draft.dayTypeIds.length > 0 && (
                    <span
                      className="ops-tabular ml-1.5 text-[12px] font-semibold"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      ({draft.dayTypeIds.length})
                    </span>
                  )}
                </span>
                {draft.dayTypeIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, dayTypeIds: [] }))
                    }
                    className="text-[12px] font-semibold cursor-pointer bg-transparent border-0 p-0"
                    style={{ color: 'var(--color-forest-ink)' }}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {dayTypes.map((dt) => {
                  const active = draft.dayTypeIds.includes(dt.id);
                  return (
                    <button
                      key={dt.id}
                      type="button"
                      onClick={() => toggleDayType(dt.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: active
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-bone)',
                        borderColor: active
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-moss)',
                        color: active
                          ? 'var(--color-bone)'
                          : 'var(--color-charcoal)',
                      }}
                    >
                      {active && (
                        <Check
                          size={13}
                          strokeWidth={2.5}
                          style={{ color: 'var(--color-vivid-lime)' }}
                          aria-hidden="true"
                        />
                      )}
                      {dt.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5c. Entry Form & Emirates ID Status */}
          <div className="ops-card space-y-2.5">
            <span
              className="block text-[13px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              Entry Form &amp; ID
            </span>
            <div className="flex flex-wrap gap-2">
              {CONFIRMATION_STATUS_FILTER_OPTIONS.map((opt) => {
                const active = draft.confirmationStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        confirmationStatus: opt.id,
                      }))
                    }
                    className="rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-bone)',
                      borderColor: active
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-moss)',
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-charcoal)',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6. Sort By */}
          <div className="ops-card space-y-2">
            <label
              htmlFor="filter-sort-by"
              className="block text-[13px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              Sort By
            </label>
            <OpsSelect
              id="filter-sort-by"
              value={draft.sortBy}
              onChange={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  sortBy: val as BookingSortBy,
                }))
              }
              ariaLabel="Sort By"
              options={BOOKING_SORT_OPTIONS.map((opt) => ({
                value: opt.id,
                label: opt.label,
              }))}
            />
          </div>
        </div>

        {/* Sticky Footer */}
        <div
          className="flex shrink-0 items-center gap-2.5 border-t px-4 pt-3"
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
            paddingBottom: isKeyboardOpen
              ? '10px'
              : 'max(16px, var(--safe-bottom))',
          }}
        >
          <button
            type="button"
            onClick={handleReset}
            disabled={activeDraftCount === 0}
            className="ops-btn-secondary px-4 text-[14px] disabled:opacity-50"
          >
            <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
            Reset
          </button>

          <button
            type="button"
            onClick={handleApply}
            className="ops-btn-primary ops-tabular flex-1 text-[14px]"
          >
            Show {previewCount} {previewCount === 1 ? 'Booking' : 'Bookings'}
          </button>
        </div>
        </div>
      )}
    </BottomSheet>
  );
}
