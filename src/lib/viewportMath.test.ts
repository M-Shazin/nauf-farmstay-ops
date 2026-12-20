import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KEYBOARD_HEIGHT_THRESHOLD_PX,
  computeScrollDeltaForField,
  computeVisualViewportMetrics,
} from './viewportMath.ts';

test('computeVisualViewportMetrics detects iOS keyboard when innerHeight stays constant', () => {
  const metrics = computeVisualViewportMetrics({
    innerHeight: 844,
    viewportHeight: 502,
    viewportOffsetTop: 24,
    scale: 1,
    baselineHeight: 844,
    hasTextFocus: true,
  });

  assert.equal(metrics.top, 24);
  assert.equal(metrics.height, 502);
  assert.equal(metrics.keyboardHeight, 342);
  assert.equal(metrics.isKeyboardOpen, true);
});

test('computeVisualViewportMetrics detects Android keyboard via baseline shrink with text focus', () => {
  const metrics = computeVisualViewportMetrics({
    innerHeight: 480,
    viewportHeight: 480,
    viewportOffsetTop: 0,
    scale: 1,
    baselineHeight: 800,
    hasTextFocus: true,
  });

  assert.equal(metrics.top, 0);
  assert.equal(metrics.height, 480);
  assert.equal(metrics.keyboardHeight, 320);
  assert.equal(metrics.isKeyboardOpen, true);
});

test('computeVisualViewportMetrics ignores desktop resize without text focus', () => {
  const metrics = computeVisualViewportMetrics({
    innerHeight: 500,
    viewportHeight: 500,
    viewportOffsetTop: 0,
    scale: 1,
    baselineHeight: 800,
    hasTextFocus: false,
  });

  assert.equal(metrics.keyboardHeight, 0);
  assert.equal(metrics.isKeyboardOpen, false);
});

test('computeVisualViewportMetrics ignores pinch zoom', () => {
  const metrics = computeVisualViewportMetrics({
    innerHeight: 844,
    viewportHeight: 450,
    viewportOffsetTop: 80,
    scale: 1.5,
    baselineHeight: 844,
    hasTextFocus: true,
  });

  assert.equal(metrics.top, 80);
  assert.equal(metrics.height, 450);
  assert.equal(metrics.keyboardHeight, 0);
  assert.equal(metrics.isKeyboardOpen, false);
});

test('computeVisualViewportMetrics respects threshold boundary', () => {
  const atThreshold = computeVisualViewportMetrics({
    innerHeight: 800,
    viewportHeight: 800 - KEYBOARD_HEIGHT_THRESHOLD_PX,
    viewportOffsetTop: 0,
    scale: 1,
    baselineHeight: 800,
    hasTextFocus: true,
  });
  assert.equal(atThreshold.isKeyboardOpen, false);

  const aboveThreshold = computeVisualViewportMetrics({
    innerHeight: 800,
    viewportHeight: 800 - KEYBOARD_HEIGHT_THRESHOLD_PX - 1,
    viewportOffsetTop: 0,
    scale: 1,
    baselineHeight: 800,
    hasTextFocus: true,
  });
  assert.equal(aboveThreshold.isKeyboardOpen, true);
});

test('computeScrollDeltaForField scrolls down with breathing room when field is clipped below', () => {
  const delta = computeScrollDeltaForField({
    containerTop: 0,
    containerBottom: 400,
    fieldTop: 360,
    fieldBottom: 408,
    labelTop: 336,
  });

  // bottomBound = 400 - 24 = 376, needed = 32, desired = 52
  // maxWithoutClippingTop = 336 - 16 = 320 >= 32
  assert.equal(delta, 52);
});

test('computeScrollDeltaForField clamps extra padding so label is not clipped above top', () => {
  const delta = computeScrollDeltaForField({
    containerTop: 0,
    containerBottom: 400,
    fieldTop: 340,
    fieldBottom: 388,
    labelTop: 36,
  });

  // fieldTop - labelTop = 304 > 56 so label is ignored; effectiveTop = 340
  // bottomBound = 376, needed = 12, desired = 32, maxWithoutClippingTop = 324
  assert.equal(delta, 32);

  const tightLabelDelta = computeScrollDeltaForField({
    containerTop: 0,
    containerBottom: 150,
    fieldTop: 94,
    fieldBottom: 142,
    labelTop: 56,
  });

  // bottomBound = 126, needed = 16, desired = 36
  // maxWithoutClippingTop = 56 - 16 = 40 >= 16 -> min(36, 40) = 36
  assert.equal(tightLabelDelta, 36);

  const clampedLabelDelta = computeScrollDeltaForField({
    containerTop: 0,
    containerBottom: 150,
    fieldTop: 94,
    fieldBottom: 142,
    labelTop: 40,
  });

  // bottomBound = 126, needed = 16, desired = 36
  // maxWithoutClippingTop = 40 - 16 = 24 >= 16 -> min(36, 24) = 24
  assert.equal(clampedLabelDelta, 24);
});

test('computeScrollDeltaForField scrolls up to reveal field and label clipped above top', () => {
  const delta = computeScrollDeltaForField({
    containerTop: 60,
    containerBottom: 460,
    fieldTop: 72,
    fieldBottom: 120,
    labelTop: 48,
  });

  // topBound = 76, effectiveTop = 48 -> 48 - 76 = -28
  assert.equal(delta, -28);
});

test('computeScrollDeltaForField returns 0 when field and label are already visible', () => {
  const delta = computeScrollDeltaForField({
    containerTop: 0,
    containerBottom: 500,
    fieldTop: 120,
    fieldBottom: 168,
    labelTop: 96,
  });

  assert.equal(delta, 0);
});

test('computeScrollDeltaForField handles field taller than container without clipping field top', () => {
  const delta = computeScrollDeltaForField({
    containerTop: 0,
    containerBottom: 120,
    fieldTop: 30,
    fieldBottom: 150,
    labelTop: 10,
  });

  // topBound = 16, bottomBound = 96, needed = 54
  // maxWithoutClippingTop = 0, maxFieldWithoutClippingTop = 14
  assert.equal(delta, 14);
});
