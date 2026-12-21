import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  useAutoAlignFocusedInput,
  useViewportLock,
  useVisualViewportFrame,
} from '../lib/viewport';
import type { PropertyOption } from '../types/bookings';

interface PropertySelectProps {
  id?: string;
  value: string;
  properties: PropertyOption[];
  onChange: (propertyId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  sheetTitle?: string;
  ariaLabel?: string;
}

export function PropertySelect({
  id,
  value,
  properties,
  onChange,
  placeholder = 'Select property...',
  disabled = false,
  sheetTitle = 'Select Property',
  ariaLabel,
}: PropertySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const frameRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  useViewportLock(open, 'modal');
  const { isKeyboardOpen } = useVisualViewportFrame(frameRef, open);
  useAutoAlignFocusedInput(frameRef, open);

  const selectedProperty = useMemo(
    () => properties.find((prop) => prop.id === value) ?? null,
    [properties, value]
  );

  const filteredProperties = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter((prop) => {
      const nameMatch = prop.name.toLowerCase().includes(q);
      const codeMatch = prop.property_code?.toLowerCase().includes(q) ?? false;
      return nameMatch || codeMatch;
    });
  }, [properties, query]);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function handleClose() {
    setOpen(false);
    setQuery('');
  }

  function handleSelect(propertyId: string) {
    onChange(propertyId);
    handleClose();
  }

  const displayLabel = selectedProperty
    ? `${selectedProperty.name}${
        selectedProperty.property_code
          ? ` (${selectedProperty.property_code.trim().toUpperCase()})`
          : ''
      }`
    : null;

  const hasQuery = query.trim().length > 0;

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="ops-input flex items-center justify-between gap-3 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
        style={{
          paddingLeft: '16px',
          paddingRight: '16px',
        }}
      >
        <span
          className="min-w-0 flex-1 truncate"
          style={{
            color: displayLabel
              ? 'var(--color-charcoal)'
              : 'var(--color-graphite)',
            opacity: displayLabel ? 1 : 0.55,
          }}
        >
          {displayLabel ?? placeholder}
        </span>

        <ChevronDown
          size={18}
          strokeWidth={1.9}
          aria-hidden="true"
          className="shrink-0 transition-transform duration-150"
          style={{
            color: 'var(--color-graphite)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>

      {open &&
        createPortal(
          <div
            className="ops-animate-scrim fixed inset-0"
            style={{ zIndex: 60, backgroundColor: 'var(--color-scrim)' }}
            onClick={handleClose}
          >
            <div
              ref={frameRef}
              className="pointer-events-none absolute inset-x-0 flex items-stretch md:items-center justify-center md:p-6"
              style={{ top: 0, height: '100%' }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="ops-animate-sheet-up md:ops-animate-modal-in pointer-events-auto flex h-full md:h-auto md:max-h-[75dvh] w-full max-w-[430px] md:max-w-[520px] flex-col md:overflow-hidden md:rounded-[20px] md:border"
                style={{
                  backgroundColor: 'var(--color-white)',
                  borderColor: 'var(--color-moss)',
                  paddingTop: 'var(--safe-top)',
                }}
                onClick={(e) => e.stopPropagation()}
              >
              {/* Header */}
              <div
                className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3.5"
                style={{ borderColor: 'var(--color-moss)' }}
              >
                <div>
                  <h2
                    id={titleId}
                    className="text-[18px] font-semibold"
                    style={{ color: 'var(--color-charcoal)' }}
                  >
                    {sheetTitle}
                  </h2>
                  <p
                    className="ops-tabular text-[12px] font-medium"
                    style={{ color: 'var(--color-graphite)' }}
                  >
                    {hasQuery
                      ? `${filteredProperties.length} of ${properties.length} properties`
                      : `${properties.length} ${
                          properties.length === 1 ? 'property' : 'properties'
                        }`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close property selector"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--color-bone)',
                    borderColor: 'var(--color-moss)',
                    color: 'var(--color-charcoal)',
                  }}
                >
                  <X size={18} strokeWidth={1.75} />
                </button>
              </div>

              {/* Search Bar (tap to focus; intentionally not auto-focused on open) */}
              <div
                className="shrink-0 border-b px-4 py-3"
                style={{
                  backgroundColor: 'var(--color-bone)',
                  borderColor: 'var(--color-moss)',
                }}
              >
                <div className="relative">
                  <Search
                    size={16}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--color-graphite)' }}
                  />
                  <input
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by name or code..."
                    aria-label="Search properties by name or code"
                    className="ops-input"
                    style={{
                      minHeight: '44px',
                      borderRadius: 'var(--radius-search)',
                      paddingTop: '10px',
                      paddingBottom: '10px',
                      paddingLeft: '42px',
                      paddingRight: hasQuery ? '42px' : '16px',
                    }}
                  />
                  {hasQuery && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear property search"
                      className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border-0 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--color-bone)',
                        color: 'var(--color-graphite)',
                      }}
                    >
                      <X size={15} strokeWidth={2} />
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Property List */}
              <div
                className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
                style={{
                  paddingBottom: 'max(20px, var(--safe-bottom))',
                }}
              >
                {filteredProperties.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                    <p
                      className="text-[14px] font-medium"
                      style={{ color: 'var(--color-graphite)' }}
                    >
                      {hasQuery
                        ? `No properties match “${query.trim()}”.`
                        : 'No properties available.'}
                    </p>
                    {hasQuery && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        className="ops-btn-secondary min-h-[40px] px-4 py-2 text-[13px]"
                      >
                        Clear search
                      </button>
                    )}
                  </div>
                ) : (
                  <ul role="listbox" aria-label={sheetTitle} className="space-y-1.5">
                    {filteredProperties.map((prop) => {
                      const isSelected = prop.id === value;
                      const code = prop.property_code?.trim().toUpperCase() || '';

                      return (
                        <li key={prop.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => handleSelect(prop.id)}
                            className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[16px] border px-3.5 py-2.5 text-left cursor-pointer transition-colors"
                            style={{
                              backgroundColor: isSelected
                                ? 'var(--color-sage)'
                                : 'var(--color-white)',
                              borderColor: isSelected
                                ? 'var(--color-forest-ink)'
                                : 'var(--color-moss)',
                              color: isSelected
                                ? 'var(--color-forest-ink)'
                                : 'var(--color-charcoal)',
                            }}
                          >
                            <span
                              className={`min-w-0 flex-1 truncate text-[15px] ${
                                isSelected ? 'font-semibold' : 'font-medium'
                              }`}
                            >
                              {prop.name}
                            </span>

                            <span className="flex shrink-0 items-center gap-2">
                              {code && (
                                <span
                                  className="ops-tabular inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide"
                                  style={{
                                    backgroundColor: isSelected
                                      ? 'var(--color-white)'
                                      : 'var(--color-bone)',
                                    borderColor: 'var(--color-moss)',
                                    color: isSelected
                                      ? 'var(--color-forest-ink)'
                                      : 'var(--color-graphite)',
                                  }}
                                >
                                  {code}
                                </span>
                              )}
                              {isSelected && (
                                <Check
                                  size={17}
                                  strokeWidth={2.5}
                                  aria-hidden="true"
                                  style={{ color: 'var(--color-forest-ink)' }}
                                />
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

              {isKeyboardOpen && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-full mx-auto w-full max-w-[430px]"
                  style={{
                    height: '140px',
                    backgroundColor: 'var(--color-white)',
                  }}
                />
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
