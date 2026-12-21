import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { FINAL_AMOUNT_MEDIUMS } from '../lib/constants';
import { bulkUpdateBookings } from '../lib/dayTypes';
import { formatShortDate } from '../lib/format';
import { useToast } from '../lib/toast';
import type {
  BookingListItem,
  BulkDayTypeMode,
  BulkUpdateBookingsResult,
  DayTypeRecord,
  DayTypesMutationEvent,
} from '../types/bookings';
import { ManageDayTypesSheet } from './ManageDayTypesSheet';
import { OpsSelect } from './OpsSelect';
import { BottomSheet } from './ViewportSheet';

interface BulkEditBookingsSheetProps {
  selectedBookings: BookingListItem[];
  dayTypes: DayTypeRecord[];
  onDayTypesChanged: (event: DayTypesMutationEvent) => Promise<void> | void;
  onApplied: (result: BulkUpdateBookingsResult) => Promise<void> | void;
  onClose: () => void;
}

export function BulkEditBookingsSheet({
  selectedBookings,
  dayTypes,
  onDayTypesChanged,
  onApplied,
  onClose,
}: BulkEditBookingsSheetProps) {
  const toast = useToast();

  const [dayTypeMode, setDayTypeMode] = useState<BulkDayTypeMode>('unchanged');
  const [selectedDayTypeId, setSelectedDayTypeId] = useState<string>('');
  const [saveSpecialDays, setSaveSpecialDays] = useState<boolean>(true);
  const [finalAmountMedium, setFinalAmountMedium] = useState<string>('');

  const [showManageDayTypes, setShowManageDayTypes] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting && !showManageDayTypes) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting, showManageDayTypes]);

  const distinctCheckInDates = useMemo(() => {
    const unique = new Set<string>();
    for (const b of selectedBookings) {
      if (b.check_in_date) {
        unique.add(b.check_in_date);
      }
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [selectedBookings]);

  const hasAnyChange =
    dayTypeMode !== 'unchanged' || finalAmountMedium.trim().length > 0;

  async function handleDayTypesChanged(event: DayTypesMutationEvent) {
    if (event.type === 'created') {
      setDayTypeMode('set');
      setSelectedDayTypeId(event.dayType.id);
    } else if (
      event.type === 'deleted' &&
      selectedDayTypeId === event.dayTypeId
    ) {
      setDayTypeMode('unchanged');
      setSelectedDayTypeId('');
    }
    await onDayTypesChanged(event);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!hasAnyChange) {
      setError('Choose a Day Type or Final Amount Medium change to apply.');
      return;
    }
    if (dayTypeMode === 'set' && !selectedDayTypeId) {
      setError('Select a Day Type to apply.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await bulkUpdateBookings({
        bookingIds: selectedBookings.map((b) => b.id),
        dayTypeMode,
        dayTypeId: dayTypeMode === 'set' ? selectedDayTypeId : null,
        saveSpecialDays: dayTypeMode === 'set' ? saveSpecialDays : false,
        finalAmountMedium: finalAmountMedium || null,
      });

      const summaryParts = [
        `Updated ${result.updated_count} ${
          result.updated_count === 1 ? 'booking' : 'bookings'
        }`,
      ];
      if (result.special_days_saved > 0) {
        summaryParts.push(
          `Saved ${result.special_days_saved} special ${
            result.special_days_saved === 1 ? 'day' : 'days'
          }`
        );
      }
      toast.success(summaryParts.join(' · '));

      await onApplied(result);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to apply bulk changes.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <BottomSheet
        zIndex={50}
        onBackdropClick={() => {
          if (!submitting && !showManageDayTypes) onClose();
        }}
        sheetBackgroundColor="var(--color-white)"
      >
        {({ isKeyboardOpen, isDesktop }) => (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-edit-title"
            className={`${
              isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
            } pointer-events-auto flex w-full max-w-[430px] md:max-w-[540px] max-h-full md:max-h-[85dvh] flex-col rounded-t-[20px] md:rounded-[20px] border-t md:border overflow-hidden`}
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
              id="bulk-edit-title"
              className="ops-screen-title"
              style={{ fontSize: '24px' }}
            >
              Bulk Edit
            </h2>
            <p
              className="ops-tabular text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              {selectedBookings.length}{' '}
              {selectedBookings.length === 1 ? 'booking' : 'bookings'} selected
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close bulk edit"
            className="flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 min-h-0 flex-col overflow-hidden"
          noValidate
        >
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-3.5">
            {error && (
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
            )}

            {/* Selected Check-in Dates Summary */}
            <div className="ops-card space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[12px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Check-in Dates Covered
                </span>
                <span
                  className="ops-tabular text-[12px] font-semibold"
                  style={{ color: 'var(--color-forest-ink)' }}
                >
                  {distinctCheckInDates.length}{' '}
                  {distinctCheckInDates.length === 1 ? 'date' : 'dates'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {distinctCheckInDates.map((isoDate) => (
                  <span
                    key={isoDate}
                    className="ops-pill ops-tabular"
                    style={{
                      backgroundColor: 'var(--color-bone)',
                      border: '1px solid var(--color-moss)',
                      color: 'var(--color-charcoal)',
                    }}
                  >
                    {formatShortDate(isoDate)}
                  </span>
                ))}
              </div>
            </div>

            {/* Day Type Section */}
            <div className="ops-card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[13px] font-semibold"
                  style={{ color: 'var(--color-charcoal)' }}
                >
                  Day Type
                </span>
                <button
                  type="button"
                  onClick={() => setShowManageDayTypes(true)}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor: 'var(--color-moss)',
                    color: 'var(--color-forest-ink)',
                  }}
                >
                  <Pencil size={11} strokeWidth={2.2} aria-hidden="true" />
                  Edit Day Types
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDayTypeMode('unchanged');
                    setSelectedDayTypeId('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor:
                      dayTypeMode === 'unchanged'
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-bone)',
                    borderColor:
                      dayTypeMode === 'unchanged'
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-moss)',
                    color:
                      dayTypeMode === 'unchanged'
                        ? 'var(--color-bone)'
                        : 'var(--color-charcoal)',
                  }}
                >
                  {dayTypeMode === 'unchanged' && (
                    <Check
                      size={13}
                      strokeWidth={2.5}
                      style={{ color: 'var(--color-vivid-lime)' }}
                      aria-hidden="true"
                    />
                  )}
                  Keep unchanged
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDayTypeMode('reset_auto');
                    setSelectedDayTypeId('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor:
                      dayTypeMode === 'reset_auto'
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-bone)',
                    borderColor:
                      dayTypeMode === 'reset_auto'
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-moss)',
                    color:
                      dayTypeMode === 'reset_auto'
                        ? 'var(--color-bone)'
                        : 'var(--color-charcoal)',
                  }}
                >
                  {dayTypeMode === 'reset_auto' && (
                    <Check
                      size={13}
                      strokeWidth={2.5}
                      style={{ color: 'var(--color-vivid-lime)' }}
                      aria-hidden="true"
                    />
                  )}
                  Reset to Automatic
                </button>

                {dayTypes.map((dt) => {
                  const active =
                    dayTypeMode === 'set' && selectedDayTypeId === dt.id;
                  return (
                    <button
                      key={dt.id}
                      type="button"
                      onClick={() => {
                        setDayTypeMode('set');
                        setSelectedDayTypeId(dt.id);
                      }}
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

              {dayTypeMode === 'set' && (
                <label
                  className="flex items-start gap-2.5 rounded-[16px] border p-3 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--color-sage)',
                    borderColor: 'var(--color-moss)',
                    color: 'var(--color-forest-ink)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={saveSpecialDays}
                    onChange={(e) => setSaveSpecialDays(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#07503f]"
                  />
                  <span className="text-[12px] font-semibold leading-snug">
                    Also save these check-in dates as Special Days (future
                    bookings on these dates get this day type automatically)
                  </span>
                </label>
              )}
            </div>

            {/* Final Amount Medium Section */}
            <div className="ops-card space-y-2.5">
              <label
                htmlFor="bulk-final-medium"
                className="block text-[13px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Final Amount Medium
              </label>
              <OpsSelect
                id="bulk-final-medium"
                value={finalAmountMedium}
                onChange={setFinalAmountMedium}
                ariaLabel="Final Amount Medium"
                disabled={submitting}
                options={[
                  { value: '', label: 'Keep unchanged' },
                  ...FINAL_AMOUNT_MEDIUMS.map((medium) => ({
                    value: medium,
                    label: medium,
                  })),
                ]}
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
              onClick={onClose}
              disabled={submitting}
              className="ops-btn-secondary px-5 text-[14px]"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={submitting || !hasAnyChange}
              className="ops-btn-primary ops-tabular flex-1 text-[14px]"
            >
              {submitting
                ? 'Updating...'
                : `Apply to ${selectedBookings.length}`}
            </button>
          </div>
        </form>
          </div>
        )}
      </BottomSheet>

      {showManageDayTypes && (
        <ManageDayTypesSheet
          dayTypes={dayTypes}
          onDayTypesChanged={handleDayTypesChanged}
          onClose={() => setShowManageDayTypes(false)}
        />
      )}
    </>
  );
}
