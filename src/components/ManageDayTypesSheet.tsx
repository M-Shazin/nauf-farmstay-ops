import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  createCustomDayType,
  deleteCustomDayType,
  fetchDayTypeUsage,
  renameCustomDayType,
} from '../lib/dayTypes';
import { useToast } from '../lib/toast';
import { BottomSheet } from './ViewportSheet';
import type {
  DayTypeRecord,
  DayTypeUsage,
  DayTypesMutationEvent,
} from '../types/bookings';

interface ManageDayTypesSheetProps {
  dayTypes: DayTypeRecord[];
  onDayTypesChanged: (event: DayTypesMutationEvent) => Promise<void> | void;
  onClose: () => void;
}

function buildImpactSummary(usage: DayTypeUsage): string {
  const parts: string[] = [];
  if (usage.bookings_count > 0) {
    parts.push(
      `${usage.bookings_count} ${
        usage.bookings_count === 1 ? 'booking' : 'bookings'
      }`
    );
  }
  if (usage.special_days_count > 0) {
    parts.push(
      `${usage.special_days_count} saved special ${
        usage.special_days_count === 1 ? 'day' : 'days'
      }`
    );
  }
  return parts.join(' and ');
}

export function ManageDayTypesSheet({
  dayTypes,
  onDayTypesChanged,
  onClose,
}: ManageDayTypesSheetProps) {
  const toast = useToast();

  // Add Custom Day Type state
  const [newDayTypeName, setNewDayTypeName] = useState('');
  const [creatingType, setCreatingType] = useState(false);

  // Rename / Delete state
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [editingTypeName, setEditingTypeName] = useState('');
  const [mutatingTypeId, setMutatingTypeId] = useState<string | null>(null);

  // Inline Delete Confirmation + Impact state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteUsage, setDeleteUsage] = useState<DayTypeUsage | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  const usageRequestIdRef = useRef(0);

  const [error, setError] = useState<string | null>(null);

  const isBusy = creatingType || mutatingTypeId !== null;

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !isBusy) {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isBusy, onClose]);

  function clearDeleteConfirmation() {
    usageRequestIdRef.current += 1;
    setConfirmDeleteId(null);
    setDeleteUsage(null);
    setLoadingUsage(false);
    setUsageError(null);
  }

  async function handleStartDelete(dt: DayTypeRecord) {
    setError(null);
    setEditingTypeId(null);
    setEditingTypeName('');

    const requestId = ++usageRequestIdRef.current;
    setConfirmDeleteId(dt.id);
    setDeleteUsage(null);
    setUsageError(null);
    setLoadingUsage(true);

    try {
      const usage = await fetchDayTypeUsage(dt.id);
      if (usageRequestIdRef.current !== requestId) return;
      setDeleteUsage(usage);
    } catch (err) {
      if (usageRequestIdRef.current !== requestId) return;
      setUsageError(
        err instanceof Error
          ? err.message
          : 'Unable to check bookings using this day type.'
      );
    } finally {
      if (usageRequestIdRef.current === requestId) {
        setLoadingUsage(false);
      }
    }
  }

  async function handleCreateDayType(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const trimmed = newDayTypeName.trim();
    if (!trimmed) {
      setError('Enter a day type name.');
      return;
    }

    setCreatingType(true);
    try {
      const created = await createCustomDayType(trimmed);
      setNewDayTypeName('');
      await onDayTypesChanged({ type: 'created', dayType: created });
      toast.success(`Added day type "${created.name}"`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create day type.'
      );
    } finally {
      setCreatingType(false);
    }
  }

  async function handleSaveRename(id: string) {
    setError(null);
    const trimmed = editingTypeName.trim();
    if (!trimmed) {
      setError('Enter a day type name.');
      return;
    }

    setMutatingTypeId(id);
    try {
      const updated = await renameCustomDayType(id, trimmed);
      setEditingTypeId(null);
      setEditingTypeName('');
      await onDayTypesChanged({ type: 'renamed', dayType: updated });
      toast.success(`Renamed to "${updated.name}"`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to rename day type.'
      );
    } finally {
      setMutatingTypeId(null);
    }
  }

  async function handleConfirmDeleteDayType(dt: DayTypeRecord) {
    setError(null);
    setMutatingTypeId(dt.id);
    try {
      const res = await deleteCustomDayType(dt.id);
      clearDeleteConfirmation();
      await onDayTypesChanged({
        type: 'deleted',
        dayTypeId: dt.id,
        bookingsReset: res.bookings_reset,
        specialDaysDeleted: res.special_days_deleted,
      });

      if (res.bookings_reset > 0) {
        toast.success(
          `Deleted "${dt.name}" · ${res.bookings_reset} ${
            res.bookings_reset === 1 ? 'booking' : 'bookings'
          } reset to Automatic`
        );
      } else {
        toast.success(`Deleted "${dt.name}"`);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete day type.'
      );
    } finally {
      setMutatingTypeId(null);
    }
  }

  return (
    <BottomSheet
      zIndex={60}
      onBackdropClick={() => {
        if (!isBusy) onClose();
      }}
      sheetBackgroundColor="var(--color-bone)"
    >
      {({ isKeyboardOpen, isDesktop }) => (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-day-types-title"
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
              id="manage-day-types-title"
              className="ops-screen-title"
              style={{ fontSize: '24px' }}
            >
              Edit Day Types
            </h2>
            <p
              className="text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Fri/Sat default to Holiday · Sun–Thu to Working Day
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close day types editor"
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

        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4"
          style={{
            paddingBottom: isKeyboardOpen
              ? '16px'
              : 'max(24px, var(--safe-bottom))',
          }}
        >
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

          {/* Day Types List + Add Form */}
          <div className="ops-card space-y-3">
            <h3
              className="text-[13px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Day Types
            </h3>

            <div className="divide-y" style={{ borderColor: 'var(--color-moss)' }}>
              {dayTypes.map((dt) => {
                const isEditing = editingTypeId === dt.id;
                const isConfirmingDelete = confirmDeleteId === dt.id;
                const isRowBusy = mutatingTypeId === dt.id;
                const hasImpact =
                  deleteUsage !== null &&
                  (deleteUsage.bookings_count > 0 ||
                    deleteUsage.special_days_count > 0);
                const impactSummary = deleteUsage
                  ? buildImpactSummary(deleteUsage)
                  : '';

                return (
                  <div
                    key={dt.id}
                    className="py-2.5 first:pt-0 last:pb-0 space-y-2.5"
                    style={{ borderColor: 'var(--color-moss)' }}
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingTypeName}
                          onChange={(e) => setEditingTypeName(e.target.value)}
                          aria-label={`Rename ${dt.name}`}
                          className="ops-input flex-1"
                          disabled={isRowBusy}
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename(dt.id)}
                          disabled={isRowBusy}
                          aria-label="Save day type name"
                          className="ops-btn-primary px-3.5 text-[13px]"
                        >
                          <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTypeId(null);
                            setEditingTypeName('');
                          }}
                          disabled={isRowBusy}
                          aria-label="Cancel rename"
                          className="ops-btn-secondary px-3 text-[13px]"
                        >
                          <X size={15} strokeWidth={2} aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="truncate text-[14px] font-semibold"
                            style={{ color: 'var(--color-charcoal)' }}
                          >
                            {dt.name}
                          </span>
                          {dt.is_system ? (
                            <span
                              className="ops-pill shrink-0"
                              style={{
                                backgroundColor: 'var(--color-bone)',
                                border: '1px solid var(--color-moss)',
                                color: 'var(--color-graphite)',
                              }}
                            >
                              Automatic
                            </span>
                          ) : (
                            <span className="ops-pill ops-pill--sky shrink-0">
                              Custom
                            </span>
                          )}
                        </div>

                        {!dt.is_system && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setError(null);
                                clearDeleteConfirmation();
                                setEditingTypeId(dt.id);
                                setEditingTypeName(dt.name);
                              }}
                              disabled={isBusy}
                              aria-label={`Rename ${dt.name}`}
                              className="flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--color-bone)',
                                borderColor: 'var(--color-moss)',
                                color: 'var(--color-charcoal)',
                              }}
                            >
                              <Pencil size={14} strokeWidth={2} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStartDelete(dt)}
                              disabled={isBusy}
                              aria-label={`Delete ${dt.name}`}
                              className="flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--color-terracotta)',
                                borderColor: 'var(--color-moss)',
                                color: 'var(--color-deep-rust)',
                              }}
                            >
                              <Trash2 size={14} strokeWidth={2} />
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {isConfirmingDelete && !isEditing && (
                      <div
                        role="region"
                        aria-label={`Confirm deletion of ${dt.name}`}
                        className="rounded-[16px] border p-3 space-y-2.5"
                        style={{
                          backgroundColor: hasImpact
                            ? 'var(--color-terracotta)'
                            : 'var(--color-bone)',
                          borderColor: 'var(--color-moss)',
                          color: hasImpact
                            ? 'var(--color-deep-rust)'
                            : 'var(--color-charcoal)',
                        }}
                      >
                        {loadingUsage ? (
                          <p className="text-[12px] font-medium">
                            Checking bookings using &ldquo;{dt.name}&rdquo;...
                          </p>
                        ) : usageError ? (
                          <p
                            className="text-[12px] font-medium"
                            style={{ color: 'var(--color-deep-rust)' }}
                          >
                            {usageError}
                          </p>
                        ) : hasImpact ? (
                          <p className="text-[12px] font-semibold leading-snug">
                            Delete &ldquo;{dt.name}&rdquo;? {impactSummary} will
                            reset to Automatic (Fri/Sat Holiday, Sun–Thu Working
                            Day).
                          </p>
                        ) : (
                          <p className="text-[12px] font-medium leading-snug">
                            Delete &ldquo;{dt.name}&rdquo;? No bookings currently
                            use this day type.
                          </p>
                        )}

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={clearDeleteConfirmation}
                            disabled={isRowBusy}
                            className="ops-btn-secondary px-3.5 min-h-[38px] text-[12px]"
                          >
                            Cancel
                          </button>

                          {usageError ? (
                            <button
                              type="button"
                              onClick={() => void handleStartDelete(dt)}
                              disabled={isRowBusy}
                              className="ops-btn-primary px-3.5 min-h-[38px] text-[12px]"
                            >
                              Retry
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleConfirmDeleteDayType(dt)}
                              disabled={loadingUsage || isRowBusy}
                              className="inline-flex items-center justify-center rounded-full border-0 px-3.5 min-h-[38px] text-[12px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              style={{
                                backgroundColor: 'var(--color-deep-rust)',
                                color: 'var(--color-white)',
                              }}
                            >
                              {isRowBusy ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleCreateDayType}
              className="pt-2 border-t space-y-2"
              style={{ borderColor: 'var(--color-moss)' }}
              noValidate
            >
              <label
                htmlFor="manage-new-day-type"
                className="block text-[12px] font-semibold"
                style={{ color: 'var(--color-graphite)' }}
              >
                Add Custom Day Type
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="manage-new-day-type"
                  type="text"
                  value={newDayTypeName}
                  onChange={(e) => setNewDayTypeName(e.target.value)}
                  placeholder="e.g. UAE National Day"
                  className="ops-input flex-1"
                  disabled={isBusy}
                />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="ops-btn-primary shrink-0 px-4 text-[13px]"
                >
                  <Plus
                    size={16}
                    strokeWidth={2.2}
                    style={{ color: 'var(--color-vivid-lime)' }}
                    aria-hidden="true"
                  />
                  {creatingType ? 'Adding...' : 'Add'}
                </button>
              </div>
            </form>
          </div>
        </div>
        </div>
      )}
    </BottomSheet>
  );
}
