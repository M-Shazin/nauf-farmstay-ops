import { useEffect, useState, type RefObject } from 'react';
import {
  computeScrollDeltaForField,
  computeVisualViewportMetrics,
  type VisualViewportMetrics,
} from './viewportMath';

const TEXT_INPUT_TYPES = new Set([
  '',
  'text',
  'email',
  'password',
  'search',
  'tel',
  'url',
  'number',
]);

const DATE_TIME_INPUT_TYPES = new Set(['date', 'time', 'datetime-local']);

function isDisabledOrReadOnly(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return el.disabled || el.readOnly;
  }
  return el.getAttribute('aria-disabled') === 'true';
}

export function isTextInputElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !isDisabledOrReadOnly(el);
  }
  if (el instanceof HTMLInputElement) {
    return (
      !isDisabledOrReadOnly(el) &&
      TEXT_INPUT_TYPES.has((el.type || '').toLowerCase())
    );
  }
  return el.isContentEditable;
}

export function isScrollAlignableField(el: Element | null): el is HTMLElement {
  if (isTextInputElement(el)) return true;
  if (el instanceof HTMLInputElement && !isDisabledOrReadOnly(el)) {
    return DATE_TIME_INPUT_TYPES.has((el.type || '').toLowerCase());
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* Ref-counted overlay viewport lock                                          */
/* -------------------------------------------------------------------------- */

interface SavedShellState {
  element: HTMLElement;
  position: string;
  top: string;
  left: string;
  right: string;
  width: string;
  overflow: string;
  visibility: string;
  pointerEvents: string;
  ariaHidden: string | null;
}

let modalCount = 0;
let fullscreenCount = 0;
let savedScrollY = 0;
let savedHtmlOverflow = '';
let savedBodyOverflow = '';
let savedShellState: SavedShellState | null = null;

export function getActiveViewportLockCount(): number {
  return modalCount + fullscreenCount;
}

export function acquireViewportLock(mode: 'modal' | 'fullscreen'): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  let released = false;

  if (modalCount === 0 && fullscreenCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    savedHtmlOverflow = document.documentElement.style.overflow;
    savedBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }

  if (mode === 'modal') {
    modalCount += 1;
  } else {
    fullscreenCount += 1;
    if (fullscreenCount === 1) {
      const shell = document.getElementById('ops-app-shell');
      if (shell) {
        savedShellState = {
          element: shell,
          position: shell.style.position,
          top: shell.style.top,
          left: shell.style.left,
          right: shell.style.right,
          width: shell.style.width,
          overflow: shell.style.overflow,
          visibility: shell.style.visibility,
          pointerEvents: shell.style.pointerEvents,
          ariaHidden: shell.getAttribute('aria-hidden'),
        };
        shell.style.position = 'fixed';
        shell.style.top = `-${savedScrollY}px`;
        shell.style.left = '0';
        shell.style.right = '0';
        shell.style.width = '100%';
        shell.style.overflow = 'hidden';
        shell.style.visibility = 'hidden';
        shell.style.pointerEvents = 'none';
        shell.setAttribute('aria-hidden', 'true');
      }
      window.scrollTo(0, 0);
    }
  }

  return () => {
    if (released) return;
    released = true;

    if (mode === 'modal') {
      modalCount = Math.max(0, modalCount - 1);
    } else {
      fullscreenCount = Math.max(0, fullscreenCount - 1);
      if (fullscreenCount === 0 && savedShellState) {
        const state = savedShellState;
        savedShellState = null;
        state.element.style.position = state.position;
        state.element.style.top = state.top;
        state.element.style.left = state.left;
        state.element.style.right = state.right;
        state.element.style.width = state.width;
        state.element.style.overflow = state.overflow;
        state.element.style.visibility = state.visibility;
        state.element.style.pointerEvents = state.pointerEvents;
        if (state.ariaHidden === null) {
          state.element.removeAttribute('aria-hidden');
        } else {
          state.element.setAttribute('aria-hidden', state.ariaHidden);
        }
        window.scrollTo(0, savedScrollY);
      }
    }

    if (modalCount === 0 && fullscreenCount === 0) {
      document.documentElement.style.overflow = savedHtmlOverflow;
      document.body.style.overflow = savedBodyOverflow;
      if (window.scrollY !== savedScrollY) {
        window.scrollTo(0, savedScrollY);
      }
    }
  };
}

export function useViewportLock(
  active: boolean,
  mode: 'modal' | 'fullscreen'
): void {
  useEffect(() => {
    if (!active) return;
    return acquireViewportLock(mode);
  }, [active, mode]);
}

export function useEscapeKey(
  active: boolean,
  onEscape?: () => void
): void {
  useEffect(() => {
    if (!active || !onEscape || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [active, onEscape]);
}

/* -------------------------------------------------------------------------- */
/* Shared visualViewport subscription                                         */
/* -------------------------------------------------------------------------- */

type ViewportListener = (metrics: VisualViewportMetrics) => void;

const listeners = new Set<ViewportListener>();
let subscribed = false;
let rafId: number | null = null;
const focusTimers = new Set<number>();

let baselineWidth = 0;
let baselineHeight = 0;

function readCurrentMetrics(): VisualViewportMetrics {
  const vv = window.visualViewport;
  const innerHeight = window.innerHeight;
  const viewportWidth = vv ? vv.width : window.innerWidth;
  const viewportHeight = vv ? vv.height : innerHeight;
  const viewportOffsetTop = vv ? vv.offsetTop : 0;
  const scale = vv ? vv.scale : 1;
  const hasTextFocus = isTextInputElement(document.activeElement);

  if (
    baselineWidth === 0 ||
    Math.abs(viewportWidth - baselineWidth) > 20 ||
    (!hasTextFocus && Math.abs(innerHeight - viewportHeight) <= 2)
  ) {
    baselineWidth = viewportWidth;
    baselineHeight = Math.max(innerHeight, viewportHeight);
  } else if (viewportHeight > baselineHeight) {
    baselineHeight = viewportHeight;
  }

  return computeVisualViewportMetrics({
    innerHeight,
    viewportHeight,
    viewportOffsetTop,
    scale,
    baselineHeight,
    hasTextFocus,
  });
}

function flushViewportListeners(): void {
  rafId = null;
  if (typeof window === 'undefined') return;
  const metrics = readCurrentMetrics();
  for (const listener of listeners) {
    listener(metrics);
  }
}

function scheduleViewportUpdate(): void {
  if (rafId !== null) return;
  rafId = window.requestAnimationFrame(flushViewportListeners);
}

function handleFocusTransition(): void {
  scheduleViewportUpdate();
  for (const delay of [150, 350]) {
    const id = window.setTimeout(() => {
      focusTimers.delete(id);
      scheduleViewportUpdate();
    }, delay);
    focusTimers.add(id);
  }
}

function attachGlobalListeners(): void {
  if (subscribed || typeof window === 'undefined') return;
  subscribed = true;
  const vv = window.visualViewport;
  vv?.addEventListener('resize', scheduleViewportUpdate);
  vv?.addEventListener('scroll', scheduleViewportUpdate);
  window.addEventListener('resize', scheduleViewportUpdate);
  window.addEventListener('orientationchange', scheduleViewportUpdate);
  document.addEventListener('focusin', handleFocusTransition);
  document.addEventListener('focusout', handleFocusTransition);
}

function detachGlobalListeners(): void {
  if (!subscribed || typeof window === 'undefined') return;
  subscribed = false;
  const vv = window.visualViewport;
  vv?.removeEventListener('resize', scheduleViewportUpdate);
  vv?.removeEventListener('scroll', scheduleViewportUpdate);
  window.removeEventListener('resize', scheduleViewportUpdate);
  window.removeEventListener('orientationchange', scheduleViewportUpdate);
  document.removeEventListener('focusin', handleFocusTransition);
  document.removeEventListener('focusout', handleFocusTransition);
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  for (const id of focusTimers) {
    window.clearTimeout(id);
  }
  focusTimers.clear();
}

export function subscribeVisualViewport(
  listener: ViewportListener
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  attachGlobalListeners();
  listeners.add(listener);
  listener(readCurrentMetrics());

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detachGlobalListeners();
    }
  };
}

/**
 * Directly updates `frameRef.current`'s `top` and `height` on visualViewport
 * changes without triggering React re-renders on every frame.
 * Only triggers a React state update when `isKeyboardOpen` flips.
 */
export function useVisualViewportFrame(
  frameRef: RefObject<HTMLElement | null>,
  active = true
): { isKeyboardOpen: boolean } {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    if (!active) {
      setIsKeyboardOpen(false);
      return;
    }

    const unsubscribe = subscribeVisualViewport((metrics) => {
      const frame = frameRef.current;
      if (frame) {
        const isFullLayout =
          !metrics.isKeyboardOpen &&
          metrics.top === 0 &&
          Math.abs(window.innerHeight - metrics.height) <= 2;
        if (isFullLayout) {
          frame.style.top = '0px';
          frame.style.height = '100%';
        } else {
          frame.style.top = `${metrics.top}px`;
          frame.style.height = `${metrics.height}px`;
        }
      }
      setIsKeyboardOpen((prev) =>
        prev === metrics.isKeyboardOpen ? prev : metrics.isKeyboardOpen
      );
    });

    return () => {
      unsubscribe();
    };
  }, [frameRef, active]);

  return { isKeyboardOpen };
}

export function useKeyboardOpen(active = true): boolean {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    if (!active) {
      setIsKeyboardOpen(false);
      return;
    }
    return subscribeVisualViewport((metrics) => {
      setIsKeyboardOpen((prev) =>
        prev === metrics.isKeyboardOpen ? prev : metrics.isKeyboardOpen
      );
    });
  }, [active]);

  return isKeyboardOpen;
}

/* -------------------------------------------------------------------------- */
/* Focused-input scroll alignment                                             */
/* -------------------------------------------------------------------------- */

function isElementScrollableY(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  return (
    (overflowY === 'auto' || overflowY === 'scroll') &&
    el.scrollHeight > el.clientHeight + 1
  );
}

function findNearestScrollContainer(
  el: HTMLElement,
  boundary: HTMLElement
): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;
  while (node) {
    if (isElementScrollableY(node)) {
      return node;
    }
    if (node === boundary) break;
    node = node.parentElement;
  }
  return isElementScrollableY(boundary) ? boundary : null;
}

function findFieldLabelTop(field: HTMLElement): number | null {
  const fieldTop = field.getBoundingClientRect().top;

  if (field.id) {
    const escapedId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(field.id)
        : field.id.replace(/"/g, '\\"');
    const explicitLabel = document.querySelector<HTMLElement>(
      `label[for="${escapedId}"]`
    );
    if (explicitLabel) {
      const top = explicitLabel.getBoundingClientRect().top;
      if (top <= fieldTop) return top;
    }
  }

  const group = field.closest('div, section');
  if (group) {
    const label = group.querySelector<HTMLElement>(':scope > label');
    if (label) {
      const top = label.getBoundingClientRect().top;
      if (top <= fieldTop) return top;
    }
  }

  return null;
}

export function alignFocusedFieldInBoundary(boundary: HTMLElement): void {
  const active = document.activeElement;
  if (!isScrollAlignableField(active) || !boundary.contains(active)) return;

  const scrollContainer = findNearestScrollContainer(active, boundary);
  if (!scrollContainer) return;

  const containerRect = scrollContainer.getBoundingClientRect();
  const fieldRect = active.getBoundingClientRect();
  const labelTop = findFieldLabelTop(active);

  const delta = computeScrollDeltaForField({
    containerTop: containerRect.top,
    containerBottom: containerRect.bottom,
    fieldTop: fieldRect.top,
    fieldBottom: fieldRect.bottom,
    labelTop,
  });

  if (Math.abs(delta) > 2) {
    scrollContainer.scrollBy({ top: delta, behavior: 'smooth' });
  }
}

export function useAutoAlignFocusedInput(
  boundaryRef: RefObject<HTMLElement | null>,
  active = true
): void {
  useEffect(() => {
    if (!active) return;
    const timers = new Set<number>();
    let resizeRaf: number | null = null;

    function runAlign() {
      const boundary = boundaryRef.current;
      if (boundary) {
        alignFocusedFieldInBoundary(boundary);
      }
    }

    function handleFocusIn(event: FocusEvent) {
      const boundary = boundaryRef.current;
      if (!boundary) return;
      const target = event.target;
      if (!(target instanceof Element) || !boundary.contains(target)) return;
      if (!isScrollAlignableField(target)) return;

      for (const delay of [100, 320]) {
        const id = window.setTimeout(() => {
          timers.delete(id);
          runAlign();
        }, delay);
        timers.add(id);
      }
    }

    function handleViewportResize() {
      if (resizeRaf !== null) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        runAlign();
      });
    }

    document.addEventListener('focusin', handleFocusIn);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleViewportResize);

    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      vv?.removeEventListener('resize', handleViewportResize);
      if (resizeRaf !== null) {
        window.cancelAnimationFrame(resizeRaf);
      }
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, [boundaryRef, active]);
}

function getSafeAreaTopEstimate(): number {
  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.top = '0';
  probe.style.height = 'env(safe-area-inset-top, 0px)';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  document.body.appendChild(probe);
  const value = Math.round(probe.getBoundingClientRect().height);
  probe.remove();
  return value;
}

export function useMainPageKeyboardAlignment(): void {
  useEffect(() => {
    const timers = new Set<number>();
    let resizeRaf: number | null = null;

    function alignMainField() {
      if (getActiveViewportLockCount() > 0) return;
      const shell = document.getElementById('ops-app-shell');
      const active = document.activeElement;
      if (!shell || !isScrollAlignableField(active) || !shell.contains(active)) {
        return;
      }

      const vv = window.visualViewport;
      const safeTop = getSafeAreaTopEstimate();
      const containerTop = (vv ? vv.offsetTop : 0) + safeTop;
      const containerBottom = vv
        ? vv.offsetTop + vv.height
        : window.innerHeight;

      const fieldRect = active.getBoundingClientRect();
      const labelTop = findFieldLabelTop(active);
      const delta = computeScrollDeltaForField({
        containerTop,
        containerBottom,
        fieldTop: fieldRect.top,
        fieldBottom: fieldRect.bottom,
        labelTop,
      });

      if (Math.abs(delta) > 2) {
        window.scrollBy({ top: delta, behavior: 'smooth' });
      }
    }

    function handleFocusIn(event: FocusEvent) {
      if (getActiveViewportLockCount() > 0) return;
      const shell = document.getElementById('ops-app-shell');
      const target = event.target;
      if (!shell || !(target instanceof Element) || !shell.contains(target)) {
        return;
      }
      if (!isScrollAlignableField(target)) return;

      for (const delay of [100, 320]) {
        const id = window.setTimeout(() => {
          timers.delete(id);
          alignMainField();
        }, delay);
        timers.add(id);
      }
    }

    function handleViewportResize() {
      if (resizeRaf !== null) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        alignMainField();
      });
    }

    document.addEventListener('focusin', handleFocusIn);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleViewportResize);

    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      vv?.removeEventListener('resize', handleViewportResize);
      if (resizeRaf !== null) {
        window.cancelAnimationFrame(resizeRaf);
      }
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);
}
