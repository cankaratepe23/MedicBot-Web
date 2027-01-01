import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useSession } from '../session';
import { Icon, type IconName } from '../ui/Icon';
import {
  change, closeGroup, isSame, maxVolume, minVolume, moveEnd, moveStart, newHistory, redo, setFadeIn, setFadeOut, setVolume,
  startingEdit, toSamples, undo, type Edit, type History,
} from './edit';
import { NumberField } from './NumberField';
import { Overview } from './Overview';
import { clips, loudestVolume } from './peaks';
import type { Player } from './player';
import type { Sound } from './sounds';
import { fadeStops, formatMs, formatTime, nearestStop } from './time';
import { isWhole, reveal, showRange, toX, wholeView, zoomAt, type Target, type View } from './view';
import { Waveform } from './Waveform';
import './Editor.css';

interface Props {
  sound: Sound;
  /** Null for a sound that was not edited yet. */
  initial: Edit | null;
  onEdit: (edit: Edit) => void;
  player: Player;
}

type Change = { next: Edit; group: string | null } | 'undo' | 'redo' | 'close';

const reduce = (history: History<Edit>, action: Change) =>
  action === 'undo' ? undo(history) : action === 'redo' ? redo(history) : action === 'close' ? closeGroup(history)
    : change(history, action.next, action.group, isSame);

/** A short part at the start or the end, to hear whether the cut is clean. */
const checkSeconds = 0.5;
const nudgeSeconds = 0.01;

export function Editor({ sound, initial, onEdit, player }: Props) {
  const { report } = useSession();
  const [history, dispatch] = useReducer(reduce, null, () => newHistory(initial ?? startingEdit(sound)));
  const edit = history.present;
  const [view, setView] = useState<View | null>(null);
  const [width, setWidth] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState<'all' | 'first' | 'last' | null>(null);
  const [isLoop, setLoop] = useState(false);
  /** What the button for the loudest volume has to say, as long as the sound stays like that. */
  const [answer, setAnswer] = useState<{ edit: Edit; text: string } | null>(null);
  /** The handle that was used last. The zoom buttons aim at it. */
  const active = useRef<Target | null>(null);
  const clock = useRef<HTMLSpanElement>(null);

  const apply = (next: Edit, group: string | null = null) => dispatch({ next, group });
  const endStep = () => dispatch('close');

  // Not later: on a phone, leaving a number field and pressing "Add sound" are one event right after the other.
  useLayoutEffect(() => {
    onEdit(edit);
    player.update(edit);
  }, [edit, onEdit, player]);
  useEffect(() => () => player.stop(), [player]);

  // A start in the part that is cut away makes no sense.
  const startAt = cursor !== null && cursor > edit.start && cursor < edit.end ? cursor : edit.start;
  const isFromMiddle = startAt !== edit.start;

  const play = (what: 'all' | 'first' | 'last', from = startAt) => {
    const half = toSamples(checkSeconds, sound);
    const options = what === 'all' ? { from, isLoop }
      : what === 'first' ? { from: edit.start, to: Math.min(edit.end, edit.start + half) }
      : { from: Math.max(edit.start, edit.end - half), to: edit.end };
    player.play(sound, edit, { ...options, onEnd: () => setPlaying(now => now === what ? null : now) }).catch(report);
    setPlaying(what);
  };
  const toggle = (what: 'all' | 'first' | 'last') => playing === what ? player.stop() : play(what);

  const seek = (sample: number) => {
    const isInside = sample > edit.start && sample < edit.end;
    const at = isInside ? Math.round(sample) : null;
    setCursor(at);
    if (playing === 'all') play('all', at ?? edit.start);
  };

  const zoom = (factor: number) => {
    if (!view) return;
    const places: Record<Target, number> = {
      start: edit.start, end: edit.end, fadeIn: edit.start + edit.fadeIn, fadeOut: edit.end - edit.fadeOut,
    };
    const x = active.current ? toX(view, places[active.current]) : -1;
    const isAimed = x >= 0 && x <= width;
    const next = zoomAt(view, factor, isAimed ? x : width / 2, sound.length, width);
    setView(isAimed ? reveal(next, places[active.current!], sound.length, width) : next);
  };
  const nudge = (target: 'start' | 'end', seconds: number) => {
    const by = toSamples(seconds, sound);
    const next = target === 'start' ? moveStart(edit, edit.start + by, sound) : moveEnd(edit, edit.end + by, sound);
    active.current = target;
    apply(next);
    if (view) setView(reveal(view, next[target], sound.length, width));
  };

  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = event => {
    const element = event.target as HTMLElement;
    const isTyping = element.matches('textarea, select, input:not([type=range])');
    if (isTyping || element.closest('dialog')) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      dispatch(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    } else if (key === ' ' && !element.closest('button, a') && !event.repeat) {
      event.preventDefault();
      toggle('all');
    }
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const tooLoud = useMemo(() => clips(sound.peaks, edit), [sound, edit]);
  const fresh = useMemo(() => startingEdit(sound), [sound]);
  const all = view !== null && isWhole(view, sound.length, width);
  const ms = (samples: number) => samples / sound.rate * 1000;
  const keptMs = ms(edit.end - edit.start);
  const loudest = () => {
    const volume = loudestVolume(sound.peaks, edit);
    const next = volume === null ? edit : setVolume(edit, volume);
    apply(next);
    setAnswer(volume === null ? { edit, text: 'This part is silent.' }
      : volume > maxVolume ? { edit: next, text: `${maxVolume} dB is the most. It is still quiet.` }
      : isSame(next, edit) ? { edit, text: 'It is already as loud as it can be.' } : null);
  };

  return (
    <section className='editor' aria-label='Cut the sound'>
      <div className='editor__tools'>
        <div>
          <Tool icon='undo' label='Undo' disabled={history.past.length === 0} onClick={() => dispatch('undo')} />
          <Tool icon='redo' label='Redo' disabled={history.future.length === 0} onClick={() => dispatch('redo')} />
          <TextTool disabled={isSame(edit, fresh)} onClick={() => apply(fresh)}>Start over</TextTool>
        </div>
        <div>
          <Tool icon='zoomOut' label='Zoom out' disabled={all} onClick={() => zoom(1 / 2)} />
          <Tool icon='zoomIn' label='Zoom in' onClick={() => zoom(2)} />
          <TextTool disabled={all} onClick={() => setView(wholeView(sound.length, width))}>Whole sound</TextTool>
          <TextTool onClick={() => setView(showRange(edit.start, edit.end, sound.length, width))}>Zoom to selection</TextTool>
        </div>
      </div>

      <Waveform
        sound={sound} edit={edit} view={view} onView={setView} onWidth={setWidth} onEdit={apply} onEditEnd={endStep}
        onGrab={target => { active.current = target; if (target === 'start' || target === 'end') setCursor(null); }}
        cursor={isFromMiddle ? startAt : null} onSeek={seek} player={player} isPlaying={playing !== null} clock={clock} />
      {view && <Overview sound={sound} edit={edit} view={view} width={width} onView={setView} />}

      <div className='editor__play'>
        <button type='button' className='button editor__main' onMouseDown={keepFocus} onClick={() => toggle('all')}>
          <Icon name={playing === 'all' ? 'stop' : 'play'} filled size={22} />{playing === 'all' ? 'Stop' : 'Play'}
        </button>
        <button type='button' className='button' aria-pressed={isLoop} onMouseDown={keepFocus}
          onClick={() => { setLoop(!isLoop); player.setLoop(!isLoop); }}>Loop</button>
        <button type='button' className='button' onMouseDown={keepFocus} onClick={() => toggle('first')}>First half second</button>
        <button type='button' className='button' onMouseDown={keepFocus} onClick={() => toggle('last')}>Last half second</button>
        {/* The waveform writes the running time into it. A new key puts the old text back after playing. */}
        <span className='editor__time' ref={clock} key={`${playing} ${startAt}`}>{formatTime(startAt / sound.rate)}</span>
        {isFromMiddle && <TextTool onClick={() => seek(edit.start)}>Play from the start</TextTool>}
      </div>

      <div className='editor__cuts'>
        <Cut name='Start' value={edit.start / sound.rate} onNudge={by => nudge('start', by)}
          canGoBack={edit.start > 0} canGoOn={edit.start < moveStart(edit, sound.length, sound).start} />
        <Cut name='End' value={edit.end / sound.rate} onNudge={by => nudge('end', by)}
          canGoBack={edit.end > moveEnd(edit, 0, sound).end} canGoOn={edit.end < sound.length} />
        <p className='editor__kept'><strong>{formatTime(keptMs / 1000)}</strong> of {formatTime(sound.length / sound.rate)} kept</p>
      </div>

      <div className='editor__sliders'>
        <Fade label='Fade in' value={ms(edit.fadeIn)} max={keptMs - ms(edit.fadeOut)} onEnd={endStep}
          onChange={(value, group) => apply(setFadeIn(edit, toSamples(value / 1000, sound)), group)} />
        <Fade label='Fade out' value={ms(edit.fadeOut)} max={keptMs - ms(edit.fadeIn)} onEnd={endStep}
          onChange={(value, group) => apply(setFadeOut(edit, toSamples(value / 1000, sound)), group)} />
        <div className='knob'>
          <span className='knob__label'>Volume</span>
          <input type='range' min={minVolume} max={maxVolume} step={0.1} value={edit.volume} aria-label='Volume'
            aria-valuetext={`${edit.volume} dB`} style={fill((edit.volume - minVolume) / (maxVolume - minVolume))}
            onChange={event => apply(setVolume(edit, event.target.valueAsNumber), 'volume')} onPointerUp={endStep} onKeyUp={endStep} onBlur={endStep} />
          <NumberField label='Volume' unit='dB' value={edit.volume} min={minVolume} max={maxVolume} onChange={value => apply(setVolume(edit, value))} />
        </div>
        <div className='editor__loud'>
          <button type='button' className='button' onMouseDown={keepFocus} onClick={loudest}>Make it as loud as it can be without clipping</button>
          <p role='status'>{tooLoud ? <span className='is-blocking'>Too loud: the red parts will distort.</span> : answer && isSame(answer.edit, edit) && answer.text}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * Then the space bar still plays the sound after a button was clicked, instead of pressing that button again. Only a
 * number field loses the focus, because what was typed counts from then on.
 */
const keepFocus = (event: MouseEvent) => {
  event.preventDefault();
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
};

/** For the colored part of a slider. */
const fill = (part: number) => ({ '--fill': `${Math.max(0, Math.min(1, part)) * 100}%` }) as React.CSSProperties;

function Tool({ icon, label, disabled, onClick }: { icon: IconName; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type='button' className='button button--quiet button--icon' aria-label={label} title={label} disabled={disabled} onMouseDown={keepFocus} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

function TextTool({ disabled, onClick, children }: { disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type='button' className='button button--quiet' disabled={disabled} onMouseDown={keepFocus} onClick={onClick}>{children}</button>;
}

/** Small steps without the keyboard, for fingers. */
function Cut({ name, value, canGoBack, canGoOn, onNudge }: {
  name: string; value: number; canGoBack: boolean; canGoOn: boolean; onNudge: (seconds: number) => void;
}) {
  const where = name.toLowerCase();
  return (
    <div className='cut'>
      <span className='cut__name'>{name}</span>
      <button type='button' className='button button--icon' aria-label={`Move the ${where} 10 ms earlier`} title='10 ms earlier'
        disabled={!canGoBack} onMouseDown={keepFocus} onClick={() => onNudge(-nudgeSeconds)}>−</button>
      <span className='cut__value'>{formatTime(value)}</span>
      <button type='button' className='button button--icon' aria-label={`Move the ${where} 10 ms later`} title='10 ms later'
        disabled={!canGoOn} onMouseDown={keepFocus} onClick={() => onNudge(nudgeSeconds)}>+</button>
    </div>
  );
}

function Fade({ label, value, max, onChange, onEnd }: {
  label: string; value: number; max: number; onChange: (ms: number, group: string | null) => void; onEnd: () => void;
}) {
  const stops = fadeStops(Math.max(0, max));
  const index = nearestStop(stops, value);
  return (
    <div className='knob'>
      <span className='knob__label'>{label}</span>
      <input type='range' min={0} max={stops.length - 1} step={1} value={index} aria-label={label} aria-valuetext={formatMs(value)}
        style={fill(index / Math.max(1, stops.length - 1))}
        onChange={event => onChange(stops[event.target.valueAsNumber], label)} onPointerUp={onEnd} onKeyUp={onEnd} onBlur={onEnd} />
      <NumberField label={label} unit='ms' value={value < 20 ? Math.round(value * 10) / 10 : Math.round(value)} min={0} max={Math.max(0, max)} onChange={next => onChange(next, null)} />
    </div>
  );
}
