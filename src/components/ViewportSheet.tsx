import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useIsTabletOrUp } from '../lib/mediaQuery';
import {
  useAutoAlignFocusedInput,
  useEscapeKey,
  useViewportLock,
  useVisualViewportFrame,
} from '../lib/viewport';

export interface ViewportSheetRenderState {
  isKeyboardOpen: boolean;
  isDesktop: boolean;
}

type SheetChildren =
  | ReactNode
  | ((state: ViewportSheetRenderState) => ReactNode);

interface FullScreenSheetProps {
  zIndex?: number;
  animationClass?: string;
  backgroundColor?: string;
  desktopWidthClass?: string;
  onBackdropClick?: () => void;
  role?: string;
  ariaModal?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: SheetChildren;
}

/**
 * Full-screen sheet on mobile (<768px), right-anchored Slide-Over panel on
 * tablet/desktop (≥768px), portaled to document.body.
 *
 * On mobile, renders an opaque full-layout-viewport backdrop behind a
 * visual-viewport-bound flex frame so the underlying page never bleeds through
 * the gap above the software keyboard. On tablet/desktop, uses 'modal' lock so
 * the dimmed workspace remains visible behind the slide-over panel.
 */
export function FullScreenSheet({
  zIndex = 50,
  animationClass = 'ops-animate-push-in',
  backgroundColor = 'var(--color-bone)',
  desktopWidthClass = 'md:w-[min(680px,92vw)]',
  onBackdropClick,
  role,
  ariaModal,
  ariaLabel,
  ariaLabelledBy,
  children,
}: FullScreenSheetProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const isTabletOrUp = useIsTabletOrUp();

  useViewportLock(true, isTabletOrUp ? 'modal' : 'fullscreen');
  const { isKeyboardOpen } = useVisualViewportFrame(frameRef, !isTabletOrUp);
  useAutoAlignFocusedInput(frameRef, !isTabletOrUp);
  useEscapeKey(isTabletOrUp && Boolean(onBackdropClick), onBackdropClick);

  const renderState: ViewportSheetRenderState = {
    isKeyboardOpen: isTabletOrUp ? false : isKeyboardOpen,
    isDesktop: isTabletOrUp,
  };

  if (isTabletOrUp) {
    return createPortal(
      <div
        className="ops-animate-scrim fixed inset-0 flex justify-end"
        style={{ zIndex, backgroundColor: 'var(--color-scrim)' }}
        onClick={onBackdropClick}
      >
        <div
          ref={frameRef}
          role={role}
          aria-modal={ariaModal ?? true}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          onClick={(e) => e.stopPropagation()}
          className={`ops-animate-slide-over-in relative flex h-full w-full flex-col overflow-hidden border-l ${desktopWidthClass}`}
          style={{
            backgroundColor,
            borderColor: 'var(--color-moss)',
            boxShadow: 'none',
          }}
        >
          {typeof children === 'function' ? children(renderState) : children}
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      className={`${animationClass} fixed inset-0`}
      style={{ zIndex, backgroundColor }}
    >
      <div
        ref={frameRef}
        role={role}
        aria-modal={ariaModal}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className="absolute inset-x-0 flex flex-col overflow-hidden"
        style={{
          top: 0,
          height: '100%',
          backgroundColor,
        }}
      >
        {typeof children === 'function' ? children(renderState) : children}
      </div>
    </div>,
    document.body
  );
}

interface BottomSheetProps {
  zIndex?: number;
  onBackdropClick?: () => void;
  sheetBackgroundColor?: string;
  children: SheetChildren;
}

/**
 * Bottom sheet / drawer on mobile (<768px), centered modal dialog on
 * tablet/desktop (≥768px), portaled to document.body.
 */
export function BottomSheet({
  zIndex = 60,
  onBackdropClick,
  sheetBackgroundColor = 'var(--color-white)',
  children,
}: BottomSheetProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const isTabletOrUp = useIsTabletOrUp();

  useViewportLock(true, 'modal');
  const { isKeyboardOpen } = useVisualViewportFrame(frameRef, !isTabletOrUp);
  useAutoAlignFocusedInput(frameRef, !isTabletOrUp);
  useEscapeKey(isTabletOrUp && Boolean(onBackdropClick), onBackdropClick);

  const renderState: ViewportSheetRenderState = {
    isKeyboardOpen: isTabletOrUp ? false : isKeyboardOpen,
    isDesktop: isTabletOrUp,
  };

  return createPortal(
    <div
      className="ops-animate-scrim fixed inset-0"
      style={{ zIndex, backgroundColor: 'var(--color-scrim)' }}
      onClick={onBackdropClick}
    >
      <div
        ref={frameRef}
        className="pointer-events-none absolute inset-x-0 flex items-end md:items-center justify-center md:p-6"
        style={{
          top: 0,
          height: '100%',
          paddingTop: isTabletOrUp ? undefined : 'max(12px, var(--safe-top))',
        }}
      >
        {typeof children === 'function' ? children(renderState) : children}

        {!isTabletOrUp && isKeyboardOpen && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-full mx-auto w-full max-w-[430px]"
            style={{
              height: '140px',
              backgroundColor: sheetBackgroundColor,
            }}
          />
        )}
      </div>
    </div>,
    document.body
  );
}
