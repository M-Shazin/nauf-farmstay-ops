import { useMemo, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Plus } from 'lucide-react';
import {
  formatAed,
  formatPaymentTimestamp,
  formatShortDate,
  getTodayIsoDate,
} from '../lib/format';
import {
  DEFAULT_OWNER_PENDING_FILTER,
  filterOwnerPendingBookings,
  formatDaysLabel,
  type OwnerPendingDateFilterState,
} from '../lib/ownerCalendar';
import { buildPropertyRateHistoryFromSummary } from '../lib/ownerDefaultAmount';
import { roundCurrency } from '../lib/ownerPaymentAllocation';
import type { DayTypeRecord, SpecialDayRecord } from '../types/bookings';
import type {
  CreateOwnerTransferInput,
  OwnerPropertyBooking,
  PropertyOwnerSummary,
} from '../types/ownerAmounts';
import { AddOwnerTransferDrawer } from './AddOwnerTransferDrawer';
import { OwnerPendingDateFilterBar } from './OwnerPendingDateFilterBar';
import { PropertyOwnerCalendarView } from './PropertyOwnerCalendarView';

type DetailTab = 'pending' | 'done' | 'calendar';

interface PropertyOwnerDetailViewProps {
  summary: PropertyOwnerSummary;
  dayTypes?: DayTypeRecord[];
  specialDays?: SpecialDayRecord[];
  loadingBookingId: string | null;
  embedded?: boolean;
  onBack: () => void;
  onOpenBooking: (bookingId: string) => void;
  onCreateTransfer: (input: CreateOwnerTransferInput) => Promise<void>;
  onReleasePrepaidDate: (prepaidDateId: string) => Promise<void>;
}

export function PropertyOwnerDetailView({
  summary,
  dayTypes = [],
  specialDays = [],
  loadingBookingId,
  embedded = false,
  onBack,
  onOpenBooking,
  onCreateTransfer,
  onReleasePrepaidDate,
}: PropertyOwnerDetailViewProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>('pending');
  const [pendingFilter, setPendingFilter] =
    useState<OwnerPendingDateFilterState>(DEFAULT_OWNER_PENDING_FILTER);
  const [showAddPaymentDrawer, setShowAddPaymentDrawer] = useState(false);
  const [hidePrepaidHighlight, setHidePrepaidHighlight] = useState(false);
  const [confirmingReleaseId, setConfirmingReleaseId] = useState<string | null>(
    null
  );
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);

  const todayIso = useMemo(() => getTodayIsoDate(), []);

  async function handleConfirmRelease(prepaidDateId: string) {
    setReleasingId(prepaidDateId);
    setReleaseError(null);
    try {
      await onReleasePrepaidDate(prepaidDateId);
      setConfirmingReleaseId(null);
    } catch (err) {
      setReleaseError(
        err instanceof Error ? err.message : 'Failed to release pre-paid date.'
      );
    } finally {
      setReleasingId(null);
    }
  }

  const filteredPendingBookings = useMemo(
    () => filterOwnerPendingBookings(summary.pendingBookings, pendingFilter),
    [summary.pendingBookings, pendingFilter]
  );

  const bookingById = useMemo(() => {
    const map = new Map<string, OwnerPropertyBooking>();
    for (const booking of summary.allBookings) {
      map.set(booking.id, booking);
    }
    return map;
  }, [summary.allBookings]);

  const rateHistory = useMemo(
    () =>
      buildPropertyRateHistoryFromSummary(
        summary.allBookings,
        summary.transfers,
        summary.prepaidDates
      ),
    [summary.allBookings, summary.transfers, summary.prepaidDates]
  );

  const hasCredit = summary.unallocatedCredit > 0;

  return (
    <section className={`${embedded ? 'ops-animate-fade-in' : 'ops-animate-push-in'} pb-4 space-y-4`}>
      {/* Forest Ink Header & Summary Bar */}
      <header
        className={`${embedded ? 'rounded-[20px] p-5' : 'px-4 md:px-6 pt-4 pb-5 md:rounded-[20px] md:mx-6 md:mt-5'} space-y-4`}
        style={{ backgroundColor: 'var(--color-forest-ink)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {!embedded && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Owner Amounts"
                className="ops-pressable mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                style={{
                  backgroundColor: 'rgba(241, 239, 223, 0.12)',
                  borderColor: 'rgba(241, 239, 223, 0.3)',
                  color: 'var(--color-bone)',
                }}
              >
                <ArrowLeft size={18} strokeWidth={1.75} />
              </button>
            )}

            <div className="min-w-0 flex-1">
              <h1 className="ops-screen-title ops-screen-title--on-forest truncate">
                {summary.property.name}
              </h1>
              <p
                className="mt-1 text-[13px] font-medium truncate"
                style={{ color: 'var(--color-bone)', opacity: 0.82 }}
              >
                {summary.ownerName ?? 'No owner assigned'}
              </p>
            </div>
          </div>

          {embedded && (
            <button
              type="button"
              onClick={() => setShowAddPaymentDrawer(true)}
              className="ops-pressable inline-flex shrink-0 items-center gap-1.5 min-h-[44px] rounded-full border px-4 text-[13px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--color-vivid-lime)',
                borderColor: 'var(--color-vivid-lime)',
                color: 'var(--color-forest-ink)',
              }}
            >
              <Plus size={17} strokeWidth={2.3} aria-hidden="true" />
              Add Payment
            </button>
          )}
        </div>

        {/* Summary Bar: Pending Payments, Total Paid & Balance with Owner */}
        <div className={embedded ? 'grid grid-cols-3 gap-3' : 'space-y-2.5'}>
          <div className={embedded ? 'contents' : 'grid grid-cols-2 gap-3'}>
            <div
              className="rounded-[20px] border p-3.5"
              style={{
                backgroundColor: 'rgba(241, 239, 223, 0.08)',
                borderColor: 'rgba(195, 205, 167, 0.25)',
              }}
            >
              <p
                className="text-[12px] font-medium"
                style={{ color: 'var(--color-bone)', opacity: 0.8 }}
              >
                Pending Payments
              </p>
              <p
                className="ops-tabular mt-1 text-[20px] font-medium tracking-[-0.02em]"
                style={{ color: 'var(--color-bone)' }}
              >
                {summary.pendingBookings.length}
              </p>
            </div>

            <div
              className="rounded-[20px] border p-3.5"
              style={{
                backgroundColor: 'rgba(241, 239, 223, 0.08)',
                borderColor: 'rgba(195, 205, 167, 0.25)',
              }}
            >
              <p
                className="text-[12px] font-medium"
                style={{ color: 'var(--color-bone)', opacity: 0.8 }}
              >
                Total Paid
              </p>
              <p
                className="ops-tabular mt-1 text-[20px] font-medium tracking-[-0.02em]"
                style={{ color: 'var(--color-bone)' }}
              >
                {formatAed(summary.totalPaidAmount)}
              </p>
            </div>
          </div>

          <div
            className={`rounded-[20px] border ${
              embedded
                ? 'p-3.5 flex flex-col justify-between'
                : 'flex items-center justify-between gap-3 px-4 py-3'
            }`}
            style={{
              backgroundColor: hasCredit
                ? 'rgba(232, 254, 133, 0.12)'
                : 'rgba(241, 239, 223, 0.08)',
              borderColor: hasCredit
                ? 'rgba(232, 254, 133, 0.4)'
                : 'rgba(195, 205, 167, 0.25)',
            }}
          >
            <div className="min-w-0">
              <p
                className="text-[12px] font-semibold"
                style={{
                  color: hasCredit
                    ? 'var(--color-vivid-lime)'
                    : 'var(--color-bone)',
                  opacity: hasCredit ? 1 : 0.85,
                }}
              >
                Balance with Owner
              </p>
              {!embedded && (
                <p
                  className="text-[11px]"
                  style={{ color: 'var(--color-bone)', opacity: 0.72 }}
                >
                  Paid, not yet linked to bookings
                </p>
              )}
            </div>
            <p
              className={`ops-tabular shrink-0 ${embedded ? 'mt-1 text-[20px]' : 'text-[22px]'} font-medium tracking-[-0.02em]`}
              style={{
                color: hasCredit
                  ? 'var(--color-vivid-lime)'
                  : 'var(--color-bone)',
              }}
            >
              {formatAed(summary.unallocatedCredit)}
            </p>
          </div>
        </div>
      </header>

      <div className={`${embedded ? 'px-0' : 'px-4 md:px-6'} space-y-4`}>
        {/* Prominent + Add Payment Pill Button (hidden when embedded since it's in the header) */}
        {!embedded && (
          <button
            type="button"
            onClick={() => setShowAddPaymentDrawer(true)}
            className="ops-btn-primary w-full"
          >
            <Plus
              size={18}
              strokeWidth={2.2}
              style={{ color: 'var(--color-vivid-lime)' }}
              aria-hidden="true"
            />
            Add Payment
          </button>
        )}

        {/* Segmented Pill Switcher: Pending | Done | Calendar */}
        <div
          role="tablist"
          aria-label="Owner payment status"
          className="grid grid-cols-3 gap-1 rounded-full border p-1"
          style={{
            backgroundColor: 'var(--color-white)',
            borderColor: 'var(--color-moss)',
          }}
        >
          {(
            [
              {
                id: 'pending',
                label: `Pending (${summary.pendingBookings.length})`,
              },
              {
                id: 'done',
                label: `Done (${summary.transfers.length})`,
              },
              {
                id: 'calendar',
                label: 'Calendar',
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className="ops-tabular min-h-[42px] rounded-full border-0 px-1.5 text-[12px] sm:text-[13px] font-semibold cursor-pointer whitespace-nowrap truncate"
                style={{
                  backgroundColor: active
                    ? 'var(--color-forest-ink)'
                    : 'transparent',
                  color: active
                    ? 'var(--color-bone)'
                    : 'var(--color-graphite)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Pending Tab */}
        {activeTab === 'pending' && (
          <div className="space-y-3" role="tabpanel">
            {summary.unmatchedPrepaidDates.length > 0 && (
              <div className="ops-card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2
                      className="text-[14px] font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      Pre-Paid Dates Awaiting Booking
                    </h2>
                    <p
                      className="text-[12px]"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      Auto-settles when a confirmed booking lands on the date
                    </p>
                  </div>
                  <span className="ops-pill ops-pill--sky ops-tabular shrink-0">
                    {summary.unmatchedPrepaidDates.length}
                  </span>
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

                <div className="space-y-2">
                  {summary.unmatchedPrepaidDates.map((item) => {
                    const isPast = item.stay_date < todayIso;
                    const isConfirming = confirmingReleaseId === item.id;
                    const isReleasing = releasingId === item.id;

                    return (
                      <div
                        key={item.id}
                        className="rounded-[16px] border p-3 space-y-2"
                        style={{
                          backgroundColor: isPast
                            ? 'var(--color-peach)'
                            : 'var(--color-sky)',
                          borderColor: isPast ? '#c97a2b' : '#6e99c2',
                        }}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className="ops-tabular text-[15px] font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatShortDate(item.stay_date)}{' '}
                            {item.stay_date.slice(0, 4)}
                          </span>
                          <span
                            className="ops-tabular text-[15px] font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatAed(item.allocated_amount)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className="ops-pill"
                            style={{
                              backgroundColor: 'var(--color-white)',
                              color: 'var(--color-charcoal)',
                            }}
                          >
                            {isPast ? 'Unsold · Past Date' : 'Awaiting Booking'}
                          </span>
                          {!isConfirming && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingReleaseId(item.id);
                                setReleaseError(null);
                              }}
                              className="ops-pressable min-h-[32px] rounded-full border px-3 text-[12px] font-semibold cursor-pointer"
                              style={{
                                backgroundColor: 'var(--color-white)',
                                borderColor: isPast ? '#c97a2b' : '#6e99c2',
                                color: 'var(--color-charcoal)',
                              }}
                            >
                              Release to Credit
                            </button>
                          )}
                        </div>

                        {item.notes && (
                          <p
                            className="text-[12px]"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {item.notes}
                          </p>
                        )}

                        {isConfirming && (
                          <div className="flex items-center gap-2 pt-1">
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
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {summary.pendingBookings.length > 0 && (
              <OwnerPendingDateFilterBar
                filter={pendingFilter}
                onChange={setPendingFilter}
                totalCount={summary.pendingBookings.length}
                filteredCount={filteredPendingBookings.length}
              />
            )}

            {summary.pendingBookings.length === 0 ? (
              <div className="ops-card py-8 text-center space-y-1.5">
                <p
                  className="text-[15px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  All caught up
                </p>
                <p
                  className="text-[13px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  No pending bookings waiting for owner transfer on this
                  property.
                </p>
              </div>
            ) : filteredPendingBookings.length === 0 ? (
              <div className="ops-card py-8 text-center space-y-3">
                <div className="space-y-1">
                  <p
                    className="text-[15px] font-semibold"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    No pending bookings match your filter
                  </p>
                  <p
                    className="text-[13px]"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Adjust or clear your date filter to see all pending
                    bookings.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingFilter(DEFAULT_OWNER_PENDING_FILTER)}
                  className="ops-btn-secondary min-h-[42px] px-5 text-[13px]"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {filteredPendingBookings.map((booking) => {
                const isOpening = loadingBookingId === booking.id;
                const hasLegacyAmount = booking.owner_amount !== null;
                const coveredAmount = booking.prepaid_covered_amount ?? 0;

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
                    aria-label={`Open booking #${booking.booking_code} for ${booking.guest_name}`}
                    className="ops-card ops-card--interactive space-y-2.5 cursor-pointer"
                  >
                    {/* Top row: Booking ID + Unpaid / Pre-Paid Pill */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="ops-pill ops-tabular"
                          style={{
                            backgroundColor: 'var(--color-bone)',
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
                        {coveredAmount > 0 && (
                          <span className="ops-pill ops-pill--sky ops-tabular">
                            Pre-Paid · {formatAed(coveredAmount)}
                          </span>
                        )}
                      </div>

                      <span className="ops-pill ops-pill--peach ops-tabular">
                        {hasLegacyAmount
                          ? `Unpaid · ${formatAed(booking.owner_amount ?? 0)}`
                          : 'Unpaid'}
                      </span>
                    </div>

                    {/* Middle row: Guest Name, Dates/Days & Customer Amount */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className="text-[16px] font-semibold leading-snug truncate"
                          style={{ color: 'var(--color-charcoal)' }}
                        >
                          {booking.guest_name}
                        </p>
                        {isOpening && (
                          <span
                            className="shrink-0 text-[12px] font-medium"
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
                        {formatShortDate(booking.check_in_date)}
                        {booking.num_days > 0.5
                          ? ` → ${formatShortDate(booking.check_out_date)}`
                          : ''}
                        {' · '}
                        {formatDaysLabel(booking.num_days)}
                      </p>
                      <p
                        className="ops-tabular text-[13px] font-medium"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {booking.status === 'cancelled'
                          ? `Retained: ${formatAed(booking.total_paid ?? booking.customer_amount)}`
                          : `Customer: ${formatAed(booking.customer_amount)}`}
                      </p>
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        )}

        {/* Done Tab */}
        {activeTab === 'done' && (
          <div className="space-y-3" role="tabpanel">
            {summary.transfers.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  aria-pressed={hidePrepaidHighlight}
                  onClick={() => setHidePrepaidHighlight((prev) => !prev)}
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
            )}

            {summary.transfers.length === 0 ? (
              <div className="ops-card py-8 text-center space-y-1.5">
                <p
                  className="text-[15px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  No transfers recorded yet
                </p>
                <p
                  className="text-[13px]"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Completed owner transfers for this property will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {summary.transfers.map((transfer) => {
                const prepaidItems = transfer.prepaid_dates ?? [];
                const bookingAllocatedSum = transfer.bookings.reduce(
                  (sum, link) => sum + link.allocated_amount,
                  0
                );
                const prepaidAllocatedSum = prepaidItems.reduce(
                  (sum, item) => sum + item.allocated_amount,
                  0
                );
                const allocatedSum = roundCurrency(
                  bookingAllocatedSum + prepaidAllocatedSum
                );
                const autoSettledBookingIds = new Set(
                  prepaidItems
                    .filter((p) => p.matched_booking_id !== null)
                    .map((p) => p.matched_booking_id as string)
                );
                const visibleBookings = transfer.bookings.filter(
                  (link) =>
                    !(
                      link.allocated_amount === 0 &&
                      autoSettledBookingIds.has(link.booking_id)
                    )
                );
                const hasItems =
                  visibleBookings.length > 0 || prepaidItems.length > 0;
                const isCreditOnly = transfer.amount_transferred === 0;
                const diff = roundCurrency(
                  transfer.amount_transferred - allocatedSum
                );

                return (
                  <div key={transfer.id} className="ops-card space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex flex-wrap items-center gap-2">
                        {isCreditOnly ? (
                          <>
                            <span className="ops-pill ops-pill--sky">
                              From Credit
                            </span>
                            <p
                              className="ops-tabular text-[16px] font-semibold"
                              style={{ color: 'var(--color-charcoal)' }}
                            >
                              Allocated {formatAed(allocatedSum)}
                            </p>
                          </>
                        ) : (
                          <p
                            className="ops-tabular text-[18px] font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {formatAed(transfer.amount_transferred)}
                          </p>
                        )}
                      </div>
                      <p
                        className="ops-tabular shrink-0 text-[12px] font-medium"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {formatPaymentTimestamp(transfer.created_at)}
                      </p>
                    </div>

                    {/* Associated Booking & Pre-Paid Date Pills or Advance-to-Credit Badge */}
                    {!hasItems ? (
                      <div className="flex flex-wrap gap-1.5">
                        <span className="ops-pill ops-pill--sky">
                          Advance · Added to Credit
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {visibleBookings.map((link) => {
                          const linkedBooking = bookingById.get(link.booking_id);
                          const checkInDate =
                            link.check_in_date ??
                            linkedBooking?.check_in_date ??
                            null;
                          const isCancelledLink =
                            linkedBooking?.status === 'cancelled';
                          const isOpening = loadingBookingId === link.booking_id;
                          const displayDate = checkInDate
                            ? formatShortDate(checkInDate)
                            : `#${link.booking_code}`;

                          return (
                            <button
                              key={link.id}
                              type="button"
                              onClick={() => onOpenBooking(link.booking_id)}
                              disabled={isOpening}
                              aria-label={`Open booking #${link.booking_code}${
                                checkInDate
                                  ? ` on ${formatShortDate(checkInDate)}`
                                  : ''
                              }${isCancelledLink ? ' (cancelled)' : ''} (${formatAed(link.allocated_amount)})`}
                              className="ops-pill ops-pill--sage ops-tabular ops-pressable border-0 cursor-pointer disabled:opacity-60"
                            >
                              {displayDate} ·{' '}
                              {formatAed(link.allocated_amount)}
                              {isCancelledLink ? ' · Cancelled' : ''}
                              {isOpening ? ' · Opening...' : ''}
                            </button>
                          );
                        })}

                        {prepaidItems.map((prepaid) => {
                          const isMatched = Boolean(
                            prepaid.matched_booking_code ||
                              prepaid.matched_booking_id
                          );
                          const pillClass =
                            isMatched || hidePrepaidHighlight
                              ? 'ops-pill--sage'
                              : 'ops-pill--sky';
                          const label = hidePrepaidHighlight
                            ? `${formatShortDate(prepaid.stay_date)} · ${formatAed(prepaid.allocated_amount)}`
                            : `Pre-Paid · ${formatShortDate(prepaid.stay_date)} · ${formatAed(prepaid.allocated_amount)}`;

                          if (prepaid.matched_booking_id) {
                            const matchedBookingId = prepaid.matched_booking_id;
                            const isOpening =
                              loadingBookingId === matchedBookingId;
                            return (
                              <button
                                key={prepaid.id}
                                type="button"
                                onClick={() => onOpenBooking(matchedBookingId)}
                                disabled={isOpening}
                                aria-label={`Open booking${
                                  prepaid.matched_booking_code
                                    ? ` #${prepaid.matched_booking_code}`
                                    : ''
                                } on ${formatShortDate(prepaid.stay_date)} (${formatAed(prepaid.allocated_amount)})`}
                                className={`ops-pill ops-tabular ops-pressable border-0 cursor-pointer disabled:opacity-60 ${pillClass}`}
                              >
                                {label}
                                {isOpening ? ' · Opening...' : ''}
                              </button>
                            );
                          }

                          return (
                            <span
                              key={prepaid.id}
                              className={`ops-pill ops-tabular ${pillClass}`}
                            >
                              {label}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Credit delta metadata line when paid != allocated */}
                    {hasItems && !isCreditOnly && diff !== 0 && (
                      <p
                        className="ops-tabular text-[12px] font-medium"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {diff > 0
                          ? `Allocated ${formatAed(allocatedSum)} · +${formatAed(diff)} to credit`
                          : `Allocated ${formatAed(allocatedSum)} · ${formatAed(Math.abs(diff))} from credit`}
                      </p>
                    )}

                    {/* Notes (if provided) */}
                    {transfer.notes && transfer.notes.trim().length > 0 && (
                      <p
                        className="border-t pt-2.5 text-[13px] leading-relaxed"
                        style={{
                          borderColor: 'var(--color-moss)',
                          color: 'var(--color-graphite)',
                        }}
                      >
                        {transfer.notes}
                      </p>
                    )}
                  </div>
                );
              })}
              </div>
            )}
          </div>
        )}

        {/* Calendar Tab */}
        {activeTab === 'calendar' && (
          <div role="tabpanel">
            <PropertyOwnerCalendarView
              propertyName={summary.property.name}
              bookings={summary.allBookings}
              unmatchedPrepaidDates={summary.unmatchedPrepaidDates}
              loadingBookingId={loadingBookingId}
              hidePrepaidHighlight={hidePrepaidHighlight}
              onToggleHidePrepaidHighlight={() =>
                setHidePrepaidHighlight((prev) => !prev)
              }
              onOpenBooking={onOpenBooking}
              onReleasePrepaidDate={onReleasePrepaidDate}
            />
          </div>
        )}
      </div>

      {/* + Add Payment Bottom Drawer */}
      {showAddPaymentDrawer && (
        <AddOwnerTransferDrawer
          propertyId={summary.property.id}
          propertyName={summary.property.name}
          ownerId={summary.ownerId}
          ownerName={summary.ownerName}
          unallocatedCredit={summary.unallocatedCredit}
          pendingBookings={summary.pendingBookings}
          existingPrepaidDates={summary.prepaidDates}
          confirmedBookings={summary.allBookings.filter(
            (b) => b.status === 'confirmed'
          )}
          rateHistory={rateHistory}
          dayTypes={dayTypes}
          specialDays={specialDays}
          onClose={() => setShowAddPaymentDrawer(false)}
          onSaveTransfer={onCreateTransfer}
        />
      )}
    </section>
  );
}
