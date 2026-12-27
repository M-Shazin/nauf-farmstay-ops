import { useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, Calendar, Check, Plus, Search, X } from 'lucide-react';
import { FullScreenSheet } from './ViewportSheet';
import { getStayCoveredDates } from '../lib/availability';
import { formatAed, formatShortDate } from '../lib/format';
import { formatDaysLabel } from '../lib/ownerCalendar';
import {
  computeDefaultOwnerAmount,
  computeDefaultPrepaidDateAmount,
  type DefaultOwnerAmountResult,
  type OwnerRateHistoryEntry,
} from '../lib/ownerDefaultAmount';
import {
  computeAllocationSummary,
  filterBookingsForAllocation,
  roundCurrency,
} from '../lib/ownerPaymentAllocation';
import type { DayTypeRecord, SpecialDayRecord } from '../types/bookings';
import type {
  CreateOwnerTransferInput,
  OwnerPendingBooking,
  OwnerPrepaidDateInput,
  OwnerPrepaidDateRecord,
  OwnerPropertyBooking,
} from '../types/ownerAmounts';

type DrawerStep = 'amount' | 'allocate';

interface AddOwnerTransferDrawerProps {
  propertyId: string;
  propertyName: string;
  ownerId: string | null;
  ownerName: string | null;
  unallocatedCredit: number;
  pendingBookings: OwnerPendingBooking[];
  existingPrepaidDates: OwnerPrepaidDateRecord[];
  confirmedBookings: OwnerPropertyBooking[];
  rateHistory?: OwnerRateHistoryEntry[];
  dayTypes?: DayTypeRecord[];
  specialDays?: SpecialDayRecord[];
  onClose: () => void;
  onSaveTransfer: (input: CreateOwnerTransferInput) => Promise<void>;
}

export function AddOwnerTransferDrawer({
  propertyId,
  propertyName,
  ownerId,
  ownerName,
  unallocatedCredit,
  pendingBookings,
  existingPrepaidDates,
  confirmedBookings,
  rateHistory = [],
  dayTypes = [],
  specialDays = [],
  onClose,
  onSaveTransfer,
}: AddOwnerTransferDrawerProps) {
  const [step, setStep] = useState<DrawerStep>('amount');
  const [amountInput, setAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [stepOneError, setStepOneError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});
  const [appliedDefaults, setAppliedDefaults] = useState<
    Record<string, DefaultOwnerAmountResult>
  >({});
  const [bookingErrors, setBookingErrors] = useState<Record<string, string>>(
    {}
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);

  // Pre-paid future dates state
  const [addedPrepaidDates, setAddedPrepaidDates] = useState<
    OwnerPrepaidDateInput[]
  >([]);
  const [showPrepaidForm, setShowPrepaidForm] = useState(false);
  const [prepaidDateInput, setPrepaidDateInput] = useState('');
  const [prepaidAmountInput, setPrepaidAmountInput] = useState('');
  const [prepaidAmountDirty, setPrepaidAmountDirty] = useState(false);
  const [prepaidAppliedDefault, setPrepaidAppliedDefault] =
    useState<DefaultOwnerAmountResult | null>(null);
  const [prepaidNoteInput, setPrepaidNoteInput] = useState('');
  const [prepaidFormError, setPrepaidFormError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const hasExistingCredit = unallocatedCredit > 0;

  const defaultByBookingId = useMemo(() => {
    const map = new Map<string, DefaultOwnerAmountResult>();
    if (rateHistory.length === 0) return map;
    for (const booking of pendingBookings) {
      if (booking.owner_amount !== null || booking.status === 'cancelled') {
        continue;
      }
      const computed = computeDefaultOwnerAmount(
        {
          checkInDate: booking.check_in_date,
          numDays: booking.num_days,
          status: booking.status,
          dayTypeId: booking.day_type_id ?? null,
          dayTypeManual: booking.day_type_manual ?? false,
          dayTypeName: booking.day_type?.name ?? null,
          excludeDates: booking.prepaid_covered_dates ?? [],
        },
        rateHistory,
        dayTypes,
        specialDays
      );
      if (computed) {
        map.set(booking.id, computed);
      }
    }
    return map;
  }, [pendingBookings, rateHistory, dayTypes, specialDays]);

  const parsedPaymentResult = useMemo(() => {
    const trimmed = amountInput.trim();
    if (!trimmed) {
      return { value: 0, isValid: hasExistingCredit, isEmpty: true };
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) {
      return { value: 0, isValid: false, isEmpty: false };
    }
    return { value: roundCurrency(num), isValid: true, isEmpty: false };
  }, [amountInput, hasExistingCredit]);

  const parsedPayment = parsedPaymentResult.value;

  const allocatedValues = useMemo(() => {
    const bookingAmounts = selectedIds.map((id) => {
      const raw = (draftAmounts[id] ?? '').trim();
      if (!raw) return 0;
      const num = Number(raw);
      return Number.isFinite(num) && num >= 0 ? roundCurrency(num) : 0;
    });
    const prepaidAmounts = addedPrepaidDates.map((d) =>
      roundCurrency(d.ownerAmount)
    );
    return [...bookingAmounts, ...prepaidAmounts];
  }, [selectedIds, draftAmounts, addedPrepaidDates]);

  const totalAllocationCount = selectedIds.length + addedPrepaidDates.length;

  const { availableCash, totalAllocated, cashLeft, isOverAllocated } = useMemo(
    () =>
      computeAllocationSummary(
        unallocatedCredit,
        parsedPayment,
        allocatedValues
      ),
    [unallocatedCredit, parsedPayment, allocatedValues]
  );

  const filteredBookings = useMemo(() => {
    const base = filterBookingsForAllocation(
      pendingBookings,
      searchQuery,
      selectedDate
    );
    if (showSelectedOnly) {
      return base.filter((b) => selectedSet.has(b.id));
    }
    return base;
  }, [pendingBookings, searchQuery, selectedDate, showSelectedOnly, selectedSet]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedDate.trim().length > 0 ||
    showSelectedOnly;

  function handleContinueToBookings(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStepOneError(null);
    setSubmitError(null);

    if (amountInput.trim().length > 0 && !parsedPaymentResult.isValid) {
      setStepOneError('Enter a valid payment amount of 0 or greater.');
      return;
    }

    if (availableCash <= 0) {
      setStepOneError(
        'Enter a payment amount greater than AED 0 to continue.'
      );
      return;
    }

    setStep('allocate');
  }

  function toggleBooking(booking: OwnerPendingBooking) {
    if (submitting) return;
    setSubmitError(null);

    if (selectedSet.has(booking.id)) {
      const nextIds = selectedIds.filter((id) => id !== booking.id);
      setSelectedIds(nextIds);
      setBookingErrors((prev) => {
        if (!prev[booking.id]) return prev;
        const next = { ...prev };
        delete next[booking.id];
        return next;
      });
      if (nextIds.length === 0) {
        setShowSelectedOnly(false);
      }
      return;
    }

    setSelectedIds((prev) => [...prev, booking.id]);
    const suggested =
      booking.owner_amount === null
        ? (defaultByBookingId.get(booking.id) ?? null)
        : null;
    const hadDraft = Object.prototype.hasOwnProperty.call(
      draftAmounts,
      booking.id
    );
    if (!hadDraft) {
      setDraftAmounts((prev) => ({
        ...prev,
        [booking.id]:
          booking.owner_amount !== null
            ? String(booking.owner_amount)
            : suggested
              ? String(suggested.amount)
              : '',
      }));
      if (suggested) {
        setAppliedDefaults((prev) => ({ ...prev, [booking.id]: suggested }));
      }
    }
  }

  function handleAmountChange(bookingId: string, value: string) {
    setDraftAmounts((prev) => ({ ...prev, [bookingId]: value }));
    setAppliedDefaults((prev) => {
      if (!prev[bookingId]) return prev;
      const next = { ...prev };
      delete next[bookingId];
      return next;
    });
    setSubmitError(null);
    setBookingErrors((prev) => {
      if (!prev[bookingId]) return prev;
      const next = { ...prev };
      delete next[bookingId];
      return next;
    });
  }

  function clearFilters() {
    setSearchQuery('');
    setSelectedDate('');
    setShowSelectedOnly(false);
  }

  function handleAddPrepaidDate() {
    setPrepaidFormError(null);
    setSubmitError(null);

    const stayDate = prepaidDateInput.trim();
    if (!stayDate || !/^\d{4}-\d{2}-\d{2}$/.test(stayDate)) {
      setPrepaidFormError('Select a valid date.');
      return;
    }

    const rawAmount = prepaidAmountInput.trim();
    if (!rawAmount) {
      setPrepaidFormError('Enter an owner amount for this date.');
      return;
    }
    const parsedAmount = Number(rawAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setPrepaidFormError('Enter a valid amount of 0 or greater.');
      return;
    }

    if (addedPrepaidDates.some((d) => d.stayDate === stayDate)) {
      setPrepaidFormError('This date is already added below.');
      return;
    }

    if (existingPrepaidDates.some((d) => d.stay_date === stayDate)) {
      setPrepaidFormError('This date is already pre-paid for this property.');
      return;
    }

    const conflictingBooking = confirmedBookings.find((booking) =>
      getStayCoveredDates(booking.check_in_date, booking.num_days).includes(
        stayDate
      )
    );
    if (conflictingBooking) {
      setPrepaidFormError(
        `Date already has confirmed booking #${conflictingBooking.booking_code} — select it below instead.`
      );
      return;
    }

    setAddedPrepaidDates((prev) =>
      [
        ...prev,
        {
          stayDate,
          ownerAmount: roundCurrency(parsedAmount),
          notes: prepaidNoteInput.trim() || undefined,
        },
      ].sort((a, b) => a.stayDate.localeCompare(b.stayDate))
    );
    setPrepaidDateInput('');
    setPrepaidAmountInput('');
    setPrepaidAmountDirty(false);
    setPrepaidAppliedDefault(null);
    setPrepaidNoteInput('');
    setShowPrepaidForm(false);
  }

  function handlePrepaidDateChange(nextDate: string) {
    setPrepaidDateInput(nextDate);
    setPrepaidFormError(null);
    if (!prepaidAmountDirty) {
      const computed =
        nextDate && rateHistory.length > 0
          ? computeDefaultPrepaidDateAmount(
              nextDate,
              rateHistory,
              dayTypes,
              specialDays
            )
          : null;
      if (computed) {
        setPrepaidAmountInput(String(computed.amount));
        setPrepaidAppliedDefault(computed);
      } else {
        setPrepaidAmountInput('');
        setPrepaidAppliedDefault(null);
      }
    }
  }

  function handleRemovePrepaidDate(stayDate: string) {
    setAddedPrepaidDates((prev) => prev.filter((d) => d.stayDate !== stayDate));
    setSubmitError(null);
  }

  async function handleSubmitAllocation(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitError(null);

    if (!parsedPaymentResult.isValid && amountInput.trim().length > 0) {
      setSubmitError('Payment amount must be 0 or greater.');
      setStep('amount');
      return;
    }

    if (totalAllocationCount === 0 && parsedPayment <= 0) {
      setSubmitError(
        'Enter a payment amount, select a booking, or add a pre-paid future date.'
      );
      return;
    }

    const nextBookingErrors: Record<string, string> = {};
    const allocations: Array<{ bookingId: string; ownerAmount: number }> = [];

    for (const id of selectedIds) {
      const raw = (draftAmounts[id] ?? '').trim();
      if (!raw) {
        nextBookingErrors[id] = 'Enter the owner amount for this booking.';
        continue;
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        nextBookingErrors[id] = 'Enter a valid amount of 0 or greater.';
        continue;
      }
      allocations.push({
        bookingId: id,
        ownerAmount: roundCurrency(num),
      });
    }

    if (Object.keys(nextBookingErrors).length > 0) {
      setBookingErrors(nextBookingErrors);
      setSubmitError(
        'Enter a valid owner amount for every selected booking.'
      );
      return;
    }

    if (isOverAllocated) {
      setSubmitError(
        `Allocated total exceeds available cash by ${formatAed(Math.abs(cashLeft))}.`
      );
      return;
    }

    setBookingErrors({});
    setSubmitting(true);
    try {
      await onSaveTransfer({
        propertyId,
        ownerId,
        amountTransferred: parsedPayment,
        notes,
        allocations,
        prepaidDates: addedPrepaidDates,
      });
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to save owner payment.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const cashLeftBadgeStyle = isOverAllocated
    ? {
        backgroundColor: 'var(--color-terracotta)',
        color: 'var(--color-deep-rust)',
      }
    : cashLeft === 0
      ? {
          backgroundColor: 'var(--color-sage)',
          color: 'var(--color-forest-ink)',
        }
      : {
          backgroundColor: 'var(--color-peach)',
          color: 'var(--color-charcoal)',
        };

  const submitLabel = submitting
    ? 'Saving Payment...'
    : totalAllocationCount === 0
      ? `Save ${formatAed(parsedPayment)} as Credit`
      : parsedPayment === 0
        ? `Allocate Credit (${totalAllocationCount} ${
            totalAllocationCount === 1 ? 'Item' : 'Items'
          })`
        : `Save Payment (${totalAllocationCount} ${
            totalAllocationCount === 1 ? 'Item' : 'Items'
          })`;

  return (
    <FullScreenSheet
      zIndex={60}
      animationClass="ops-animate-fullscreen-up"
      backgroundColor="var(--color-bone)"
      desktopWidthClass="md:w-[min(680px,92vw)]"
      onBackdropClick={onClose}
      role="dialog"
      ariaModal
      ariaLabelledBy="add-owner-payment-title"
    >
      {({ isKeyboardOpen }) =>
        step === 'amount' ? (
        <form
          onSubmit={handleContinueToBookings}
          className="flex flex-1 min-h-0 flex-col overflow-hidden"
          noValidate
        >
          {/* Sticky Forest Ink Header */}
          <header
            className="shrink-0 border-b px-4 pb-4"
            style={{
              backgroundColor: 'var(--color-forest-ink)',
              borderColor: 'rgba(195, 205, 167, 0.25)',
              paddingTop: 'max(16px, var(--safe-top))',
            }}
          >
            <div className="mx-auto flex max-w-[430px] md:max-w-none md:px-2 items-center justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="add-owner-payment-title"
                  className="ops-screen-title ops-screen-title--on-forest"
                >
                  Add Payment
                </h2>
                <p
                  className="mt-1 truncate text-[13px] font-medium"
                  style={{ color: 'var(--color-bone)', opacity: 0.82 }}
                >
                  {propertyName}
                  {ownerName ? ` · ${ownerName}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close Add Payment"
                className="ops-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                style={{
                  backgroundColor: 'rgba(241, 239, 223, 0.12)',
                  borderColor: 'rgba(241, 239, 223, 0.3)',
                  color: 'var(--color-bone)',
                }}
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>
          </header>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-5 pb-6">
            <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 space-y-4">
              {hasExistingCredit && (
                <div
                  className="rounded-[20px] border p-4 space-y-1.5"
                  style={{
                    backgroundColor: 'var(--color-sage)',
                    borderColor: 'var(--color-moss)',
                  }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="text-[12px] font-semibold uppercase tracking-wide"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      Unallocated Credit with Owner
                    </span>
                    <span
                      className="ops-tabular text-[18px] font-semibold"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      {formatAed(unallocatedCredit)}
                    </span>
                  </div>
                  <p
                    className="text-[13px] leading-relaxed"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    This balance is already with the owner and will be added to
                    your available cash. Enter AED 0 below to allocate from this
                    credit only.
                  </p>
                </div>
              )}

              {stepOneError && (
                <div
                  role="alert"
                  className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  {stepOneError}
                </div>
              )}

              <div className="ops-card space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="owner-payment-amount"
                    className="block text-[13px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Payment Amount Paid to Owner (AED)
                  </label>
                  <div className="relative">
                    <span
                      className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[13px] font-semibold"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      AED
                    </span>
                    <input
                      id="owner-payment-amount"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        setStepOneError(null);
                      }}
                      placeholder={hasExistingCredit ? '0' : '0.00'}
                      className="ops-input ops-tabular pl-14 text-[20px] font-medium min-h-[54px]"
                      autoFocus
                    />
                  </div>
                  <p
                    className="text-[12px]"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    {hasExistingCredit
                      ? 'Leave blank or enter 0 to allocate only your existing credit.'
                      : 'Enter the exact amount transferred or handed to this owner.'}
                  </p>
                </div>

                {/* Live Total Available Row */}
                <div
                  className="rounded-[16px] border px-4 py-3 space-y-1"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor: 'var(--color-moss)',
                  }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="text-[12px] font-semibold"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      Total Available to Allocate
                    </span>
                    <span
                      className="ops-tabular text-[18px] font-semibold"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      {formatAed(availableCash)}
                    </span>
                  </div>
                  {hasExistingCredit && (
                    <p
                      className="ops-tabular text-[12px]"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {formatAed(unallocatedCredit)} credit +{' '}
                      {formatAed(parsedPayment)} new payment
                    </p>
                  )}
                </div>

                {/* Optional Notes */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="owner-payment-notes"
                    className="block text-[13px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Notes (Optional)
                  </label>
                  <textarea
                    id="owner-payment-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional note (bank ref, cash handover, etc.)..."
                    className="ops-input resize-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Footer */}
          <div
            className="shrink-0 border-t px-4 pt-3"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              paddingBottom: isKeyboardOpen
                ? '10px'
                : 'max(20px, var(--safe-bottom))',
            }}
          >
            <div className="mx-auto max-w-[430px] md:max-w-none md:px-2">
              <button type="submit" className="ops-btn-primary w-full">
                Continue to Bookings
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleSubmitAllocation}
          className="flex flex-1 min-h-0 flex-col overflow-hidden"
          noValidate
        >
          {/* Sticky Forest Ink Top Section with Pinned Cash Left Strip */}
          <header
            className="shrink-0 border-b px-4 pb-3.5"
            style={{
              backgroundColor: 'var(--color-forest-ink)',
              borderColor: 'rgba(195, 205, 167, 0.25)',
              paddingTop: 'max(14px, var(--safe-top))',
            }}
          >
            <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 space-y-3">
              {/* Row 1: Back, Title, Close */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSubmitError(null);
                    setStep('amount');
                  }}
                  disabled={submitting}
                  aria-label="Back to payment amount"
                  className="ops-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                  style={{
                    backgroundColor: 'rgba(241, 239, 223, 0.12)',
                    borderColor: 'rgba(241, 239, 223, 0.3)',
                    color: 'var(--color-bone)',
                  }}
                >
                  <ArrowLeft size={18} strokeWidth={1.75} />
                </button>

                <div className="min-w-0 flex-1">
                  <h2
                    id="add-owner-payment-title"
                    className="ops-screen-title ops-screen-title--on-forest truncate"
                  >
                    Allocate Payment
                  </h2>
                  <p
                    className="truncate text-[12px] font-medium"
                    style={{ color: 'var(--color-bone)', opacity: 0.82 }}
                  >
                    {propertyName}
                    {ownerName ? ` · ${ownerName}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  aria-label="Close Allocate Payment"
                  className="ops-pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                  style={{
                    backgroundColor: 'rgba(241, 239, 223, 0.12)',
                    borderColor: 'rgba(241, 239, 223, 0.3)',
                    color: 'var(--color-bone)',
                  }}
                >
                  <X size={18} strokeWidth={1.75} />
                </button>
              </div>

              {/* Row 2: Pinned Cash Left Summary Strip */}
              <div
                className="grid grid-cols-3 gap-2 rounded-[16px] border p-2.5"
                style={{
                  backgroundColor: 'rgba(241, 239, 223, 0.1)',
                  borderColor: 'rgba(195, 205, 167, 0.25)',
                }}
              >
                <div className="min-w-0 px-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-[11px] font-medium truncate"
                      style={{ color: 'var(--color-bone)', opacity: 0.78 }}
                    >
                      Available
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSubmitError(null);
                        setStep('amount');
                      }}
                      disabled={submitting}
                      className="border-0 bg-transparent p-0 text-[11px] font-semibold underline cursor-pointer shrink-0"
                      style={{ color: 'var(--color-vivid-lime)' }}
                    >
                      Edit
                    </button>
                  </div>
                  <p
                    className="ops-tabular mt-0.5 text-[14px] font-semibold truncate"
                    style={{ color: 'var(--color-bone)' }}
                  >
                    {formatAed(availableCash)}
                  </p>
                </div>

                <div
                  className="min-w-0 border-l px-2"
                  style={{ borderColor: 'rgba(195, 205, 167, 0.25)' }}
                >
                  <p
                    className="text-[11px] font-medium truncate"
                    style={{ color: 'var(--color-bone)', opacity: 0.78 }}
                  >
                    Allocated ({totalAllocationCount})
                  </p>
                  <p
                    className="ops-tabular mt-0.5 text-[14px] font-semibold truncate"
                    style={{ color: 'var(--color-bone)' }}
                  >
                    {formatAed(totalAllocated)}
                  </p>
                </div>

                <div
                  className="min-w-0 rounded-[12px] px-2 py-1"
                  style={cashLeftBadgeStyle}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wide truncate opacity-85">
                    {isOverAllocated ? 'Over' : 'Cash Left'}
                  </p>
                  <p className="ops-tabular text-[14px] font-semibold truncate leading-tight">
                    {formatAed(Math.abs(cashLeft))}
                  </p>
                </div>
              </div>
            </div>
          </header>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-4">
            <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 space-y-3">
              {/* Pre-Paid Future Dates Section */}
              <div className="ops-card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3
                      className="text-[14px] font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      Pre-Paid Future Dates
                    </h3>
                    <p
                      className="text-[12px]"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      Pay for dates with no booking yet
                    </p>
                  </div>

                  {!showPrepaidForm && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrepaidFormError(null);
                        setPrepaidAmountDirty(false);
                        setPrepaidAppliedDefault(null);
                        setShowPrepaidForm(true);
                      }}
                      disabled={submitting}
                      className="ops-pressable inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-3 text-[12px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--color-sky)',
                        borderColor: '#6e99c2',
                        color: 'var(--color-charcoal)',
                      }}
                    >
                      <Plus size={14} strokeWidth={2.4} aria-hidden="true" />
                      Add Date
                    </button>
                  )}
                </div>

                {addedPrepaidDates.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {addedPrepaidDates.map((item) => (
                      <div
                        key={item.stayDate}
                        className="inline-flex items-center gap-1.5 rounded-full border pl-3 pr-1.5 py-1 text-[12px] font-semibold ops-tabular"
                        style={{
                          backgroundColor: 'var(--color-sky)',
                          borderColor: '#6e99c2',
                          color: 'var(--color-charcoal)',
                        }}
                      >
                        <span>
                          {formatShortDate(item.stayDate)} ·{' '}
                          {formatAed(item.ownerAmount)}
                          {item.notes ? ` · ${item.notes}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemovePrepaidDate(item.stayDate)}
                          disabled={submitting}
                          aria-label={`Remove pre-paid date ${formatShortDate(item.stayDate)}`}
                          className="flex h-5 w-5 items-center justify-center rounded-full border-0 cursor-pointer"
                          style={{
                            backgroundColor: 'rgba(33, 37, 41, 0.14)',
                            color: 'var(--color-charcoal)',
                          }}
                        >
                          <X size={12} strokeWidth={2.4} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {showPrepaidForm && (
                  <div
                    className="rounded-[16px] border p-3 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      borderColor: 'var(--color-moss)',
                    }}
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <div className="min-w-0 space-y-1">
                        <label
                          htmlFor="prepaid-stay-date"
                          className="block text-[11px] font-semibold uppercase tracking-wide"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          Date
                        </label>
                        <input
                          id="prepaid-stay-date"
                          type="date"
                          value={prepaidDateInput}
                          onChange={(e) => handlePrepaidDateChange(e.target.value)}
                          className="ops-input ops-tabular min-h-[44px]"
                          disabled={submitting}
                        />
                      </div>

                      <div className="min-w-0 space-y-1">
                        <label
                          htmlFor="prepaid-owner-amount"
                          className="block text-[11px] font-semibold uppercase tracking-wide"
                          style={{ color: 'var(--color-graphite)' }}
                        >
                          Amount (AED)
                        </label>
                        <input
                          id="prepaid-owner-amount"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={prepaidAmountInput}
                          onChange={(e) => {
                            setPrepaidAmountInput(e.target.value);
                            setPrepaidAmountDirty(true);
                            setPrepaidAppliedDefault(null);
                            setPrepaidFormError(null);
                          }}
                          placeholder="0.00"
                          className="ops-input ops-tabular min-h-[44px]"
                          disabled={submitting}
                        />
                      </div>
                    </div>

                    {prepaidAppliedDefault && (
                      <div
                        className="rounded-[12px] border px-3 py-1.5 text-[12px] font-medium"
                        style={
                          prepaidAppliedDefault.isFallback
                            ? {
                                backgroundColor: 'var(--color-peach)',
                                borderColor: '#d9a66c',
                                color: 'var(--color-charcoal)',
                              }
                            : {
                                backgroundColor: 'var(--color-sage)',
                                borderColor: 'var(--color-moss)',
                                color: 'var(--color-forest-ink)',
                              }
                        }
                      >
                        {prepaidAppliedDefault.label}
                      </div>
                    )}

                    <input
                      type="text"
                      value={prepaidNoteInput}
                      onChange={(e) => setPrepaidNoteInput(e.target.value)}
                      placeholder="Optional note (e.g. NYE hold, Eid rate)..."
                      aria-label="Note for pre-paid date"
                      className="ops-input min-h-[42px] text-[14px]"
                      disabled={submitting}
                    />

                    {prepaidFormError && (
                      <p
                        role="alert"
                        className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                        style={{
                          backgroundColor: 'var(--color-terracotta)',
                          color: 'var(--color-deep-rust)',
                        }}
                      >
                        {prepaidFormError}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAddPrepaidDate}
                        disabled={submitting}
                        className="ops-btn-primary min-h-[42px] flex-1 text-[13px]"
                      >
                        Add Date
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPrepaidForm(false);
                          setPrepaidDateInput('');
                          setPrepaidAmountInput('');
                          setPrepaidAmountDirty(false);
                          setPrepaidAppliedDefault(null);
                          setPrepaidNoteInput('');
                          setPrepaidFormError(null);
                        }}
                        disabled={submitting}
                        className="ops-btn-secondary min-h-[42px] px-4 text-[13px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Search & Date Filter Block */}
              {pendingBookings.length > 0 && (
                <div className="space-y-2">
                  <div className="relative">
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
                      placeholder="Search ID, guest, or date (e.g. 15 Dec)..."
                      aria-label="Search unpaid bookings by ID, customer name, or date"
                      className="ops-input pl-11 pr-10"
                      style={{ borderRadius: 'var(--radius-search)' }}
                    />
                    {searchQuery.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-3 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full border-0 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--color-bone)',
                          color: 'var(--color-charcoal)',
                        }}
                      >
                        <X size={14} strokeWidth={2} />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Calendar
                        size={15}
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                        style={{ color: 'var(--color-graphite)' }}
                      />
                      <input
                        type="date"
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        aria-label="Filter by booking date"
                        className="ops-input ops-tabular min-h-[42px] py-2"
                        style={{ paddingLeft: '36px' }}
                      />
                    </div>

                    {selectedDate && (
                      <button
                        type="button"
                        onClick={() => setSelectedDate('')}
                        className="ops-pressable shrink-0 min-h-[42px] rounded-full border px-3 text-[12px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--color-white)',
                          borderColor: 'var(--color-moss)',
                          color: 'var(--color-charcoal)',
                        }}
                      >
                        Clear Date
                      </button>
                    )}

                    {selectedIds.length > 0 && (
                      <button
                        type="button"
                        aria-pressed={showSelectedOnly}
                        onClick={() => setShowSelectedOnly((prev) => !prev)}
                        className="ops-pressable ops-tabular shrink-0 min-h-[42px] rounded-full border px-3 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                        style={{
                          backgroundColor: showSelectedOnly
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-white)',
                          borderColor: showSelectedOnly
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-moss)',
                          color: showSelectedOnly
                            ? 'var(--color-bone)'
                            : 'var(--color-forest-ink)',
                        }}
                      >
                        Selected ({selectedIds.length})
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Unpaid Bookings List */}
              {pendingBookings.length === 0 ? (
                <div className="ops-card py-8 text-center space-y-1.5">
                  <p
                    className="text-[15px] font-semibold"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    No unpaid bookings right now
                  </p>
                  <p
                    className="text-[13px] leading-relaxed"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    You can save this payment as Unallocated Credit for future
                    bookings.
                  </p>
                </div>
              ) : filteredBookings.length === 0 ? (
                <div className="ops-card py-8 text-center space-y-3">
                  <div className="space-y-1">
                    <p
                      className="text-[15px] font-semibold"
                      style={{ color: 'var(--color-charcoal)' }}
                    >
                      No bookings match your search
                    </p>
                    <p
                      className="text-[13px]"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      Try searching another booking ID, guest name, or date.
                    </p>
                  </div>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ops-btn-secondary min-h-[42px] px-5 text-[13px]"
                    >
                      Clear Search
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredBookings.map((booking) => {
                    const checked = selectedSet.has(booking.id);
                    const draftVal = draftAmounts[booking.id] ?? '';
                    const appliedDefault = appliedDefaults[booking.id] ?? null;
                    const rowError = bookingErrors[booking.id];
                    const coveredAmount = booking.prepaid_covered_amount ?? 0;
                    const coveredDates = booking.prepaid_covered_dates ?? [];
                    const hasPartialPrepaid = coveredAmount > 0;
                    const enteredTodayNum =
                      draftVal.trim() !== '' &&
                      Number.isFinite(Number(draftVal)) &&
                      Number(draftVal) >= 0
                        ? roundCurrency(Number(draftVal))
                        : 0;

                    return (
                      <div
                        key={booking.id}
                        className="rounded-[20px] border p-3.5 space-y-3"
                        style={{
                          backgroundColor: checked
                            ? 'var(--color-sage)'
                            : 'var(--color-white)',
                          borderColor: checked
                            ? 'var(--color-forest-ink)'
                            : 'var(--color-moss)',
                        }}
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => toggleBooking(booking)}
                          disabled={submitting}
                          className="flex w-full items-start gap-3 border-0 bg-transparent p-0 text-left cursor-pointer"
                        >
                          <span
                            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border"
                            style={{
                              backgroundColor: checked
                                ? 'var(--color-forest-ink)'
                                : 'var(--color-white)',
                              borderColor: checked
                                ? 'var(--color-forest-ink)'
                                : 'var(--color-moss)',
                            }}
                            aria-hidden="true"
                          >
                            {checked && (
                              <Check
                                size={14}
                                strokeWidth={2.6}
                                style={{ color: 'var(--color-vivid-lime)' }}
                              />
                            )}
                          </span>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="ops-pill ops-tabular"
                                style={{
                                  backgroundColor: checked
                                    ? 'var(--color-white)'
                                    : 'var(--color-bone)',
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
                              {hasPartialPrepaid && (
                                <span className="ops-pill ops-pill--sky ops-tabular">
                                  Pre-Paid{' '}
                                  {coveredDates.map(formatShortDate).join(', ')}{' '}
                                  · {formatAed(coveredAmount)}
                                </span>
                              )}
                              {!checked && booking.owner_amount !== null && (
                                <span
                                  className="ops-pill ops-tabular"
                                  style={{
                                    backgroundColor: 'var(--color-peach)',
                                    color: 'var(--color-charcoal)',
                                  }}
                                >
                                  Current: {formatAed(booking.owner_amount)}
                                </span>
                              )}
                            </div>

                            <p
                              className="truncate text-[15px] font-semibold leading-snug"
                              style={{ color: 'var(--color-charcoal)' }}
                            >
                              {booking.guest_name}
                            </p>

                            <p
                              className="ops-tabular text-[12px]"
                              style={{ color: 'var(--color-graphite)' }}
                            >
                              {formatShortDate(booking.check_in_date)}
                              {booking.num_days > 0.5
                                ? ` → ${formatShortDate(booking.check_out_date)}`
                                : ''}
                              {' · '}
                              {formatDaysLabel(booking.num_days)}
                              {booking.status === 'cancelled'
                                ? ' · Retained: '
                                : ' · Customer: '}
                              {formatAed(
                                booking.status === 'cancelled'
                                  ? (booking.total_paid ??
                                      booking.customer_amount)
                                  : booking.customer_amount
                              )}
                            </p>
                          </div>
                        </button>

                        {checked && (
                          <div
                            className="border-t pt-2.5 space-y-1.5"
                            style={{ borderColor: 'rgba(7, 80, 63, 0.2)' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <label
                              htmlFor={`alloc-amount-${booking.id}`}
                              className="block text-[12px] font-semibold"
                              style={{ color: 'var(--color-forest-ink)' }}
                            >
                              {hasPartialPrepaid
                                ? 'Remaining Owner Amount Due Today'
                                : `Owner Amount for #${booking.booking_code}`}
                            </label>
                            <div className="relative">
                              <span
                                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[12px] font-semibold"
                                style={{ color: 'var(--color-graphite)' }}
                              >
                                AED
                              </span>
                              <input
                                id={`alloc-amount-${booking.id}`}
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                value={draftVal}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  handleAmountChange(booking.id, e.target.value)
                                }
                                placeholder="0.00"
                                aria-label={
                                  hasPartialPrepaid
                                    ? `Remaining owner amount due today for booking #${booking.booking_code}`
                                    : `Owner amount for booking #${booking.booking_code}`
                                }
                                className="ops-input ops-tabular pl-12"
                                disabled={submitting}
                              />
                            </div>
                            {appliedDefault && (
                              <div
                                className="rounded-[12px] border px-3 py-1.5 text-[12px] font-medium"
                                style={
                                  appliedDefault.isFallback
                                    ? {
                                        backgroundColor: 'var(--color-peach)',
                                        borderColor: '#d9a66c',
                                        color: 'var(--color-charcoal)',
                                      }
                                    : {
                                        backgroundColor: 'var(--color-white)',
                                        borderColor: 'var(--color-moss)',
                                        color: 'var(--color-forest-ink)',
                                      }
                                }
                              >
                                {appliedDefault.label}
                              </div>
                            )}
                            {hasPartialPrepaid && (
                              <p
                                className="ops-tabular text-[12px] font-medium"
                                style={{ color: 'var(--color-forest-ink)' }}
                              >
                                Total owner amount:{' '}
                                {formatAed(
                                  roundCurrency(coveredAmount + enteredTodayNum)
                                )}{' '}
                                ({formatAed(coveredAmount)} pre-paid +{' '}
                                {formatAed(enteredTodayNum)} today)
                              </p>
                            )}
                            {rowError && (
                              <p
                                role="alert"
                                className="rounded-[12px] px-3 py-1.5 text-[12px] font-medium"
                                style={{
                                  backgroundColor: 'var(--color-terracotta)',
                                  color: 'var(--color-deep-rust)',
                                }}
                              >
                                {rowError}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Sticky Footer */}
          <div
            className="shrink-0 border-t px-4 pt-3 space-y-2"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              paddingBottom: isKeyboardOpen
                ? '10px'
                : 'max(20px, var(--safe-bottom))',
            }}
          >
            <div className="mx-auto max-w-[430px] md:max-w-none md:px-2 space-y-2">
              {submitError && (
                <p
                  role="alert"
                  className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  {submitError}
                </p>
              )}

              {isOverAllocated ? (
                <p
                  role="alert"
                  className="ops-tabular rounded-[12px] px-3 py-2 text-[12px] font-medium"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  Allocated total exceeds available cash by{' '}
                  {formatAed(Math.abs(cashLeft))}. Reduce booking amounts or
                  increase the payment amount.
                </p>
              ) : cashLeft > 0 ? (
                <p
                  className="ops-tabular text-center text-[12px] font-medium"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  {formatAed(cashLeft)} will stay as unallocated credit with the
                  owner.
                </p>
              ) : (
                <p
                  className="ops-tabular text-center text-[12px] font-semibold"
                  style={{ color: 'var(--color-forest-ink)' }}
                >
                  Full available cash allocated (AED 0 left).
                </p>
              )}

              <button
                type="submit"
                disabled={
                  submitting ||
                  isOverAllocated ||
                  (totalAllocationCount === 0 && parsedPayment <= 0)
                }
                className="ops-btn-primary w-full"
              >
                {submitLabel}
              </button>
            </div>
          </div>
        </form>
      )}
    </FullScreenSheet>
  );
}
