import { expect, test } from 'vitest';
import { startingEdit, type Edit } from './edit';
import { fileToSend, toChecked, type Item } from './items';
import { findProblems } from './names';

const rate = 44_100;
function item(seconds: number, change: Partial<Edit> | null, fileBytes = 1000): Item {
  const length = seconds * rate;
  const file = new File([new Uint8Array(fileBytes)], 'a.mp3');
  return {
    id: 1, file, name: 'a', aliases: [], tags: [], reading: 'ready', info: { seconds, length, rate, channels: 2, preview: [] },
    edit: change && { ...startingEdit({ length, rate }), ...change }, sending: 'no', error: null,
  };
}
const problemOf = (one: Item) => findProblems([toChecked(one)], new Set()).get(1)?.[0];

test('a long song that nobody changed goes as it is', async () => {
  const song = item(300, {});
  expect(toChecked(song)).toMatchObject({ isEdited: false, isWithoutFades: true, bytes: 1000 });
  expect(problemOf(song)).toMatchObject({ isBlocking: false });
  expect((await fileToSend(song)).file).toBe(song.file);
});

test('a long song that somebody changed has to become shorter', () => {
  expect(problemOf(item(300, { volume: 2 }))).toMatchObject({ isBlocking: true });
  expect(problemOf(item(300, { end: 290 * rate }))).toMatchObject({ isBlocking: true });
  expect(problemOf(item(300, { end: 200 * rate }))).toBe(undefined);
});

test('a short sound gets its fades', () => {
  expect(toChecked(item(10, {}))).toMatchObject({ isEdited: true, isWithoutFades: false });
  expect(toChecked(item(10, null))).toMatchObject({ isEdited: false, bytes: 1000 });
});
