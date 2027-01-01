import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { drawWave, lookOf, prepare } from './draw';
import type { Edit } from './edit';
import type { Sound } from './sounds';
import { spokenTime } from './time';
import { clampView, isWhole, type View } from './view';

const height = 44;

interface Props {
  sound: Sound;
  edit: Edit;
  view: View;
  /** Of the waveform above, which the view belongs to. */
  width: number;
  onView: (view: View) => void;
}

/** The whole sound in a low strip. The frame is the part that the waveform shows, and can be dragged. */
export function Overview({ sound, edit, view, width, onView }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const grab = useRef<number | null>(null);
  const [own, setOwn] = useState(0);
  const { length, rate } = sound;

  useLayoutEffect(() => {
    const element = canvas.current!.parentElement!;
    const observer = new ResizeObserver(() => setOwn(element.clientWidth));
    observer.observe(element);
    setOwn(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (own === 0) return;
    const context = prepare(canvas.current!, own, height);
    drawWave(context, sound.peaks, edit, { start: 0, scale: length / own }, lookOf(canvas.current!), { top: 0, width: own, height }, false);
  }, [sound, edit, own, length]);

  const shown = Math.min(length, width * view.scale);
  const first = Math.max(0, view.start);
  const last = Math.min(length, view.start + width * view.scale);
  const show = (start: number) => onView(clampView({ ...view, start }, length, width));
  const sampleAt = (event: PointerEvent) => (event.clientX - event.currentTarget.getBoundingClientRect().left) / own * length;

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = sampleAt(event);
    // Outside the frame, the frame jumps there first.
    if (at < first || at > last) {
      show(at - shown / 2);
      grab.current = shown / 2;
    } else {
      grab.current = at - view.start;
    }
  };
  const onKey = (event: KeyboardEvent) => {
    const to = { ArrowLeft: view.start - shown / 10, ArrowRight: view.start + shown / 10, PageUp: view.start - shown, PageDown: view.start + shown, Home: 0, End: length }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    show(to);
  };

  return (
    <div
      className='overview' role='slider' tabIndex={0} aria-label='Visible part of the sound'
      aria-valuemin={0} aria-valuemax={Math.round(length / rate * 1000)} aria-valuenow={Math.round(first / rate * 1000)}
      aria-valuetext={isWhole(view, length, width) ? 'The whole sound' : `${spokenTime(first / rate)} to ${spokenTime(last / rate)}`}
      onPointerDown={onDown}
      onPointerMove={event => { if (grab.current !== null) show(sampleAt(event) - grab.current); }}
      onPointerUp={() => { grab.current = null; }}
      onPointerCancel={() => { grab.current = null; }}
      onKeyDown={onKey}>
      <canvas ref={canvas} aria-hidden='true' />
      {!isWhole(view, length, width) && (
        <span className='overview__frame' style={{ left: `${first / length * 100}%`, width: `max(10px, ${(last - first) / length * 100}%)` }} />
      )}
    </div>
  );
}
