export const KEYBOARD_HEIGHT_THRESHOLD_PX = 110;

export interface VisualViewportMetricsInput {
  innerHeight: number;
  viewportHeight: number;
  viewportOffsetTop: number;
  scale: number;
  baselineHeight: number;
  hasTextFocus: boolean;
}

export interface VisualViewportMetrics {
  top: number;
  height: number;
  keyboardHeight: number;
  isKeyboardOpen: boolean;
}

/**
 * Pure calculation for visual-viewport framing and keyboard visibility.
 * Handles both iOS (innerHeight stays constant, visualViewport shrinks/shifts)
 * and Android (innerHeight may shrink alongside visualViewport).
 */
export function computeVisualViewportMetrics(
  input: VisualViewportMetricsInput
): VisualViewportMetrics {
  const top = Math.max(0, Math.round(input.viewportOffsetTop));
  const height = Math.max(1, Math.round(input.viewportHeight));

  if (input.scale > 1.02) {
    return {
      top,
      height,
      keyboardHeight: 0,
      isKeyboardOpen: false,
    };
  }

  const shrinkFromInner = Math.max(
    0,
    Math.round(input.innerHeight - input.viewportHeight)
  );
  const shrinkFromBaseline = Math.max(
    0,
    Math.round(input.baselineHeight - input.viewportHeight)
  );

  const keyboardHeight = Math.max(
    shrinkFromInner,
    input.hasTextFocus ? shrinkFromBaseline : 0
  );

  const isKeyboardOpen =
    shrinkFromInner > KEYBOARD_HEIGHT_THRESHOLD_PX ||
    (input.hasTextFocus && shrinkFromBaseline > KEYBOARD_HEIGHT_THRESHOLD_PX);

  return {
    top,
    height,
    keyboardHeight,
    isKeyboardOpen,
  };
}

export interface ScrollDeltaForFieldInput {
  containerTop: number;
  containerBottom: number;
  fieldTop: number;
  fieldBottom: number;
  labelTop?: number | null;
  topPadding?: number;
  bottomPadding?: number;
}

/**
 * Computes the vertical scroll delta (positive = scroll down, negative = scroll up)
 * needed so the focused field (and its nearby label when possible) sits comfortably
 * inside [containerTop + topPadding, containerBottom - bottomPadding].
 */
export function computeScrollDeltaForField(
  input: ScrollDeltaForFieldInput
): number {
  const topPadding = input.topPadding ?? 16;
  const bottomPadding = input.bottomPadding ?? 24;
  const topBound = input.containerTop + topPadding;
  const bottomBound = input.containerBottom - bottomPadding;

  const hasNearbyLabel =
    input.labelTop != null &&
    input.fieldTop - input.labelTop >= 0 &&
    input.fieldTop - input.labelTop <= 56;
  const effectiveTop = hasNearbyLabel ? (input.labelTop as number) : input.fieldTop;

  if (input.fieldBottom > bottomBound) {
    const needed = input.fieldBottom - bottomBound;
    const desired = needed + 20;
    const maxWithoutClippingTop = Math.max(0, effectiveTop - topBound);

    if (maxWithoutClippingTop >= needed) {
      return Math.min(desired, maxWithoutClippingTop);
    }

    // Field + label are taller than the visible container; prioritize keeping the field top visible.
    const maxFieldWithoutClippingTop = Math.max(0, input.fieldTop - topBound);
    return Math.min(needed, Math.max(maxWithoutClippingTop, maxFieldWithoutClippingTop));
  }

  if (effectiveTop < topBound) {
    return effectiveTop - topBound;
  }

  return 0;
}
