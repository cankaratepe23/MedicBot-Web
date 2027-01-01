/** What is done to a sound. All positions are sample numbers; `end` is the first sample that is cut away again. */
export interface Edit {
  start: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  /** Volume in dB. */
  volume: number;
}

/** What an edit needs to know about the sound. */
export interface Extent {
  length: number;
  rate: number;
}

export const minVolume = -24;
export const maxVolume = 12;
/** Long enough to remove the pop of a cut, and too short to hear. */
const defaultFadeSeconds = 0.005;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export const toSamples = (seconds: number, { rate }: Extent) => Math.round(seconds * rate);

/** 10 ms, so that both handles never end up in the same place. */
export const shortest = (sound: Extent) => Math.min(sound.length, toSamples(0.01, sound));

export const untouched = (sound: Extent): Edit => ({ start: 0, end: sound.length, fadeIn: 0, fadeOut: 0, volume: 0 });

export function startingEdit(sound: Extent): Edit {
  const fade = toSamples(defaultFadeSeconds, sound);
  return fitFades({ ...untouched(sound), fadeIn: fade, fadeOut: fade });
}

export const isSame = (a: Edit, b: Edit) =>
  a.start === b.start && a.end === b.end && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut && a.volume === b.volume;

/** Then the original file can be sent, which sounds better than a new one. */
export const changesNothing = (edit: Edit, sound: Extent) => isSame(edit, untouched(sound));

/** Together the fades are never longer than the selection. Both become shorter by the same share. */
function fitFades(edit: Edit): Edit {
  const room = edit.end - edit.start;
  const total = edit.fadeIn + edit.fadeOut;
  if (total <= room) return edit;
  return { ...edit, fadeIn: Math.floor(edit.fadeIn * room / total), fadeOut: Math.floor(edit.fadeOut * room / total) };
}

export const moveStart = (edit: Edit, to: number, sound: Extent) =>
  fitFades({ ...edit, start: clamp(Math.round(to), 0, edit.end - shortest(sound)) });

export const moveEnd = (edit: Edit, to: number, sound: Extent) =>
  fitFades({ ...edit, end: clamp(Math.round(to), edit.start + shortest(sound), sound.length) });

export function select(edit: Edit, from: number, to: number, sound: Extent): Edit {
  const start = clamp(Math.round(Math.min(from, to)), 0, sound.length - shortest(sound));
  return fitFades({ ...edit, start, end: clamp(Math.round(Math.max(from, to)), start + shortest(sound), sound.length) });
}

export const setFadeIn = (edit: Edit, samples: number): Edit =>
  ({ ...edit, fadeIn: clamp(Math.round(samples), 0, edit.end - edit.start - edit.fadeOut) });

export const setFadeOut = (edit: Edit, samples: number): Edit =>
  ({ ...edit, fadeOut: clamp(Math.round(samples), 0, edit.end - edit.start - edit.fadeIn) });

export const setVolume = (edit: Edit, volume: number): Edit =>
  ({ ...edit, volume: clamp(Math.round(volume * 10) / 10 || 0, minVolume, maxVolume) });

export const toFactor = (volume: number) => 10 ** (volume / 20);

/** Starts and ends flat, so the fade itself has no corner that could be heard. */
const curve = (part: number) => 0.5 - 0.5 * Math.cos(Math.PI * part);

/** The fades at one sample, from 0 to 1, without the volume. The first and the last sample of a faded cut are exactly 0. */
export function fadeAt(edit: Edit, sample: number): number {
  const fromStart = sample - edit.start;
  const fromEnd = edit.end - 1 - sample;
  if (fromStart < 0 || fromEnd < 0) return 0;
  if (fromStart < edit.fadeIn) return curve(fromStart / edit.fadeIn);
  return fromEnd < edit.fadeOut ? curve(fromEnd / edit.fadeOut) : 1;
}

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** Changes of the same group, like all movements of one drag, are one step. */
  group: string | null;
}

export const newHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], group: null });

export function change<T>(history: History<T>, next: T, group: string | null, same: (a: T, b: T) => boolean): History<T> {
  if (group !== null && group === history.group) {
    // A drag that ends where it began leaves no step behind.
    return same(next, history.past[history.past.length - 1])
      ? { ...history, past: history.past.slice(0, -1), present: next, group: null }
      : { ...history, present: next };
  }
  return same(next, history.present)
    ? history
    : { past: [...history.past.slice(-199), history.present], present: next, future: [], group };
}

export const closeGroup = <T>(history: History<T>): History<T> => history.group === null ? history : { ...history, group: null };

export function undo<T>({ past, present, future }: History<T>): History<T> {
  return past.length === 0
    ? { past, present, future, group: null }
    : { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future], group: null };
}

export function redo<T>({ past, present, future }: History<T>): History<T> {
  return future.length === 0
    ? { past, present, future, group: null }
    : { past: [...past, present], present: future[0], future: future.slice(1), group: null };
}
