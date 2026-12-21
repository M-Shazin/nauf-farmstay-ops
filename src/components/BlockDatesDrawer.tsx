import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Ban, X } from 'lucide-react';
import {
  evaluateCandidateBlock,
  formatTime12h,
} from '../lib/availability';
import { createPropertyBlock } from '../lib/bookings';
import { formatShortDate } from '../lib/format';
import { BottomSheet } from './ViewportSheet';
import type {
  PropertyBlockRecord,
  PropertyBookingSlot,
} from '../types/bookings';

interface BlockDatesDrawerProps {
  propertyId: string;
  propertyName: string;
  propertyCode: string | null;
  initialDate: string;
  initialRangeMode?: boolean;
  currentUserId: string;
  propertyBookings: PropertyBookingSlot[];
  propertyBlocks: PropertyBlockRecord[];
  onBlocked: (created: PropertyBlockRecord) => void;
  onClose: () => void;
}

const REASON_PRESETS = [
  'Maintenance',
  'Owner Use',
  'Deep Cleaning',
  'Renovation',
] as const;

export function BlockDatesDrawer({
  propertyId,
  propertyName,
  propertyCode,
  initialDate,
  initialRangeMode = false,
  currentUserId,
  propertyBookings,
  propertyBlocks,
  onBlocked,
  onClose,
}: BlockDatesDrawerProps) {
  const [isRange, setIsRange] = useState(initialRangeMode);
  const [startDate, setStartDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialDate);
  const [isFullDay, setIsFullDay] = useState(true);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('14:00');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const effectiveEndDate = isRange ? endDate : startDate;

  const evaluation = useMemo(
    () =>
      evaluateCandidateBlock({
        startDate,
        endDate: effectiveEndDate,
        isFullDay,
        startTime,
        endTime,
        propertyBookings,
        propertyBlocks,
      }),
    [
      startDate,
      effectiveEndDate,
      isFullDay,
      startTime,
      endTime,
      propertyBookings,
      propertyBlocks,
    ]
  );

  const hasConflict =
    evaluation.bookingConflicts.length > 0 ||
    evaluation.blockConflicts.length > 0;

  function handleStartDateChange(nextStart: string) {
    setStartDate(nextStart);
    setError(null);
    if (!isRange || !endDate || nextStart > endDate) {
      setEndDate(nextStart);
    }
  }

  function handleToggleRange(nextRange: boolean) {
    setIsRange(nextRange);
    setError(null);
    if (!nextRange) {
      setEndDate(startDate);
    } else if (!endDate || endDate < startDate) {
      setEndDate(startDate);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!startDate) {
      setError('Select a date to block.');
      return;
    }
    if (!evaluation.isValidWindow) {
      setError(
        isFullDay
          ? 'End date must be on or after start date.'
          : 'End date & time must be later than start date & time.'
      );
      return;
    }
    if (hasConflict) {
      setError('Cannot block dates that overlap an active booking or block.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createPropertyBlock({
        propertyId,
        startDate,
        endDate: effectiveEndDate,
        isFullDay,
        startTime,
        endTime,
        reason,
        createdBy: currentUserId,
      });
      onBlocked(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to block dates.');
    } finally {
      setSubmitting(false);
    }
  }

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
          aria-labelledby="block-dates-title"
          className={`${
            isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
          } pointer-events-auto w-full max-w-[430px] md:max-w-[500px] max-h-full overflow-y-auto overscroll-contain rounded-t-[20px] md:rounded-[20px] border-t md:border px-4 md:px-6 pt-4 md:pt-5`}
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
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="block-dates-title"
              className="text-[18px] font-semibold"
              style={{ color: 'var(--color-charcoal)' }}
            >
              Block Dates
            </h2>
            <p
              className="truncate text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              {propertyName}
              {propertyCode ? ` (${propertyCode})` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close block dates drawer"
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

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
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

          {/* Single Date vs Date Range Switcher */}
          <div className="space-y-2">
            <span
              className="block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Dates to Block
            </span>
            <div
              className="relative grid grid-cols-2 gap-1 rounded-full border p-1"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  width: 'calc(50% - 4px)',
                  backgroundColor: 'var(--color-forest-ink)',
                  transform: isRange ? 'translateX(100%)' : 'translateX(0)',
                }}
              />
              <button
                type="button"
                onClick={() => handleToggleRange(false)}
                className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                style={{
                  color: !isRange
                    ? 'var(--color-bone)'
                    : 'var(--color-graphite)',
                }}
              >
                Single Date
              </button>
              <button
                type="button"
                onClick={() => handleToggleRange(true)}
                className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                style={{
                  color: isRange
                    ? 'var(--color-bone)'
                    : 'var(--color-graphite)',
                }}
              >
                Date Range
              </button>
            </div>

            {isRange ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label
                    htmlFor="block-start-date"
                    className="mb-1 block text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    From
                  </label>
                  <input
                    id="block-start-date"
                    type="date"
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className="ops-input ops-tabular"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="block-end-date"
                    className="mb-1 block text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    To (inclusive)
                  </label>
                  <input
                    id="block-end-date"
                    type="date"
                    min={startDate || undefined}
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setError(null);
                    }}
                    className="ops-input ops-tabular"
                    required
                  />
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="block-single-date"
                  className="mb-1 block text-[12px] font-semibold"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Date
                </label>
                <input
                  id="block-single-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  className="ops-input ops-tabular"
                  required
                />
              </div>
            )}
          </div>

          {/* Full Stay-Day vs Custom Time */}
          <div className="space-y-2">
            <span
              className="block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Time Window
            </span>
            <div
              className="relative grid grid-cols-2 gap-1 rounded-full border p-1"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  width: 'calc(50% - 4px)',
                  backgroundColor: 'var(--color-forest-ink)',
                  transform: !isFullDay ? 'translateX(100%)' : 'translateX(0)',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setIsFullDay(true);
                  setError(null);
                }}
                className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                style={{
                  color: isFullDay
                    ? 'var(--color-bone)'
                    : 'var(--color-graphite)',
                }}
              >
                Full Stay-Day
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsFullDay(false);
                  setError(null);
                }}
                className="relative z-10 min-h-[40px] rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                style={{
                  color: !isFullDay
                    ? 'var(--color-bone)'
                    : 'var(--color-graphite)',
                }}
              >
                Custom Time
              </button>
            </div>

            {isFullDay ? (
              <p
                className="text-[12px] leading-snug"
                style={{ color: 'var(--color-graphite)' }}
              >
                Blocks from 12:00 PM on start date until 12:00 PM the day after
                end date (previous guest&apos;s noon checkout stays available).
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0">
                  <label
                    htmlFor="block-start-time"
                    className="mb-1 block text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    Start Time
                  </label>
                  <input
                    id="block-start-time"
                    type="time"
                    value={startTime}
                    onChange={(e) => {
                      setStartTime(e.target.value);
                      setError(null);
                    }}
                    className="ops-input ops-tabular"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="block-end-time"
                    className="mb-1 block text-[12px] font-semibold"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    End Time
                  </label>
                  <input
                    id="block-end-time"
                    type="time"
                    value={endTime}
                    onChange={(e) => {
                      setEndTime(e.target.value);
                      setError(null);
                    }}
                    className="ops-input ops-tabular"
                    required
                  />
                </div>
              </div>
            )}

            {!evaluation.isValidWindow && startDate && (
              <p
                role="alert"
                className="rounded-[12px] px-3 py-2 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--color-terracotta)',
                  color: 'var(--color-deep-rust)',
                }}
              >
                {isFullDay
                  ? 'End date must be on or after start date.'
                  : 'End date & time must be after start date & time.'}
              </p>
            )}
          </div>

          {/* Note / Reason */}
          <div className="space-y-2">
            <label
              htmlFor="block-reason"
              className="block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Note / Reason (optional)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {REASON_PRESETS.map((preset) => {
                const active = reason.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(active ? '' : preset)}
                    className="rounded-full border px-3 py-1 text-[12px] font-semibold cursor-pointer"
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
                    {preset}
                  </button>
                );
              })}
            </div>
            <input
              id="block-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Pool repair, AC service, owner stay..."
              className="ops-input"
            />
          </div>

          {/* Live Conflict Warnings */}
          <div
            className="ops-collapse"
            data-open={hasConflict}
            aria-hidden={!hasConflict}
          >
            <div>
              {hasConflict && (
                <div
                  role="alert"
                  className="rounded-[16px] px-3.5 py-3 space-y-1.5 text-[12px]"
                  style={{
                    backgroundColor: 'var(--color-terracotta)',
                    color: 'var(--color-deep-rust)',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      size={16}
                      strokeWidth={2.2}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold">
                        Cannot block — overlaps existing schedule
                      </p>
                      {evaluation.bookingConflicts.map((b) => (
                        <p key={b.id} className="ops-tabular leading-snug">
                          Active booking <strong>#{b.booking_code}</strong> ({b.guest_name}
                          ): {formatShortDate(b.check_in_date)}{' '}
                          {formatTime12h(b.check_in_time)} →{' '}
                          {formatShortDate(b.check_out_date)}{' '}
                          {formatTime12h(b.check_out_time)}. Cancel or move it first.
                        </p>
                      ))}
                      {evaluation.blockConflicts.map((blk) => (
                        <p key={blk.id} className="ops-tabular leading-snug">
                          Already blocked {formatShortDate(blk.start_date)}
                          {blk.end_date !== blk.start_date
                            ? ` → ${formatShortDate(blk.end_date)}`
                            : ''}
                          {blk.reason ? ` (${blk.reason})` : ''}.
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={submitting || !evaluation.isValidWindow || hasConflict}
            className="ops-btn-primary w-full"
          >
            <Ban
              size={16}
              strokeWidth={2.2}
              style={{ color: 'var(--color-vivid-lime)' }}
              aria-hidden="true"
            />
            {submitting
              ? 'Blocking...'
              : isRange && effectiveEndDate !== startDate
                ? 'Block Date Range'
                : 'Block Date'}
          </button>
        </form>
        </div>
      )}
    </BottomSheet>
  );
}
