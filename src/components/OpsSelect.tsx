import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface OpsSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface OpsSelectProps {
  id?: string;
  value: string;
  options: OpsSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  tabIndex?: number;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'down' | 'up';
}

const MENU_GAP = 6;
const VIEWPORT_MARGIN = 12;
const IDEAL_MAX_HEIGHT = 264;
const EXIT_MS = 120;

export function OpsSelect({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select...',
  disabled = false,
  ariaLabel,
  className = '',
  tabIndex,
}: OpsSelectProps) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const listboxId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value]
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const computePosition = useCallback((): MenuPosition | null => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN - MENU_GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - MENU_GAP;
    const placement: 'down' | 'up' =
      spaceBelow >= 180 || spaceBelow >= spaceAbove ? 'down' : 'up';
    const available = placement === 'down' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(120, Math.min(IDEAL_MAX_HEIGHT, available));
    const top =
      placement === 'down'
        ? rect.bottom + MENU_GAP
        : Math.max(VIEWPORT_MARGIN, rect.top - MENU_GAP - maxHeight);

    return {
      top,
      left: rect.left,
      width: rect.width,
      maxHeight,
      placement,
    };
  }, []);

  const closeMenu = useCallback(() => {
    if (!open || closing) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
      setMenuPos(null);
    }, EXIT_MS);
  }, [open, closing]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    const pos = computePosition();
    if (!pos) return;
    setMenuPos(pos);
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [disabled, computePosition, selectedIndex]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (
        !target ||
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
        triggerRef.current?.focus();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) => {
          const next = prev + 1;
          return next >= options.length ? 0 : next;
        });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) => {
          const next = prev - 1;
          return next < 0 ? options.length - 1 : next;
        });
      } else if (event.key === 'Enter' && highlightedIndex >= 0) {
        const opt = options[highlightedIndex];
        if (opt && !opt.disabled) {
          event.preventDefault();
          onChange(opt.value);
          closeMenu();
          triggerRef.current?.focus();
        }
      }
    }

    function handleScrollOrResize(event: Event) {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
        return;
      }
      const nextPos = computePosition();
      if (nextPos) {
        setMenuPos(nextPos);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, closeMenu, computePosition, options, highlightedIndex, onChange]);

  const isExpanded = open && !closing;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isExpanded}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        tabIndex={tabIndex}
        onClick={() => {
          if (isExpanded) {
            closeMenu();
          } else {
            openMenu();
          }
        }}
        className={`ops-input ops-pressable flex items-center justify-between gap-3 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
        style={{
          borderColor: isExpanded
            ? 'var(--color-forest-ink)'
            : 'var(--color-moss)',
        }}
      >
        <span
          className="min-w-0 flex-1 truncate"
          style={{
            color: selectedOption
              ? 'var(--color-charcoal)'
              : 'var(--color-graphite)',
            opacity: selectedOption ? 1 : 0.6,
          }}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <ChevronDown
          size={17}
          strokeWidth={2}
          aria-hidden="true"
          className="shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            color: isExpanded
              ? 'var(--color-forest-ink)'
              : 'var(--color-graphite)',
            transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            className={`fixed z-[80] overflow-y-auto rounded-[16px] border p-1.5 ${
              closing
                ? 'ops-animate-dropdown-out'
                : menuPos.placement === 'down'
                  ? 'ops-animate-dropdown-down'
                  : 'ops-animate-dropdown-up'
            }`}
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: `${menuPos.maxHeight}px`,
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-forest-ink)',
            }}
          >
            <div className="space-y-0.5">
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      closeMenu();
                      triggerRef.current?.focus();
                    }}
                    className="ops-pressable flex min-h-[42px] w-full items-center justify-between gap-2 rounded-[12px] border-0 px-3 py-2 text-left text-[15px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--color-sage)'
                        : isHighlighted
                          ? 'var(--color-bone)'
                          : 'transparent',
                      color: isSelected
                        ? 'var(--color-forest-ink)'
                        : 'var(--color-charcoal)',
                      fontWeight: isSelected ? 600 : 400,
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                    {isSelected && (
                      <Check
                        size={16}
                        strokeWidth={2.4}
                        className="shrink-0"
                        style={{ color: 'var(--color-forest-ink)' }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
