import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  useAutoAlignFocusedInput,
  useViewportLock,
  useVisualViewportFrame,
} from '../lib/viewport';

export interface ViewportSheetRenderState {
  isKeyboardOpen: boolean;
}

type SheetChildren =
  | ReactNode
  | ((state: ViewportSheetRenderState) => ReactNode);

interface FullScreenSheetProps {
  zIndex?: number;
  animationClass?: string;
  backgroundColor?: string;
  role?: string;
  ariaModal?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  children: SheetChildren;
}

/**
 * Full-screen sheet portaled to document.body.
 * Renders an opaque full-layout-viewport backdrop behind a visual-viewport-bound
 * flex frame so the underlying page never bleeds through the gap above the
 * mobile software keyboard or floating accessory bar.
 */
export function FullScreenSheet({
  zIndex = 50,
  animationClass = 'ops-animate-push-in',
  backgroundColor = 'var(--color-bone)',
  role,
  ariaModal,
  ariaLabel,
  ariaLabelledBy,
  children,
}: FullScreenSheetProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);

  useViewportLock(true, 'fullscreen');
  const { isKeyboardOpen } = useVisualViewportFrame(frameRef, true);
  useAutoAlignFocusedInput(frameRef, true);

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
        {typeof children === 'function'
          ? children({ isKeyboardOpen })
          : children}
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
 * Bottom sheet / drawer portaled to document.body.
 * Anchors the sheet to the live visualViewport so it sits cleanly above the
 * mobile software keyboard, with a flat opaque apron beneath the frame while
 * the keyboard is open to hide any gap above floating accessory bars.
 */
export function BottomSheet({
  zIndex = 60,
  onBackdropClick,
  sheetBackgroundColor = 'var(--color-white)',
  children,
}: BottomSheetProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);

  useViewportLock(true, 'modal');
  const { isKeyboardOpen } = useVisualViewportFrame(frameRef, true);
  useAutoAlignFocusedInput(frameRef, true);

  return createPortal(
    <div
      className="ops-animate-scrim fixed inset-0"
      style={{ zIndex, backgroundColor: 'var(--color-scrim)' }}
      onClick={onBackdropClick}
    >
      <div
        ref={frameRef}
        className="pointer-events-none absolute inset-x-0 flex items-end justify-center"
        style={{
          top: 0,
          height: '100%',
          paddingTop: 'max(12px, var(--safe-top))',
        }}
      >
        {typeof children === 'function'
          ? children({ isKeyboardOpen })
          : children}

        {isKeyboardOpen && (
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
