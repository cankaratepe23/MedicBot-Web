import { expect, test } from 'vitest';
import { fadeAt, untouched, type Edit } from './edit';
import { buildPeaks, clips, loudest, loudestVolume, measure, measureAll, nearestZero, previewOf } from './peaks';

const wave = (length: number, period: number, size = 1) => Float32Array.from({ length }, (_, i) => Math.sin(i / period * 2 * Math.PI) * size);

function slow(samples: Float32Array, from: number, to: number) {
  const part = samples.subarray(from, to);
  return { min: Math.min(...part), max: Math.max(...part), rms: Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length) };
}

test('measure finds the same as looking at every sample, for any range', () => {
  let seed = 1;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const samples = Float32Array.from({ length: 20_011 }, () => random() * 2 - 1);
  const peaks = buildPeaks(samples);
  expect(peaks.levels.map(level => level.size)).toEqual([8192, 1024, 128]);
  for (let i = 0; i < 300; i++) {
    const from = Math.floor(random() * 20_000);
    const to = from + 1 + Math.floor(random() * (20_011 - from));
    const fast = measure(peaks, from, to);
    const exact = slow(samples, from, to);
    expect(fast.min).toBe(exact.min);
    expect(fast.max).toBe(exact.max);
    expect(fast.rms).toBeCloseTo(exact.rms, 4);
  }
});

test('measure stays inside the sound', () => {
  const peaks = buildPeaks(new Float32Array([0.5, -0.25]));
  expect(measure(peaks, -10, 10)).toMatchObject({ min: -0.25, max: 0.5 });
  expect(measure(peaks, 5, 9)).toEqual({ min: 0, max: 0, rms: 0 });
});

test('both channels together show the outermost of both', () => {
  const both = [new Float32Array([0.5, 0.5]), new Float32Array([-0.75, 0])].map(buildPeaks);
  expect(measureAll(both, 0, 2)).toMatchObject({ min: -0.75, max: 0.5 });
});

test('the loudest volume counts only what is kept, with the fades', () => {
  const samples = new Float32Array(10_000).fill(0.25);
  samples[0] = 1;
  samples[5000] = -0.5;
  const peaks = [buildPeaks(samples)];
  const all = untouched({ length: 10_000, rate: 48_000 });
  expect(loudest(peaks, all)).toBe(1);
  // The first sample is silent after a fade in.
  const faded: Edit = { ...all, fadeIn: 100 };
  expect(loudest(peaks, faded)).toBe(0.5);
  expect(loudestVolume(peaks, faded)).toBe(6);
  expect(loudest(peaks, { ...all, start: 6000 })).toBe(0.25);
  expect(loudestVolume([buildPeaks(new Float32Array(500))], { ...all, end: 500 })).toBe(null);
});

test('the loudest place of a fade is exact, and long fades are fast', () => {
  let seed = 3;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const length = 30_011;
  const samples = Float32Array.from({ length }, (_, i) => (random() * 2 - 1) * (0.2 + 0.8 * Math.abs(Math.sin(i / 2500))));
  const peaks = [buildPeaks(samples)];
  for (let i = 0; i < 100; i++) {
    const start = Math.floor(random() * 15_000);
    const end = start + 500 + Math.floor(random() * (length - start - 500));
    const fadeIn = Math.floor(random() * (end - start));
    const edit: Edit = { start, end, fadeIn, fadeOut: Math.floor(random() * (end - start - fadeIn)), volume: 0 };
    let exact = 0;
    for (let at = start; at < end; at++) exact = Math.max(exact, Math.abs(samples[at]) * fadeAt(edit, at));
    expect(loudest(peaks, edit)).toBe(exact);
  }

  // Ten minutes, all of it inside the fades. Looking at every sample would take about a second.
  const long = [buildPeaks(wave(28_800_000, 100, 0.9))];
  const edit: Edit = { start: 0, end: 28_800_000, fadeIn: 14_400_000, fadeOut: 14_400_000, volume: 0 };
  loudest(long, edit);
  const before = performance.now();
  for (let i = 0; i < 10; i++) loudest(long, { ...edit, start: i * 1000 });
  expect((performance.now() - before) / 10).toBeLessThan(30);
});

test('the loudest volume never clips, and a little more does', () => {
  for (const size of [0.123, 0.5, 0.7001, 1, 0.3333]) {
    const peaks = [buildPeaks(wave(4800, 100, size))];
    const edit = untouched({ length: 4800, rate: 48_000 });
    const volume = loudestVolume(peaks, edit)!;
    expect(clips(peaks, { ...edit, volume })).toBe(false);
    expect(clips(peaks, { ...edit, volume: volume + 0.2 })).toBe(true);
  }
});

test('a cut moves to the nearest place where the wave goes through zero', () => {
  // Zero at 0, 50, 100 and so on, shifted by a third of a sample.
  const samples = Float32Array.from({ length: 1000 }, (_, i) => Math.sin((i - 0.3) / 100 * 2 * Math.PI));
  const peaks = [buildPeaks(samples)];
  expect(nearestZero(peaks, 193, 20)).toBe(200);
  expect(nearestZero(peaks, 208, 20)).toBe(200);
  // Too far away: nothing changes.
  expect(nearestZero(peaks, 180, 5)).toBe(180);
  expect(nearestZero(peaks, 180.4, 0)).toBe(180);
  expect(nearestZero(peaks, 3, 5)).toBe(0);
  expect(nearestZero(peaks, 998, 5)).toBe(1000);
});

test('silence does not move a cut', () => {
  expect(nearestZero([buildPeaks(new Float32Array(1000))], 417, 50)).toBe(417);
});

test('the preview has one value for each bar', () => {
  const preview = previewOf([buildPeaks(wave(4800, 100, 0.5))], 48);
  expect(preview).toHaveLength(48);
  expect(Math.max(...preview)).toBeCloseTo(0.5);
});
