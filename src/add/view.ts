import type { Edit } from './edit';

/** Which part of the sound is on the screen. `scale` is samples per CSS pixel; both can be fractions. */
export interface View {
  start: number;
  scale: number;
}

/** Empty space left and right of the sound, so that the handles are never at the very edge of a phone. */
export const inset = 20;
/** At most this many pixels per sample: then single samples are easy to see and to hit. */
const closest = 1 / 16;

export const fullScale = (length: number, width: number) => length / Math.max(1, width - 2 * inset);

export function clampView({ start, scale }: View, length: number, width: number): View {
  const full = fullScale(length, width);
  const fitted = Math.max(Math.min(closest, full), Math.min(full, scale));
  const margin = inset * fitted;
  const last = Math.max(-margin, length + margin - width * fitted);
  return { scale: fitted, start: Math.max(-margin, Math.min(last, start)) };
}

export const wholeView = (length: number, width: number) => clampView({ start: 0, scale: Infinity }, length, width);
export const isWhole = (view: View, length: number, width: number) => view.scale >= fullScale(length, width) * 0.9999;

export const toX = (view: View, sample: number) => (sample - view.start) / view.scale;
export const toSample = (view: View, x: number) => view.start + x * view.scale;

/** What is at `x` stays there. */
export const zoomAt = (view: View, factor: number, x: number, length: number, width: number): View => {
  const { scale } = clampView({ start: 0, scale: view.scale / factor }, length, width);
  return clampView({ scale, start: toSample(view, x) - x * scale }, length, width);
};

export const pan = (view: View, pixels: number, length: number, width: number): View =>
  clampView({ ...view, start: view.start - pixels * view.scale }, length, width);

/** Shows a range with a little space around it. */
export function showRange(start: number, end: number, length: number, width: number): View {
  const space = Math.max(inset, width * 0.08);
  const scale = (end - start) / (width - 2 * space);
  const { scale: fitted } = clampView({ start: 0, scale }, length, width);
  return clampView({ scale: fitted, start: (start + end - width * fitted) / 2 }, length, width);
}

/** Scrolls only when the sample is not on the screen, or too close to its edge. */
export function reveal(view: View, sample: number, length: number, width: number): View {
  const x = toX(view, sample);
  const edge = Math.min(40, width / 4);
  if (x >= edge && x <= width - edge) return view;
  return clampView({ ...view, start: sample - view.scale * width / 2 }, length, width);
}

/** While playing: turns the page when the line comes close to the right edge, or is not visible. */
export function follow(view: View, sample: number, length: number, width: number): View {
  const x = toX(view, sample);
  if (x >= 0 && x <= width * 0.92) return view;
  return clampView({ ...view, start: sample - view.scale * width * 0.08 }, length, width);
}

/** How fast the view moves, in pixels per frame, while a handle is held at the edge. */
export function edgeSpeed(x: number, width: number): number {
  const zone = 28;
  if (x < zone) return Math.max(-14, (x - zone) / 2);
  return x > width - zone ? Math.min(14, (x - width + zone) / 2) : 0;
}

export type Target = 'start' | 'end' | 'fadeIn' | 'fadeOut';

/** Where a handle is drawn and where a finger finds it. */
export interface HandleBox {
  x: number;
  left: number;
  right: number;
  isVisible: boolean;
}

export const touchSize = 44;

/** Both boxes keep their full width: close together they move apart, and at the edge they move inwards. */
function pair(first: number, second: number, width: number): [HandleBox, HandleBox] {
  const half = touchSize / 2;
  let left = first - half;
  let right = second - half;
  const missing = touchSize - (right - left);
  if (missing > 0) {
    left -= missing / 2;
    right += missing / 2;
  }
  const isVisible = (x: number) => x >= -half && x <= width + half;
  const areBothVisible = isVisible(first) && isVisible(second);
  // Next to each other at an edge, the outer box gets the edge and the inner box the place beside it.
  left = Math.max(0, Math.min(width - touchSize * (areBothVisible ? 2 : 1), left));
  right = Math.min(width - touchSize, Math.max(areBothVisible ? left + touchSize : 0, right));
  return [
    { x: first, left, right: left + touchSize, isVisible: isVisible(first) },
    { x: second, left: right, right: right + touchSize, isVisible: isVisible(second) },
  ];
}

export type Handles = Record<Target, HandleBox>;

export function placeHandles(edit: Edit, view: View, width: number): Handles {
  const [start, end] = pair(toX(view, edit.start), toX(view, edit.end), width);
  const [fadeIn, fadeOut] = pair(toX(view, edit.start + edit.fadeIn), toX(view, edit.end - edit.fadeOut), width);
  return { start, end, fadeIn, fadeOut };
}

/** The knobs of the fades have the top of the waveform for themselves, the cut handles the rest and the strip below. */
export const fadeZone = touchSize;
/** From the top of the waveform to the middle of a fade knob. */
export const knobY = 14;

/** `y` counts from the top of the waveform, without the ruler. `height` is the waveform without the strip below it. */
export function hitTest(handles: Handles, x: number, y: number, height: number, isMouse: boolean): Target | null {
  if (y < 0) return null;
  const inBox = (target: Target) => handles[target].isVisible && x >= handles[target].left && x < handles[target].right;
  const near = (target: Target, reach: number) => handles[target].isVisible && Math.abs(handles[target].x - x) <= reach;
  if (!isMouse) {
    const pairOfZone = y < fadeZone ? ['fadeIn', 'fadeOut'] as const : ['start', 'end'] as const;
    return pairOfZone.find(inBox) ?? null;
  }
  // A mouse is exact. Most of the waveform stays free to drag a new selection.
  if (y > height) return (['start', 'end'] as const).find(inBox) ?? null;
  if (Math.abs(y - knobY) <= 12) {
    const knob = closestOf(['fadeIn', 'fadeOut'], handles, x);
    if (near(knob, 12)) return knob;
  }
  const line = closestOf(['start', 'end'], handles, x);
  return near(line, 7) ? line : null;
}

function closestOf(targets: [Target, Target], handles: Handles, x: number): Target {
  const [a, b] = targets;
  const distance = Math.abs(handles[a].x - x) - Math.abs(handles[b].x - x);
  // In the same place, the side of the mouse decides, so both can be pulled apart again.
  return distance < 0 || (distance === 0 && x <= handles[a].x) ? a : b;
}
