import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { drawFades, drawRuler, drawWave, lookOf, prepare } from './draw';
import { moveEnd, moveStart, select, setFadeIn, setFadeOut, type Edit } from './edit';
import { gesture, isOurs, noGesture, type GestureAction, type PointerInput } from './gesture';
import { nearestZero } from './peaks';
import type { Player } from './player';
import type { Sound } from './sounds';
import { formatMs, formatTime, spokenTime } from './time';
import {
  clampView, edgeSpeed, follow, hitTest, isWhole, pan, placeHandles, reveal, toSample, toX, touchSize, wholeView, zoomAt,
  type HandleBox, type Target, type View,
} from './view';

const rulerHeight = 22;
/** Below the waveform, for the grips of the cut handles. A finger there doesn't cover the cut. */
const stripHeight = 44;
/** With less height for each channel, both are drawn into one picture. */
const laneMinHeight = 90;

interface Props {
  sound: Sound;
  edit: Edit;
  /** Null until the width is known. */
  view: View | null;
  onView: (view: View) => void;
  onWidth: (width: number) => void;
  /** Changes with the same group are one step for undo. */
  onEdit: (edit: Edit, group: string) => void;
  onEditEnd: () => void;
  onGrab: (target: Target) => void;
  /** Where playing starts, or null for the start of the selection. */
  cursor: number | null;
  onSeek: (sample: number) => void;
  player: Player;
  isPlaying: boolean;
  clock: RefObject<HTMLElement | null>;
}

interface Drag { target: Target; x: number }

let nextGroup = 1;

export function Waveform(props: Props) {
  const { sound, edit, view, cursor, isPlaying } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Target | null>(null);
  const isGrabbing = useRef(false);

  // The listeners below are added once, and always read the newest values here.
  const live = useRef({ ...props, size });
  live.current = { ...props, size };
  const setView = (next: View) => {
    // Several events can come before React draws again.
    live.current.view = next;
    live.current.onView(next);
  };

  useLayoutEffect(() => {
    const measure = () => {
      const { clientWidth: width, clientHeight } = box.current!;
      const height = clientHeight - rulerHeight - stripHeight;
      const { size: old, view: shown, sound: { length } } = live.current;
      if (width === 0 || (old?.width === width && old.height === height)) return;
      live.current.size = { width, height };
      setSize({ width, height });
      live.current.onWidth(width);
      setView(!shown || !old || isWhole(shown, length, old.width) ? wholeView(length, width) : clampView(shown, length, width));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!size || !view) return;
    const look = lookOf(box.current!);
    const context = prepare(canvas.current!, size.width, rulerHeight + size.height);
    const area = { top: rulerHeight, width: size.width, height: size.height };
    drawRuler(context, view, sound.rate, sound.length, look, size.width, rulerHeight);
    drawWave(context, sound.peaks, edit, view, look, area, size.height >= laneMinHeight * 2);
    drawFades(context, edit, view, look, area);
  }, [sound, edit, view, size]);

  // The line that runs along while playing. It moves without React, 60 times per second.
  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let isFollowing = true;
    let lastView = live.current.view;
    const step = () => {
      frame = requestAnimationFrame(step);
      const { view: shown, size: room, player, sound: { length, rate }, clock } = live.current;
      const at = player.position();
      line.current!.hidden = at === null;
      if (at === null || !shown || !room) return;
      // Somebody who looks at another place meanwhile wants to stay there.
      if (shown !== lastView) isFollowing = false;
      const next = isFollowing && !isWhole(shown, length, room.width) ? follow(shown, at, length, room.width) : shown;
      if (next !== shown) setView(next);
      lastView = next;
      const x = toX(next, at);
      line.current!.hidden = x < 0 || x > room.width;
      line.current!.style.transform = `translateX(${x}px)`;
      if (clock.current) clock.current.textContent = formatTime(at / rate);
    };
    step();
    return () => {
      cancelAnimationFrame(frame);
      if (line.current) line.current.hidden = true;
    };
  }, [isPlaying]);

  useEffect(() => {
    const element = box.current!;
    let state = noGesture;
    let group = '';
    /** The edit and the place of the handle when it was grabbed. */
    let base: { edit: Edit; x: number } | null = null;
    let last: GestureAction | null = null;
    let scrolling = 0;

    const sampleOf = (x: number) => toSample(live.current.view!, x);
    const snap = (sample: number) => {
      const { view: shown, sound: { peaks, rate } } = live.current;
      return nearestZero(peaks, sample, Math.floor(Math.min(4 * shown!.scale, rate * 0.002)));
    };

    const act = (action: GestureAction) => {
      const { view: shown, size: room, sound: current, edit: now, onEdit, onEditEnd, onSeek, onGrab } = live.current;
      if (!shown || !room) return;
      const { length } = current;
      last = action;
      switch (action.do) {
        case 'grab':
          group = `drag ${nextGroup++}`;
          base = { edit: now, x: placeHandles(now, shown, room.width)[action.target].x };
          onGrab(action.target);
          // The view must not move to the handle now, because the handle would leave the finger.
          isGrabbing.current = true;
          element.querySelector<HTMLElement>(`[data-handle=${action.target}]`)?.focus({ preventScroll: true });
          isGrabbing.current = false;
          setDrag({ target: action.target, x: base.x });
          break;
        case 'drag': {
          const x = base!.x + action.by;
          const sample = sampleOf(x);
          const { edit: from } = base!;
          onEdit(action.target === 'start' ? moveStart(from, snap(sample), current)
            : action.target === 'end' ? moveEnd(from, snap(sample), current)
            : action.target === 'fadeIn' ? setFadeIn(from, sample - from.start)
            : setFadeOut(from, from.end - sample), group);
          setDrag({ target: action.target, x });
          scrollAtEdge();
          break;
        }
        case 'drop':
        case 'selected':
          base = null;
          setDrag(null);
          onEditEnd();
          break;
        case 'select': {
          // The view can scroll meanwhile, so the first end is remembered as a sample.
          if (!base) {
            group = `drag ${nextGroup++}`;
            base = { edit: now, x: sampleOf(action.from) };
          }
          const to = sampleOf(action.to);
          onEdit(select(base.edit, snap(base.x), snap(to), current), group);
          setDrag({ target: to < base.x ? 'start' : 'end', x: action.to });
          scrollAtEdge();
          break;
        }
        case 'pan':
          setView(pan(shown, action.by, length, room.width));
          break;
        case 'zoom':
          setView(pan(zoomAt(shown, action.factor, action.x, length, room.width), action.by, length, room.width));
          break;
        case 'tap':
          onSeek(sampleOf(action.x));
      }
    };

    /** A handle that is held at the edge scrolls the waveform. */
    const scrollAtEdge = () => {
      if (scrolling) return;
      const step = () => {
        scrolling = 0;
        const { view: shown, size: room, sound: { length } } = live.current;
        if (!shown || !room || !last || (last.do !== 'drag' && last.do !== 'select')) return;
        const x = last.do === 'drag' ? last.x : last.to;
        const by = last.do === 'drag' ? last.by : last.to - last.from;
        const speed = edgeSpeed(x, room.width);
        if (speed === 0 || Math.sign(speed) !== Math.sign(by)) return;
        const next = pan(shown, -speed, length, room.width);
        if (next.start === shown.start) return;
        setView(next);
        act(last);
      };
      scrolling = requestAnimationFrame(step);
    };

    const pointOf = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    };
    const targetAt = (event: PointerEvent) => {
      const { view: shown, size: room, edit: now } = live.current;
      if (!shown || !room) return null;
      const { x, y } = pointOf(event);
      return hitTest(placeHandles(now, shown, room.width), x, y - rulerHeight, room.height, event.pointerType === 'mouse');
    };
    const send = (kind: PointerInput['kind'], event: PointerEvent) => {
      const point = pointOf(event);
      const [next, action] = gesture(state, {
        kind, id: event.pointerId, ...point, isMouse: event.pointerType === 'mouse', target: kind === 'down' ? targetAt(event) : null,
        isGrip: point.y > rulerHeight + (live.current.size?.height ?? 0),
      });
      state = next;
      if (action) act(action);
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      // Then the keyboard works for the waveform, and not for the field that was used before.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      element.setPointerCapture(event.pointerId);
      send('down', event);
    };
    const onMove = (event: PointerEvent) => {
      if (state.down.includes(event.pointerId)) send('move', event);
      else if (event.pointerType === 'mouse') setHover(targetAt(event));
    };
    const onUp = (event: PointerEvent) => { if (state.down.includes(event.pointerId)) send('up', event); };
    const onCancel = (event: PointerEvent) => { if (state.down.includes(event.pointerId)) send('cancel', event); };
    const onTouch = (event: TouchEvent) => {
      if ((isOurs(state) || event.touches.length > 1) && event.cancelable) event.preventDefault();
    };
    const onWheel = (event: WheelEvent) => {
      const { view: shown, size: room, sound: { length } } = live.current;
      if (!shown || !room) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? room.width : 1;
      const isSideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        // A trackpad sends many small steps for a pinch, and a mouse wheel a few large ones.
        const amount = Math.max(-50, Math.min(50, event.deltaY * unit));
        setView(zoomAt(shown, Math.exp(-amount * 0.01), pointOf(event as unknown as PointerEvent).x, length, room.width));
      } else if (!isWhole(shown, length, room.width)) {
        event.preventDefault();
        setView(pan(shown, -(isSideways ? event.deltaX : event.deltaY) * unit, length, room.width));
      } else if (isSideways) {
        // Otherwise a trackpad would go back to the last page.
        event.preventDefault();
      }
    };
    // Safari sends these for a pinch, and zooms the whole page when nobody stops it.
    let lastPinch = 1;
    const onPinch = (event: Event) => {
      event.preventDefault();
      const { scale, clientX } = event as Event & { scale: number; clientX: number };
      const { view: shown, size: room, sound: { length } } = live.current;
      if (event.type === 'gesturechange' && state.down.length === 0 && shown && room) {
        setView(zoomAt(shown, scale / lastPinch, clientX - element.getBoundingClientRect().left, length, room.width));
      }
      lastPinch = scale;
    };
    // Keeps the focus where onDown put it.
    const onMouseDown = (event: MouseEvent) => event.preventDefault();

    const stop = new AbortController();
    const active = { signal: stop.signal, passive: false };
    element.addEventListener('pointerdown', onDown, active);
    element.addEventListener('pointermove', onMove, active);
    element.addEventListener('pointerup', onUp, active);
    element.addEventListener('pointercancel', onCancel, active);
    element.addEventListener('pointerleave', () => setHover(null), active);
    element.addEventListener('touchstart', onTouch, active);
    element.addEventListener('touchmove', onTouch, active);
    element.addEventListener('wheel', onWheel, active);
    element.addEventListener('mousedown', onMouseDown, active);
    element.addEventListener('contextmenu', event => { if (state.down.length > 0) event.preventDefault(); }, active);
    element.addEventListener('gesturestart', onPinch, active);
    element.addEventListener('gesturechange', onPinch, active);
    return () => {
      stop.abort();
      cancelAnimationFrame(scrolling);
    };
  }, []);

  const showSample = (sample: number) => {
    if (view && size) setView(reveal(view, sample, sound.length, size.width));
  };

  const ms = (samples: number) => samples / sound.rate * 1000;
  const onKey = (target: Target) => (event: KeyboardEvent) => {
    const step = Math.round(sound.rate / 1000) * (event.shiftKey ? 10 : 1);
    // Left and right move the handle to that side. The length of a fade out grows to the left.
    const { key } = event;
    const side = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
    const amount = key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : target === 'fadeOut' ? -side : side;
    const far = key === 'Home' ? -sound.length : key === 'End' ? sound.length : 0;
    if (event.ctrlKey || event.metaKey || event.altKey || (amount === 0 && far === 0)) return;
    event.preventDefault();
    const by = far || amount * step;
    const next = target === 'start' ? moveStart(edit, edit.start + by, sound)
      : target === 'end' ? moveEnd(edit, edit.end + by, sound)
      : target === 'fadeIn' ? setFadeIn(edit, edit.fadeIn + by)
      : setFadeOut(edit, edit.fadeOut + by);
    // Holding a key is one step for undo.
    props.onEdit(next, `key ${target}`);
    showSample(placeOf(target, next));
  };

  const handles = size && view ? placeHandles(edit, view, size.width) : null;
  const slider = (target: Target, label: string, value: number, max: number, text: string) => (
    <div
      role='slider' tabIndex={0} data-handle={target}
      className={`handle handle--${target === 'fadeIn' || target === 'fadeOut' ? 'fade' : 'cut'}${drag?.target === target ? ' is-held' : ''}`}
      style={handles ? place(handles[target]) : undefined}
      aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(value)} aria-valuetext={text}
      onKeyDown={onKey(target)} onKeyUp={props.onEditEnd}
      onFocus={() => { if (!isGrabbing.current) { props.onGrab(target); showSample(placeOf(target, edit)); } }}>
      {handles?.[target].isVisible && <HandleMarks box={handles[target]} isFade={target === 'fadeIn' || target === 'fadeOut'} />}
    </div>
  );
  const room = edit.end - edit.start;
  const total = ms(sound.length);

  return (
    <div className='wave' ref={box} style={{ cursor: hover || drag ? 'ew-resize' : 'text' }}>
      <canvas ref={canvas} className='wave__canvas' aria-hidden='true' />
      {cursor !== null && view && size && isOnScreen(toX(view, cursor), size.width) && (
        <div className='wave__cursor' style={{ transform: `translateX(${toX(view, cursor)}px)` }} />
      )}
      <div ref={line} className='wave__line' hidden />
      {slider('start', 'Start of the part you keep', ms(edit.start), total, spokenTime(edit.start / sound.rate))}
      {slider('end', 'End of the part you keep', ms(edit.end), total, spokenTime(edit.end / sound.rate))}
      {slider('fadeIn', 'Length of the fade in', ms(edit.fadeIn), ms(room - edit.fadeOut), formatMs(ms(edit.fadeIn)))}
      {slider('fadeOut', 'Length of the fade out', ms(edit.fadeOut), ms(room - edit.fadeIn), formatMs(ms(edit.fadeOut)))}
      {drag && view && size && <Loupe sound={sound} edit={edit} view={view} drag={drag} width={size.width} box={box} />}
    </div>
  );
}

const isOnScreen = (x: number, width: number) => x >= 0 && x <= width;
/** A handle outside the screen can still get the focus from the keyboard, but takes no fingers. */
const place = ({ left, isVisible }: HandleBox): CSSProperties =>
  ({ transform: `translateX(${left}px)`, width: touchSize, opacity: isVisible ? 1 : 0, pointerEvents: isVisible ? 'auto' : 'none' });

function placeOf(target: Target, edit: Edit): number {
  return target === 'start' ? edit.start : target === 'end' ? edit.end
    : target === 'fadeIn' ? edit.start + edit.fadeIn : edit.end - edit.fadeOut;
}

function HandleMarks({ box: { x, left }, isFade }: { box: HandleBox; isFade: boolean }) {
  const at = x - left;
  // The knob stays inside the area where a finger finds it, also when another knob is in the same place.
  if (isFade) return <span className='handle__knob' style={{ left: Math.max(8, Math.min(touchSize - 8, at)) }} />;
  const middle = touchSize / 2;
  return (
    <>
      <span className='handle__line' style={{ left: at }} />
      <span className='handle__link' style={{ left: Math.min(at, middle), width: Math.abs(at - middle) }} />
      <span className='handle__grip' />
    </>
  );
}

const loupeWidth = 176;
const loupeHeight = 84;

/** While a handle moves: the time, and the place of the cut so large that single waves can be seen. */
function Loupe({ sound, edit, view, drag, width, box }: {
  sound: Sound; edit: Edit; view: View; drag: Drag; width: number; box: RefObject<HTMLDivElement | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isFade = drag.target === 'fadeIn' || drag.target === 'fadeOut';
  const at = placeOf(drag.target, edit);
  // 24 ms from side to side.
  const scale = sound.rate * 0.024 / loupeWidth;
  const hasPicture = !isFade && view.scale > scale * 1.5;

  useLayoutEffect(() => {
    if (!hasPicture) return;
    const context = prepare(canvas.current!, loupeWidth, loupeHeight);
    const look = lookOf(box.current!);
    drawWave(context, sound.peaks, edit, { start: at - scale * loupeWidth / 2, scale }, look, { top: 0, width: loupeWidth, height: loupeHeight }, false);
    context.fillStyle = look.coin;
    context.fillRect(loupeWidth / 2 - 1, 0, 2, loupeHeight);
  }, [hasPicture, sound, edit, at, scale, box]);

  const x = Math.max(0, Math.min(width, toX(view, at)));
  // Above the waveform. When that is outside the screen, beside the finger.
  const isAbove = (box.current?.getBoundingClientRect().top ?? 0) > loupeHeight + 32;
  const ownWidth = hasPicture ? loupeWidth : 96;
  const center = isAbove ? x : x < width / 2 ? x + ownWidth / 2 + 48 : x - ownWidth / 2 - 48;
  const left = Math.max(0, Math.min(width - ownWidth, center - ownWidth / 2));
  return (
    <div className={`loupe${isAbove ? '' : ' loupe--inside'}`} style={{ left, width: ownWidth }} aria-hidden='true'>
      {hasPicture && <canvas ref={canvas} style={{ width: loupeWidth, height: loupeHeight }} />}
      <span>{isFade ? formatMs((drag.target === 'fadeIn' ? edit.fadeIn : edit.fadeOut) / sound.rate * 1000) : formatTime(at / sound.rate, view.scale < 8 ? 4 : 3)}</span>
    </div>
  );
}
