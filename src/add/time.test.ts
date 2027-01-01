import { expect, test } from 'vitest';
import { fadeStops, formatMs, formatTime, nearestStop, rulerStep, spokenTime } from './time';

test('times are easy to read', () => {
  expect(formatTime(1.25)).toBe('0:01.250');
  expect(formatTime(59.9999)).toBe('1:00.000');
  expect(formatTime(75, 0)).toBe('1:15');
  expect(spokenTime(61.5)).toBe('1 min 1.5 seconds');
  expect(formatMs(5)).toBe('5 ms');
  expect(formatMs(1500)).toBe('1.5 s');
});

test('the ruler uses round steps that leave room for the text', () => {
  for (let perPixel = 1e-6; perPixel < 2; perPixel *= 1.37) {
    const { seconds, decimals } = rulerStep(perPixel, 70);
    expect(seconds / perPixel).toBeGreaterThanOrEqual(69.99);
    expect(seconds / perPixel).toBeLessThan(70 * 3.01);
    // The text must be able to say the step.
    expect(Number(seconds.toFixed(decimals))).toBeCloseTo(seconds, 9);
  }
  expect(rulerStep(0.01, 70).seconds).toBe(1);
  expect(rulerStep(0.1, 70).seconds).toBe(10);
});

test('fade sliders have small steps at the start and end at the longest fade', () => {
  expect(fadeStops(12)).toEqual([0, 1, 2, 3, 5, 7, 10, 12]);
  expect(fadeStops(0)).toEqual([0]);
  expect(nearestStop(fadeStops(100), 5.4)).toBe(4);
});
