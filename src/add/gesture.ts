import type { Target } from './view';

/**
 * Decides what fingers and the mouse mean in the waveform. One rule is above all others: a movement that started as one
 * thing never turns into another. After a pinch, for example, the finger that stays does nothing until all are lifted.
 * The only exception is a second finger that comes late: as long as no cut was moved, both still zoom.
 */
export interface PointerInput {
  kind: 'down' | 'move' | 'up' | 'cancel';
  id: number;
  x: number;
  y: number;
  isMouse: boolean;
  /** The handle under the pointer. Only read for 'down', like `isGrip`. */
  target?: Target | null;
  /** The pointer is where only the handle can be meant. Elsewhere, a finger that goes up or down scrolls the page. */
  isGrip?: boolean;
}

interface Point { id: number; x: number; y: number }

type Mode =
  | { kind: 'none' }
  /** Down, but it is not clear yet what it will be. */
  | { kind: 'pressed'; at: Point; isMouse: boolean; target: Target | null }
  /** `from` is null until the pointer really moves, so that touching a handle doesn't shift the cut. */
  | { kind: 'handle'; target: Target; down: Point; from: number | null }
  | { kind: 'pan'; at: Point }
  | { kind: 'select'; id: number; from: number }
  | { kind: 'pinch'; a: Point; b: Point }
  | { kind: 'ignore' };

export interface GestureState {
  mode: Mode;
  /** Every finger that is on the glass now. */
  down: number[];
}

export type GestureAction =
  | { do: 'grab'; target: Target }
  /** `by` counts from where the handle was grabbed. */
  | { do: 'drag'; target: Target; by: number; x: number }
  | { do: 'drop'; target: Target }
  | { do: 'pan'; by: number }
  | { do: 'zoom'; factor: number; x: number; by: number }
  | { do: 'select'; from: number; to: number }
  | { do: 'selected' }
  | { do: 'tap'; x: number };

export const noGesture: GestureState = { mode: { kind: 'none' }, down: [] };

const handleSlop = 3;
const touchSlop = 8;
const mouseSlop = 4;
const ignore: Mode = { kind: 'ignore' };

const distance = (a: Point, b: Point) => Math.max(24, Math.hypot(a.x - b.x, a.y - b.y));

export function gesture(state: GestureState, input: PointerInput): [GestureState, GestureAction | null] {
  const { kind, id, x, y } = input;
  const at = { id, x, y };
  const isEnd = kind === 'up' || kind === 'cancel';
  const down = isEnd ? state.down.filter(other => other !== id) : kind === 'down' ? [...state.down.filter(other => other !== id), id] : state.down;
  const go = (mode: Mode, action: GestureAction | null = null): [GestureState, GestureAction | null] =>
    [{ mode: down.length === 0 ? { kind: 'none' } : mode, down }, action];
  const { mode } = state;

  if (kind === 'down') {
    if (state.down.length === 0) {
      const { target = null, isGrip, isMouse } = input;
      return target && (isGrip || isMouse)
        ? go({ kind: 'handle', target, down: at, from: null }, { do: 'grab', target })
        : go({ kind: 'pressed', at, isMouse, target });
    }
    // Fingers rarely land at the same moment.
    if (mode.kind === 'pan' || (mode.kind === 'pressed' && !mode.isMouse)) return go({ kind: 'pinch', a: mode.at, b: at });
    if (mode.kind === 'handle' && mode.from === null) return go({ kind: 'pinch', a: mode.down, b: at }, { do: 'drop', target: mode.target });
    return go(mode);
  }

  switch (mode.kind) {
    case 'pressed': {
      if (id !== mode.at.id) return go(mode);
      if (kind === 'up') return go(ignore, { do: 'tap', x: mode.at.x });
      if (kind === 'cancel') return go(ignore);
      const dx = x - mode.at.x;
      const dy = y - mode.at.y;
      if (mode.isMouse) {
        return Math.abs(dx) < mouseSlop ? go(mode) : go({ kind: 'select', id, from: mode.at.x }, { do: 'select', from: mode.at.x, to: x });
      }
      if (Math.hypot(dx, dy) < touchSlop) return go(mode);
      // Mostly up or down is for the page. The browser scrolls it and sends 'cancel'.
      if (Math.abs(dx) <= Math.abs(dy)) return go(ignore);
      if (!mode.target) return go({ kind: 'pan', at });
      const from = mode.at.x + Math.sign(dx) * Math.min(Math.abs(dx), touchSlop);
      return go({ kind: 'handle', target: mode.target, down: mode.at, from }, { do: 'grab', target: mode.target });
    }
    case 'handle': {
      if (id !== mode.down.id) return go(mode);
      if (isEnd) return go(ignore, { do: 'drop', target: mode.target });
      const moved = x - mode.down.x;
      if (mode.from === null && Math.abs(moved) <= handleSlop) return go(mode);
      // Without the first few pixels, so that the handle doesn't jump.
      const from = mode.from ?? mode.down.x + Math.sign(moved) * handleSlop;
      return go({ ...mode, from }, { do: 'drag', target: mode.target, by: x - from, x });
    }
    case 'pan':
      if (id !== mode.at.id) return go(mode);
      return isEnd ? go(ignore) : go({ kind: 'pan', at }, { do: 'pan', by: x - mode.at.x });
    case 'select':
      if (id !== mode.id) return go(mode);
      return isEnd ? go(ignore, { do: 'selected' }) : go(mode, { do: 'select', from: mode.from, to: x });
    case 'pinch': {
      if (id !== mode.a.id && id !== mode.b.id) return go(mode);
      if (isEnd) return go(ignore);
      const next = id === mode.a.id ? { ...mode, a: at } : { ...mode, b: at };
      const middle = (next.a.x + next.b.x) / 2;
      return go(next, {
        do: 'zoom',
        factor: distance(next.a, next.b) / distance(mode.a, mode.b),
        x: middle,
        by: middle - (mode.a.x + mode.b.x) / 2,
      });
    }
    default:
      return go(mode);
  }
}

/** True when the browser must not scroll or zoom the page with these fingers. */
export const isOurs = ({ mode, down }: GestureState) =>
  down.length > 1 || mode.kind === 'handle' || mode.kind === 'pan' || mode.kind === 'pinch';
