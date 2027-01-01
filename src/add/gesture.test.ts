import { expect, test } from 'vitest';
import { gesture, isOurs, noGesture, type GestureAction, type PointerInput } from './gesture';
import type { Target } from './view';

/** Plays a list of events and returns what happened. */
function run(events: [PointerInput['kind'], number, number, number?, Target?][], isMouse = false, isGrip = true) {
  let state = noGesture;
  const actions: GestureAction[] = [];
  for (const [kind, id, x, y = 100, target = null] of events) {
    const [next, action] = gesture(state, { kind, id, x, y, isMouse, target, isGrip });
    state = next;
    if (action) actions.push(action);
  }
  return { state, actions, names: actions.map(action => action.do) };
}

test('a short touch is a tap, also when the finger trembles', () => {
  expect(run([['down', 1, 50], ['move', 1, 54, 103], ['up', 1, 54]]).actions).toEqual([{ do: 'tap', x: 50 }]);
});

test('a finger sideways scrolls the waveform', () => {
  const { actions, state } = run([['down', 1, 200], ['move', 1, 185], ['move', 1, 170], ['move', 1, 175], ['up', 1, 175]]);
  expect(actions).toEqual([{ do: 'pan', by: -15 }, { do: 'pan', by: 5 }]);
  expect(state).toEqual(noGesture);
});

test('a finger that goes up or down belongs to the page until it is lifted', () => {
  const { actions, state } = run([['down', 1, 200, 100], ['move', 1, 203, 120], ['move', 1, 300, 120]]);
  expect(actions).toEqual([]);
  expect(isOurs(state)).toBe(false);
});

test('the browser takes the finger for scrolling', () => {
  expect(run([['down', 1, 200], ['cancel', 1, 200]])).toMatchObject({ actions: [], state: noGesture });
});

test('a handle moves only after a real movement, and without a jump', () => {
  const { actions } = run([['down', 1, 100, 100, 'start'], ['move', 1, 102], ['move', 1, 104], ['move', 1, 110], ['up', 1, 110]]);
  expect(actions).toEqual([
    { do: 'grab', target: 'start' }, { do: 'drag', target: 'start', by: 1, x: 104 }, { do: 'drag', target: 'start', by: 7, x: 110 }, { do: 'drop', target: 'start' },
  ]);
});

test('a second finger does not disturb a handle', () => {
  const { names, state } = run([['down', 1, 100, 100, 'end'], ['move', 1, 110], ['down', 2, 200], ['move', 2, 250], ['move', 1, 120], ['up', 1, 120], ['move', 2, 20]]);
  expect(names).toEqual(['grab', 'drag', 'drag', 'drop']);
  expect(state.mode.kind).toBe('ignore');
});

test('two fingers zoom around their middle', () => {
  const { actions } = run([['down', 1, 100], ['down', 2, 200], ['move', 2, 300], ['move', 1, 50]]);
  expect(actions).toEqual([
    { do: 'zoom', factor: 2, x: 200, by: 50 },
    { do: 'zoom', factor: 1.25, x: 175, by: -25 },
  ]);
});

test('after a pinch, the finger that stays does nothing', () => {
  const { names, state } = run([['down', 1, 100], ['down', 2, 200], ['move', 2, 300], ['up', 2, 300], ['move', 1, 10], ['up', 1, 10]]);
  expect(names).toEqual(['zoom']);
  expect(state).toEqual(noGesture);
});

test('a second finger that comes late still zooms, as long as no cut was moved', () => {
  const late = run([['down', 1, 200], ['move', 1, 180], ['move', 1, 170], ['down', 2, 270], ['move', 2, 370], ['up', 2, 370], ['move', 1, 20]]);
  expect(late.actions).toEqual([{ do: 'pan', by: -10 }, { do: 'zoom', factor: 2, x: 270, by: 50 }]);
  // The handle that was touched first is let go.
  expect(run([['down', 1, 100, 100, 'start'], ['down', 2, 200, 100, 'end'], ['move', 2, 260]]).names).toEqual(['grab', 'drop', 'zoom']);
});

test('on the line of a cut, a finger sideways moves it, and up or down belongs to the page', () => {
  const onLine = (...events: Parameters<typeof run>[0]) => run(events, false, false);
  const { actions } = onLine(['down', 1, 100, 100, 'end'], ['move', 1, 95, 103], ['move', 1, 88, 106], ['move', 1, 70, 200], ['up', 1, 70]);
  expect(actions).toEqual([{ do: 'grab', target: 'end' }, { do: 'drag', target: 'end', by: -22, x: 70 }, { do: 'drop', target: 'end' }]);
  const swipe = onLine(['down', 1, 100, 100, 'end'], ['move', 1, 97, 80], ['move', 1, 40, 60]);
  expect(swipe.actions).toEqual([]);
  expect(isOurs(swipe.state)).toBe(false);
  expect(onLine(['down', 1, 100, 100, 'end'], ['up', 1, 100]).names).toEqual(['tap']);
  expect(onLine(['down', 1, 100, 100, 'end'], ['down', 2, 200], ['move', 2, 260]).names).toEqual(['zoom']);
});

test('the mouse selects, and a click sets the place to play from', () => {
  expect(run([['down', 1, 100], ['move', 1, 150], ['move', 1, 90], ['up', 1, 90]], true).actions).toEqual([
    { do: 'select', from: 100, to: 150 }, { do: 'select', from: 100, to: 90 }, { do: 'selected' },
  ]);
  expect(run([['down', 1, 100], ['move', 1, 102], ['up', 1, 102]], true).names).toEqual(['tap']);
});
