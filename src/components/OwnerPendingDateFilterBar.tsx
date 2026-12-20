import { useId } from 'react';
import {
  DEFAULT_OWNER_PENDING_FILTER,
  getOwnerDatePresetRange,
  hasActiveOwnerPendingFilter,
  type OwnerPendingDateFilterState,
} from '../lib/ownerCalendar';

interface OwnerPendingDateFilterBarProps {
  filter: OwnerPendingDateFilterState;
  onChange: (next: OwnerPendingDateFilterState) => void;
  totalCount: number;
  filteredCount: number;
}

export function OwnerPendingDateFilterBar({
  filter,
  onChange,
  totalCount,
  filteredCount,
}: OwnerPendingDateFilterBarProps) {
  const fromInputId = useId();
  const toInputId = useId();
  const hasActiveFilter = hasActiveOwnerPendingFilter(filter);

  function handlePresetClick(preset: 'all' | 'this_month' | 'last_month' | 'custom') {
    if (preset === 'all') {
      onChange({
        ...filter,
        preset: 'all',
        dateFrom: '',
        dateTo: '',
      });
      return;
    }

    if (preset === 'this_month' || preset === 'last_month') {
      const range = getOwnerDatePresetRange(preset);
      onChange({
        ...filter,
        preset,
        dateFrom: range.from,
        dateTo: range.to,
      });
      return;
    }

    onChange({
      ...filter,
      preset: 'custom',
    });
  }

  return (
    <div
      className="rounded-[16px] border p-3 space-y-2.5"
      style={{
        backgroundColor: 'var(--color-white)',
        borderColor: 'var(--color-moss)',
      }}
    >
      {/* Preset Filter Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
            { id: 'custom', label: 'Custom' },
          ] as const
        ).map((item) => {
          const active = filter.preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => handlePresetClick(item.id)}
              className="ops-pressable min-h-[34px] rounded-full border px-3 py-1 text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor: active
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-bone)',
                borderColor: active
                  ? 'var(--color-forest-ink)'
                  : 'var(--color-moss)',
                color: active
                  ? 'var(--color-bone)'
                  : 'var(--color-graphite)',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Custom Date Range Inputs */}
      {filter.preset === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor={fromInputId}
              className="block text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              From
            </label>
            <input
              id={fromInputId}
              type="date"
              value={filter.dateFrom}
              onChange={(e) =>
                onChange({
                  ...filter,
                  preset: 'custom',
                  dateFrom: e.target.value,
                })
              }
              className="ops-input ops-tabular"
            />
          </div>

          <div className="min-w-0 space-y-1">
            <label
              htmlFor={toInputId}
              className="block text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--color-graphite)' }}
            >
              To
            </label>
            <input
              id={toInputId}
              type="date"
              value={filter.dateTo}
              onChange={(e) =>
                onChange({
                  ...filter,
                  preset: 'custom',
                  dateTo: e.target.value,
                })
              }
              className="ops-input ops-tabular"
            />
          </div>
        </div>
      )}

      {/* Active Filter Status & Clear Action */}
      {hasActiveFilter && (
        <div
          className="flex items-center justify-between gap-2 border-t pt-2"
          style={{ borderColor: 'var(--color-moss)' }}
        >
          <span
            className="ops-tabular text-[12px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Showing {filteredCount} of {totalCount}
          </span>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_OWNER_PENDING_FILTER)}
            className="ops-pressable min-h-[30px] rounded-full border px-3 py-1 text-[12px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--color-bone)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
