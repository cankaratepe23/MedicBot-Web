import { expect, test } from 'vitest';
import { untouched } from './edit';
import { clampView, edgeSpeed, follow, fullScale, hitTest, inset, isWhole, pan, placeHandles, reveal, showRange, toSample, toX, touchSize, wholeView, zoomAt } from './view';

const length = 480_000;
const width = 1000;

test('the whole sound has space on both sides', () => {
  const view = wholeView(length, width);
  expect(toX(view, 0)).toBeCloseTo(inset);
  expect(toX(view, length)).toBeCloseTo(width - inset);
  expect(isWhole(view, length, width)).toBe(true);
});

test('zooming keeps what is under the pointer in its place', () => {
  const view = zoomAt(wholeView(length, width), 8, 400, length, width);
  const sample = toSample(view, 600);
  const closer = zoomAt(view, 3, 600, length, width);
  expect(toSample(closer, 600)).toBeCloseTo(sample);
  expect(closer.scale).toBeCloseTo(view.scale / 3);
  expect(zoomAt(closer, 1 / 3, 600, length, width).start).toBeCloseTo(view.start);
});

test('zooming stops at single samples and at the whole sound', () => {
  expect(zoomAt(wholeView(length, width), 1e9, 300, length, width).scale).toBe(1 / 16);
  expect(zoomAt(wholeView(length, width), 1e-9, 300, length, width)).toEqual(wholeView(length, width));
  // Nine samples are never spread over the whole screen and beyond.
  const tiny = wholeView(9, width);
  expect(clampView({ start: 0, scale: 1 / 16 }, 9, width)).toEqual(tiny);
});

test('the view can not leave the sound', () => {
  const view = zoomAt(wholeView(length, width), 10, 500, length, width);
  expect(toX(pan(view, 1e9, length, width), 0)).toBeCloseTo(inset);
  expect(toX(pan(view, -1e9, length, width), length)).toBeCloseTo(width - inset);
  expect(toX(pan(view, -30, length, width), toSample(view, 530))).toBeCloseTo(500);
});

test('a selection is shown with space around it', () => {
  const view = showRange(100_000, 110_000, length, width);
  expect(toX(view, 100_000)).toBeCloseTo(80);
  expect(toX(view, 110_000)).toBeCloseTo(920);
});

test('the view follows a handle and the playing line only when needed', () => {
  const view = { start: 1000, scale: 1 };
  expect(reveal(view, 1500, length, width)).toBe(view);
  expect(toX(reveal(view, 5000, length, width), 5000)).toBeCloseTo(500);
  expect(follow(view, 1900, length, width)).toBe(view);
  expect(toX(follow(view, 1930, length, width), 1930)).toBeCloseTo(80);
});

test('a handle held at the edge scrolls to that side', () => {
  expect(edgeSpeed(500, width)).toBe(0);
  expect(edgeSpeed(2, width)).toBeLessThan(0);
  expect(edgeSpeed(1400, width)).toBe(14);
});

test('every handle has a full place for a finger, wherever it is', () => {
  const sound = { length, rate: 48_000 };
  for (const phone of [320, 390, 1000]) {
    const view = wholeView(length, phone);
    const scale = fullScale(length, phone);
    for (const start of [0, 3, 40, 150, phone - 60, phone - 41]) {
      for (const size of [0.1, 5, 30, 60, 200]) {
        const edit = { ...untouched(sound), start: start * scale, end: Math.min(length, (start + size) * scale) };
        const { start: a, end: b, fadeIn, fadeOut } = placeHandles(edit, view, phone);
        for (const box of [a, b, fadeIn, fadeOut]) {
          expect(box.right - box.left).toBeCloseTo(touchSize);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(phone + 1e-9);
        }
        expect(a.right).toBeLessThanOrEqual(b.left + 1e-9);
        expect(fadeIn.right).toBeLessThanOrEqual(fadeOut.left + 1e-9);
      }
    }
  }
});

test('a finger finds fades at the top and cuts below', () => {
  const sound = { length, rate: 48_000 };
  const handles = placeHandles({ ...untouched(sound), fadeIn: 240, fadeOut: 240 }, wholeView(length, 390), 390);
  expect(hitTest(handles, 30, 10, 200, false)).toBe('fadeIn');
  expect(hitTest(handles, 30, 100, 200, false)).toBe('start');
  expect(hitTest(handles, 375, 220, 200, false)).toBe('end');
  expect(hitTest(handles, 200, 100, 200, false)).toBe(null);
  expect(hitTest(handles, 30, -5, 200, false)).toBe(null);
});

test('a mouse has to be exact, so that most of the waveform stays free', () => {
  const sound = { length, rate: 48_000 };
  const edit = { ...untouched(sound), start: 100_000, fadeIn: 48_000 };
  const handles = placeHandles(edit, wholeView(length, width), width);
  expect(hitTest(handles, handles.start.x + 5, 100, 200, true)).toBe('start');
  expect(hitTest(handles, handles.start.x + 15, 100, 200, true)).toBe(null);
  expect(hitTest(handles, handles.start.x + 15, 220, 200, true)).toBe('start');
  expect(hitTest(handles, handles.fadeIn.x - 8, 16, 200, true)).toBe('fadeIn');
  expect(hitTest(handles, handles.fadeIn.x - 8, 60, 200, true)).toBe(null);
});

test('handles outside the screen can not be hit', () => {
  const sound = { length, rate: 48_000 };
  const handles = placeHandles(untouched(sound), { start: 100_000, scale: 10 }, width);
  expect(handles.start.isVisible).toBe(false);
  expect(hitTest(handles, 5, 220, 200, false)).toBe(null);
});
