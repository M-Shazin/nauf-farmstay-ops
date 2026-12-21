import { useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  X,
} from 'lucide-react';
import type { BookingSortBy } from '../types/bookings';
import { BottomSheet } from './ViewportSheet';

type SortDirection = 'desc' | 'asc';
type SortFieldId =
  | 'check_in'
  | 'booking_code'
  | 'amount'
  | 'pending_balance'
  | 'upcoming';

interface BookingsSortSheetProps {
  value: BookingSortBy;
  onSelect: (sortBy: BookingSortBy) => void;
  onClose: () => void;
}

function parseSortValue(sortBy: BookingSortBy): {
  field: SortFieldId;
  direction: SortDirection;
} {
  switch (sortBy) {
    case 'check_in_asc':
      return { field: 'check_in', direction: 'asc' };
    case 'check_in_desc':
      return { field: 'check_in', direction: 'desc' };
    case 'booking_code_asc':
      return { field: 'booking_code', direction: 'asc' };
    case 'booking_code_desc':
      return { field: 'booking_code', direction: 'desc' };
    case 'amount_asc':
      return { field: 'amount', direction: 'asc' };
    case 'amount_desc':
      return { field: 'amount', direction: 'desc' };
    case 'pending_balance_asc':
      return { field: 'pending_balance', direction: 'asc' };
    case 'pending_balance_desc':
      return { field: 'pending_balance', direction: 'desc' };
    case 'upcoming':
      return { field: 'upcoming', direction: 'desc' };
  }
}

function composeSortValue(
  field: SortFieldId,
  direction: SortDirection
): BookingSortBy {
  if (field === 'upcoming') return 'upcoming';
  return `${field}_${direction}` as BookingSortBy;
}

const SORT_FIELDS: Array<{
  id: SortFieldId;
  label: string;
  descHint: string;
  ascHint: string;
  directional: boolean;
}> = [
  {
    id: 'check_in',
    label: 'Check-in Date',
    descHint: 'Newest first',
    ascHint: 'Oldest first',
    directional: true,
  },
  {
    id: 'booking_code',
    label: 'Booking #',
    descHint: 'Highest number first',
    ascHint: 'Lowest number first',
    directional: true,
  },
  {
    id: 'amount',
    label: 'Customer Amount',
    descHint: 'Highest amount first',
    ascHint: 'Lowest amount first',
    directional: true,
  },
  {
    id: 'pending_balance',
    label: 'Pending Balance',
    descHint: 'Highest balance first',
    ascHint: 'Lowest balance first',
    directional: true,
  },
  {
    id: 'upcoming',
    label: 'Upcoming Soonest',
    descHint: 'Today & upcoming stays first',
    ascHint: 'Today & upcoming stays first',
    directional: false,
  },
];

export function BookingsSortSheet({
  value,
  onSelect,
  onClose,
}: BookingsSortSheetProps) {
  const parsed = parseSortValue(value);
  const [direction, setDirection] = useState<SortDirection>(parsed.direction);

  function handleDirectionChange(nextDirection: SortDirection) {
    setDirection(nextDirection);
    if (parsed.field !== 'upcoming') {
      onSelect(composeSortValue(parsed.field, nextDirection));
    }
  }

  function handleFieldClick(fieldId: SortFieldId) {
    onSelect(composeSortValue(fieldId, direction));
    onClose();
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
          aria-labelledby="bookings-sort-title"
          className={`${
            isDesktop ? 'ops-animate-modal-in' : 'ops-animate-sheet-up'
          } pointer-events-auto w-full max-w-[430px] md:max-w-[460px] max-h-full overflow-y-auto overscroll-contain rounded-t-[20px] md:rounded-[20px] border-t md:border px-4 md:px-6 pt-4 md:pt-5 space-y-4`}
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
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2
                id="bookings-sort-title"
                className="text-[18px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Sort Bookings
              </h2>
              <p
                className="text-[12px] font-medium"
                style={{ color: 'var(--color-graphite)' }}
              >
                Pick order direction and sort field
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close sort options"
              className="flex h-10 w-10 items-center justify-center rounded-full border cursor-pointer"
              style={{
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
                color: 'var(--color-charcoal)',
              }}
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>

          {/* Direction Toggle: High to Low | Low to High */}
          <div className="space-y-1.5">
            <span
              className="block text-[12px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Order
            </span>
            <div
              role="group"
              aria-label="Sort direction"
              className="relative grid grid-cols-2 gap-1 rounded-full border p-1"
              style={{
                borderRadius: 'var(--radius-pill)',
                backgroundColor: 'var(--color-bone)',
                borderColor: 'var(--color-moss)',
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  width: 'calc(50% - 4px)',
                  borderRadius: 'var(--radius-pill)',
                  backgroundColor: 'var(--color-forest-ink)',
                  transform:
                    direction === 'asc' ? 'translateX(100%)' : 'translateX(0)',
                }}
              />
              {(
                [
                  {
                    id: 'desc',
                    label: 'High to Low',
                    Icon: ArrowDownWideNarrow,
                  },
                  {
                    id: 'asc',
                    label: 'Low to High',
                    Icon: ArrowUpNarrowWide,
                  },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = direction === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleDirectionChange(id)}
                    className="relative z-10 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border-0 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors duration-150"
                    style={{
                      color: active
                        ? 'var(--color-bone)'
                        : 'var(--color-graphite)',
                    }}
                  >
                    <Icon
                      size={15}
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
          </div>

          {/* Sort By Field List */}
          <div className="space-y-1.5">
            <span
              className="block text-[12px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              Sort By
            </span>
            <div
              className="space-y-1.5"
              role="radiogroup"
              aria-label="Sort field"
            >
              {SORT_FIELDS.map((field) => {
                const active = parsed.field === field.id;
                const hint = field.directional
                  ? direction === 'desc'
                    ? field.descHint
                    : field.ascHint
                  : field.descHint;

                return (
                  <button
                    key={field.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleFieldClick(field.id)}
                    className="ops-pressable flex w-full min-h-[52px] items-center justify-between gap-3 rounded-[16px] border px-4 py-2.5 text-left cursor-pointer"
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
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold leading-snug">
                        {field.label}
                      </div>
                      <div
                        className="text-[12px] font-medium leading-snug"
                        style={{
                          color: active
                            ? 'var(--color-bone)'
                            : 'var(--color-graphite)',
                          opacity: active ? 0.8 : 1,
                        }}
                      >
                        {hint}
                      </div>
                    </div>

                    {active && (
                      <Check
                        size={17}
                        strokeWidth={2.5}
                        className="shrink-0"
                        style={{ color: 'var(--color-vivid-lime)' }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
