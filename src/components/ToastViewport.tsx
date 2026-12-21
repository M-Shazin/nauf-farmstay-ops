import { Check, TriangleAlert } from 'lucide-react';
import type { ToastItem } from '../lib/toast';

interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

/**
 * Flat, non-blocking toasts. Anchored to the top (below the safe-area inset) so they
 * never cover sticky bottom CTAs. Success = Sage/Forest Ink, warning = Peach/Charcoal
 * (Terracotta is reserved for cancelled/validation errors per DESIGN.md).
 */
export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex flex-col items-center md:items-end gap-2 px-4 md:pr-6"
      style={{ paddingTop: 'max(12px, calc(var(--safe-top) + 8px))' }}
    >
      {toasts.map((toast) => {
        const isSuccess = toast.tone === 'success';
        return (
          <button
            key={toast.id}
            type="button"
            role="status"
            aria-live="polite"
            onClick={() => onDismiss(toast.id)}
            className={`pointer-events-auto inline-flex max-w-[400px] items-center gap-2 rounded-full border px-4 py-2.5 text-left text-[13px] font-semibold cursor-pointer ops-pressable ${
              toast.exiting ? 'ops-animate-toast-out' : 'ops-animate-toast-in'
            }`}
            style={{
              backgroundColor: isSuccess
                ? 'var(--color-sage)'
                : 'var(--color-peach)',
              borderColor: 'var(--color-moss)',
              color: isSuccess
                ? 'var(--color-forest-ink)'
                : 'var(--color-charcoal)',
            }}
          >
            {isSuccess ? (
              <Check size={15} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <TriangleAlert size={15} strokeWidth={2.2} aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </button>
        );
      })}
    </div>
  );
}
