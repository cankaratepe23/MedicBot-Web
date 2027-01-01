/** 1.25 becomes "0:01.250". */
export function formatTime(seconds: number, decimals = 3): string {
  const factor = 10 ** decimals;
  const rounded = Math.round(Math.max(0, seconds) * factor);
  const whole = Math.floor(rounded / factor);
  const minutes = Math.floor(whole / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return `${minutes}:${rest}${decimals > 0 ? `.${String(rounded % factor).padStart(decimals, '0')}` : ''}`;
}

/** For a screen reader, which reads "0:01.250" as a mess. */
export function spokenTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = `${Number((seconds - minutes * 60).toFixed(3))} seconds`;
  return minutes > 0 ? `${minutes} min ${rest}` : rest;
}

export const formatMs = (ms: number) => ms >= 1000 ? `${Number((ms / 1000).toFixed(2))} s` : `${Number(ms.toFixed(ms < 10 ? 1 : 0))} ms`;

export interface RulerStep { seconds: number; decimals: number; parts: number }

/** The smallest sensible distance between two times on the ruler that leaves room for the text. */
export function rulerStep(secondsPerPixel: number, minPixels: number): RulerStep {
  const wanted = secondsPerPixel * minPixels;
  for (const seconds of [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200]) {
    if (wanted <= 0.5) break;
    if (seconds >= wanted) return { seconds, decimals: 0, parts: seconds % 15 === 0 ? 3 : seconds === 2 ? 4 : 5 };
  }
  const power = Math.floor(Math.log10(wanted) + 1e-9);
  for (const factor of [1, 2, 5, 10]) {
    const seconds = factor * 10 ** power;
    if (seconds >= wanted * 0.999999) {
      const decimals = Math.max(0, factor === 10 ? -power - 1 : -power);
      return { seconds, decimals, parts: factor === 2 ? 4 : 5 };
    }
  }
  return { seconds: 1, decimals: 0, parts: 5 };
}

/** Lengths for the fade sliders. Equal steps of 1 ms would make the useful short lengths impossible to hit. */
const stops = [0, 1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200, 300, 500, 700, 1000, 1500, 2000, 3000, 5000, 7000, 10_000, 15_000, 20_000, 30_000, 60_000, 120_000, 300_000, 600_000];

export function fadeStops(maxMs: number): number[] {
  const useful = stops.filter(stop => stop < maxMs);
  return [...useful, maxMs];
}

export function nearestStop(all: number[], ms: number): number {
  let best = 0;
  all.forEach((stop, i) => { if (Math.abs(stop - ms) < Math.abs(all[best] - ms)) best = i; });
  return best;
}
