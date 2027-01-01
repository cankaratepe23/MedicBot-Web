import { expect, test } from 'vitest';
import {
  change, changesNothing, closeGroup, fadeAt, isSame, moveEnd, moveStart, newHistory, redo, select, setFadeIn, setFadeOut, setVolume,
  startingEdit, undo, untouched, type Edit,
} from './edit';

const sound = { length: 48_000, rate: 48_000 };

test('a new edit keeps everything and fades for 5 ms', () => {
  expect(startingEdit(sound)).toEqual({ start: 0, end: 48_000, fadeIn: 240, fadeOut: 240, volume: 0 });
  expect(changesNothing(startingEdit(sound), sound)).toBe(false);
  expect(changesNothing(untouched(sound), sound)).toBe(true);
});

test('a sound shorter than two fades gets shorter fades', () => {
  expect(startingEdit({ length: 300, rate: 48_000 })).toMatchObject({ fadeIn: 150, fadeOut: 150 });
});

test('the handles never cross and stay inside the sound', () => {
  const edit = { ...untouched(sound), start: 1000, end: 20_000 };
  expect(moveStart(edit, 30_000, sound).start).toBe(20_000 - 480);
  expect(moveStart(edit, -5, sound).start).toBe(0);
  expect(moveEnd(edit, 0, sound).end).toBe(1000 + 480);
  expect(moveEnd(edit, 1e9, sound).end).toBe(48_000);
  expect(moveStart(edit, 1234.4, sound).start).toBe(1234);
});

test('a selection can be dragged in both directions', () => {
  expect(select(untouched(sound), 9000, 2000, sound)).toMatchObject({ start: 2000, end: 9000 });
  expect(select(untouched(sound), 48_000, 48_000, sound)).toMatchObject({ start: 47_520, end: 48_000 });
});

test('fades shrink with the selection, and never overlap', () => {
  const edit: Edit = { start: 0, end: 10_000, fadeIn: 6000, fadeOut: 2000, volume: 0 };
  expect(moveEnd(edit, 4000, sound)).toMatchObject({ fadeIn: 3000, fadeOut: 1000 });
  expect(setFadeIn(edit, 1e9).fadeIn).toBe(8000);
  expect(setFadeOut(edit, 1e9).fadeOut).toBe(4000);
  expect(setFadeOut(edit, -4).fadeOut).toBe(0);
});

test('the fades start and end at exactly zero', () => {
  const edit: Edit = { start: 100, end: 1100, fadeIn: 200, fadeOut: 300, volume: 0 };
  expect([99, 100, 200, 300, 500, 799, 1099, 1100].map(i => Number(fadeAt(edit, i).toFixed(6)))).toEqual([0, 0, 0.5, 1, 1, 1, 0, 0]);
  for (let i = 101; i < 300; i++) expect(fadeAt(edit, i)).toBeGreaterThan(fadeAt(edit, i - 1));
  for (let i = 801; i < 1100; i++) expect(fadeAt(edit, i)).toBeLessThan(fadeAt(edit, i - 1));
});

test('the volume has limits and steps of 0.1 dB', () => {
  expect(setVolume(untouched(sound), 99).volume).toBe(12);
  expect(setVolume(untouched(sound), -3.14159).volume).toBe(-3.1);
  expect(Object.is(setVolume(untouched(sound), -0.01).volume, 0)).toBe(true);
});

test('one drag is one step for undo', () => {
  const first = untouched(sound);
  let history = newHistory(first);
  for (const start of [10, 20, 30]) history = change(history, { ...first, start }, 'drag 1', isSame);
  history = closeGroup(history);
  history = change(history, { ...first, start: 40 }, 'drag 2', isSame);
  expect(history.past.map(edit => edit.start)).toEqual([0, 30]);
  history = undo(undo(history));
  expect(history.present.start).toBe(0);
  expect(undo(history)).toEqual(history);
  history = redo(history);
  expect(history.present.start).toBe(30);
  history = change(history, { ...first, start: 7 }, null, isSame);
  expect(history.future).toEqual([]);
});

test('a drag back to where it began leaves no step', () => {
  const first = untouched(sound);
  let history = change(newHistory(first), { ...first, start: 10 }, 'drag', isSame);
  history = change(history, first, 'drag', isSame);
  expect(history.past).toEqual([]);
  // The same drag can still go on.
  expect(change(history, { ...first, start: 5 }, 'drag', isSame).past).toHaveLength(1);
  expect(change(history, first, null, isSame)).toBe(history);
});
