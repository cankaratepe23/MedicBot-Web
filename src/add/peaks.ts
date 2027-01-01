import { fadeAt, toFactor, type Edit } from './edit';

/** The lowest and highest sample and the energy of each block of a fixed size. */
interface Level {
  size: number;
  min: Float32Array;
  max: Float32Array;
  energy: Float32Array;
}

export interface Peaks {
  samples: Float32Array;
  /** From large blocks to small ones. */
  levels: Level[];
}

const smallestBlock = 128;
const growth = 8;

/** Prepares the waveform once, so that drawing any part at any zoom reads only a few numbers per pixel. */
export function buildPeaks(samples: Float32Array): Peaks {
  const levels: Level[] = [];
  let count = Math.floor(samples.length / smallestBlock);
  if (count > 0) {
    const level = newLevel(smallestBlock, count);
    for (let block = 0, i = 0; block < count; block++) {
      let min = Infinity, max = -Infinity, energy = 0;
      for (const end = i + smallestBlock; i < end; i++) {
        const value = samples[i];
        if (value < min) min = value;
        if (value > max) max = value;
        energy += value * value;
      }
      level.min[block] = min;
      level.max[block] = max;
      level.energy[block] = energy;
    }
    levels.push(level);
  }
  while ((count = Math.floor(count / growth)) > 0) {
    const from = levels[0];
    const level = newLevel(from.size * growth, count);
    for (let block = 0, i = 0; block < count; block++) {
      let min = Infinity, max = -Infinity, energy = 0;
      for (const end = i + growth; i < end; i++) {
        min = Math.min(min, from.min[i]);
        max = Math.max(max, from.max[i]);
        energy += from.energy[i];
      }
      level.min[block] = min;
      level.max[block] = max;
      level.energy[block] = energy;
    }
    levels.unshift(level);
  }
  return { samples, levels };
}

const newLevel = (size: number, count: number): Level =>
  ({ size, min: new Float32Array(count), max: new Float32Array(count), energy: new Float32Array(count) });

export interface Range { min: number; max: number; rms: number }

/** Exact for any range: whole blocks where they fit, single samples at both ends. */
export function measure({ samples, levels }: Peaks, from: number, to: number): Range {
  const start = Math.max(0, from);
  const end = Math.min(samples.length, to);
  if (start >= end) return { min: 0, max: 0, rms: 0 };
  let min = Infinity, max = -Infinity, energy = 0;
  let i = start;
  while (i < end) {
    let level: Level | undefined;
    for (const candidate of levels) {
      if (i % candidate.size === 0 && i + candidate.size <= end) { level = candidate; break; }
    }
    if (level) {
      const block = i / level.size;
      if (level.min[block] < min) min = level.min[block];
      if (level.max[block] > max) max = level.max[block];
      energy += level.energy[block];
      i += level.size;
      continue;
    }
    const stop = Math.min(end, (Math.floor(i / smallestBlock) + 1) * smallestBlock);
    for (; i < stop; i++) {
      const value = samples[i];
      if (value < min) min = value;
      if (value > max) max = value;
      energy += value * value;
    }
  }
  return { min, max, rms: Math.sqrt(energy / (end - start)) };
}

/** Both channels in one picture: the outermost of both, because that is what clips. */
export function measureAll(channels: Peaks[], from: number, to: number): Range {
  const all = { min: Infinity, max: -Infinity, rms: 0 };
  for (const channel of channels) {
    const { min, max, rms } = measure(channel, from, to);
    all.min = Math.min(all.min, min);
    all.max = Math.max(all.max, max);
    all.rms += rms * rms;
  }
  all.rms = Math.sqrt(all.rms / channels.length);
  return all;
}

/** The highest value of the selection with its fades, before the volume. */
export function loudest(channels: Peaks[], edit: Edit): number {
  let peak = 0;
  const fadeInEnd = edit.start + edit.fadeIn;
  const fadeOutStart = edit.end - edit.fadeOut;
  for (const channel of channels) {
    const { min, max } = measure(channel, fadeInEnd, fadeOutStart);
    peak = Math.max(peak, max, -min);
    peak = loudestInFade(channel, edit, edit.start, fadeInEnd, peak);
    peak = loudestInFade(channel, edit, fadeOutStart, edit.end, peak);
  }
  return peak;
}

/**
 * The highest value in a part where the fade only rises or only falls, or `peak` when that is higher. A fade can be
 * minutes long and this runs for every movement of a drag, so parts that can't be louder than `peak` are skipped.
 */
function loudestInFade(channel: Peaks, edit: Edit, from: number, to: number, peak: number): number {
  if (from >= to) return peak;
  const { min, max } = measure(channel, from, to);
  const first = fadeAt(edit, from);
  const last = fadeAt(edit, to - 1);
  if (Math.max(max, -min) * Math.max(first, last) <= peak) return peak;
  if (to - from <= smallestBlock) {
    for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(channel.samples[i]) * fadeAt(edit, i));
    return peak;
  }
  // Where the blocks of the levels begin, `measure` is fast.
  const middle = Math.round((from + to) / 2 / smallestBlock) * smallestBlock;
  const halves = [[from, middle], [middle, to]];
  // The louder half first, because then more of the other one can be skipped.
  if (last > first) halves.reverse();
  for (const [a, b] of halves) peak = loudestInFade(channel, edit, a, b, peak);
  return peak;
}

/** Rounded down to 0.1 dB, so that the result never clips. Silence has no such volume. */
export function loudestVolume(channels: Peaks[], edit: Edit): number | null {
  const peak = loudest(channels, edit);
  return peak > 0 ? Math.floor(-20 * Math.log10(peak) * 10 + 1e-6) / 10 : null;
}

export const clips = (channels: Peaks[], edit: Edit) => loudest(channels, edit) * toFactor(edit.volume) > 1.0001;

/** A few values for the small picture in the list, each from 0 to 1. */
export function previewOf(channels: Peaks[], count: number): number[] {
  const length = channels[0].samples.length;
  return Array.from({ length: count }, (_, i) => {
    const { min, max } = measureAll(channels, Math.floor(i * length / count), Math.ceil((i + 1) * length / count));
    return Math.min(1, Math.max(max, -min));
  });
}

/**
 * The place nearest to `at` where the wave goes through zero, at most `reach` samples away. A cut there makes the
 * smallest jump. Without such a place, `at` itself.
 */
export function nearestZero(channels: Peaks[], at: number, reach: number): number {
  const length = channels[0].samples.length;
  const value = (i: number) => channels.reduce((sum, { samples }) => sum + samples[i], 0);
  const isZero = (i: number) => {
    if (i <= 0 || i >= length) return i === 0 || i === length;
    const here = value(i);
    const before = value(i - 1);
    if (here === 0) return true;
    // Of the two samples around the crossing, the one closer to zero is the first that stays.
    if (before * here < 0 && Math.abs(here) <= Math.abs(before)) return true;
    return i + 1 < length && here * value(i + 1) < 0 && Math.abs(here) < Math.abs(value(i + 1));
  };
  const from = Math.round(at);
  for (let distance = 0; distance <= reach; distance++) {
    if (isZero(from - distance)) return from - distance;
    if (isZero(from + distance)) return from + distance;
  }
  return from;
}
