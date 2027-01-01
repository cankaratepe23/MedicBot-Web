import { fadeAt, toFactor, type Edit } from './edit';
import type { Sound } from './sounds';

/** One pass over the selection, or over a part of it. */
interface Pass {
  from: number;
  to: number;
  begins: number;
  ends: number;
  volume: AudioParam;
  stop: (at: number) => void;
}

/** Starting or stopping in the middle of a sound would pop, and that pop is not in the saved file. */
const softSeconds = 0.006;
const curvePoints = 4096;

/**
 * Plays samples `from` to `to` with the fades and the volume of the edit, the same as in the saved file. Exported for
 * the tests in a browser, which compare it with the file.
 */
export function schedule(context: BaseAudioContext, sound: Sound, edit: Edit, from: number, to: number, when: number): Pass {
  const { rate } = sound;
  const timeOf = (sample: number) => when + (sample - from) / rate;
  const ends = timeOf(to);
  const source = context.createBufferSource();
  source.buffer = sound.buffer;

  const fades = [context.createGain(), context.createGain()];
  const fade = (node: GainNode, first: number, last: number) => {
    const start = Math.max(from, first);
    if (last <= start) return;
    const points = Math.min(curvePoints, last - start + 1);
    const values = Float32Array.from({ length: points }, (_, i) => fadeAt(edit, start + (last - start) * i / (points - 1)));
    node.gain.setValueCurveAtTime(values, timeOf(start), (last - start) / rate);
  };
  fade(fades[0], edit.start, edit.start + edit.fadeIn);
  fade(fades[1], edit.end - 1 - edit.fadeOut, edit.end - 1);

  const volume = context.createGain();
  volume.gain.value = toFactor(edit.volume);
  // Cuts off what is too loud, like the file does. The line in between is straight, so nothing else changes.
  const limit = context.createWaveShaper();
  limit.curve = new Float32Array([-1, 0, 1]);
  const edges = context.createGain();
  if (from > edit.start) {
    edges.gain.setValueAtTime(0, when);
    edges.gain.linearRampToValueAtTime(1, when + softSeconds);
  }
  if (to < edit.end) {
    edges.gain.setValueAtTime(1, Math.max(when + softSeconds, ends - softSeconds));
    edges.gain.linearRampToValueAtTime(0, ends);
  }

  source.connect(fades[0]).connect(fades[1]).connect(volume).connect(limit).connect(edges).connect(context.destination);
  source.start(when, from / rate, (to - from) / rate);
  return {
    from, to, begins: when, ends, volume: volume.gain,
    stop: at => {
      if (at < when) { source.stop(); return; }
      edges.gain.cancelScheduledValues(at);
      edges.gain.setTargetAtTime(0, at, softSeconds / 4);
      source.stop(at + softSeconds * 2);
    },
  };
}

interface Session {
  sound: Sound;
  edit: Edit;
  isLoop: boolean;
  passes: Pass[];
  /** Only a short part is played to check a cut. Changes of the edit don't matter for it. */
  isPart: boolean;
  timer: number;
  onEnd: () => void;
}

export interface PlayOptions {
  from: number;
  /** Stops here instead of at the end of the selection. */
  to?: number;
  isLoop?: boolean;
  onEnd: () => void;
}

/** Plays one sound at a time with one AudioContext, which is made at the first press because phones want it so. */
export class Player {
  private context: AudioContext | null = null;
  private session: Session | null = null;
  /** Which row of the list wants to play. It is set before the sound is decoded. */
  key: number | null = null;

  /** Call this directly in the handler of a press, before anything is awaited. Otherwise iPhones stay silent. */
  async wake(): Promise<AudioContext> {
    if (!this.context || this.context.state === 'closed') {
      // Without this, the silent switch of an iPhone also silences the page.
      const { audioSession } = navigator as { audioSession?: { type: string } };
      if (audioSession) audioSession.type = 'playback';
      const context = new AudioContext();
      // A phone call or another app takes the sound away. Then the button must not keep saying "Stop".
      context.onstatechange = () => { if (context.state !== 'running') this.stop(); };
      this.context = context;
    }
    const { context } = this;
    if (context.state !== 'running') {
      await Promise.race([context.resume(), new Promise(resolve => setTimeout(resolve, 2000))]);
      if (context.state as AudioContextState !== 'running') throw new Error("The browser doesn't allow sound right now. Press play again.");
    }
    return context;
  }

  async play(sound: Sound, edit: Edit, { from, to, isLoop = false, onEnd }: PlayOptions) {
    const { key } = this;
    this.stop();
    this.key = key;
    const session: Session = { sound, edit, isLoop, passes: [], isPart: to !== undefined, timer: 0, onEnd };
    this.session = session;
    const context = await this.wake().catch(error => {
      if (this.session === session) this.stop();
      throw error;
    });
    // Somebody pressed stop or another sound while the browser was waking up.
    if (this.session !== session) return;
    session.passes = [schedule(context, sound, edit, from, Math.min(to ?? edit.end, edit.end), context.currentTime + 0.03)];
    this.keepGoing();
  }

  /** Plans the next rounds of a loop ahead of time, and notices the end. */
  private keepGoing = () => {
    const { context, session } = this;
    if (!context || !session) return;
    const now = context.currentTime;
    session.passes = session.passes.filter((pass, i, all) => pass.ends > now - 0.5 || i === all.length - 1);
    let last = session.passes[session.passes.length - 1];
    // Browsers wake a page in the background only once a second.
    while (session.isLoop && last.ends < now + 1.5) {
      last = schedule(context, session.sound, session.edit, session.edit.start, session.edit.end, last.ends);
      session.passes.push(last);
    }
    if (now >= last.ends) {
      this.session = null;
      session.onEnd();
      return;
    }
    session.timer = window.setTimeout(this.keepGoing, Math.min(300, Math.max(10, (last.ends - now) * 1000)));
  };

  stop() {
    this.key = null;
    const { context, session } = this;
    if (!session) return;
    this.session = null;
    clearTimeout(session.timer);
    if (context) session.passes.forEach(pass => pass.stop(context.currentTime));
    session.onEnd();
  }

  setLoop(isLoop: boolean) {
    const { session } = this;
    if (!session || session.isPart || session.isLoop === isLoop) return;
    session.isLoop = isLoop;
    if (!isLoop && this.context) {
      const now = this.context.currentTime;
      session.passes = session.passes.filter(pass => { if (pass.begins > now) pass.stop(now); return pass.begins <= now; });
    }
    clearTimeout(session.timer);
    this.keepGoing();
  }

  /** Uses a changed edit from now on, without starting again. */
  update(edit: Edit) {
    const { context, session } = this;
    if (!context || !session || session.isPart || session.passes.length === 0) return;
    const old = session.edit;
    session.edit = edit;
    if (old.start === edit.start && old.end === edit.end && old.fadeIn === edit.fadeIn && old.fadeOut === edit.fadeOut) {
      session.passes.forEach(pass => pass.volume.setTargetAtTime(toFactor(edit.volume), context.currentTime, 0.01));
      return;
    }
    const at = this.position();
    session.passes.forEach(pass => pass.stop(context.currentTime));
    const from = at !== null && at >= edit.start && at < edit.end ? Math.round(at) : edit.start;
    session.passes = [schedule(context, session.sound, edit, from, edit.end, context.currentTime + 0.01)];
    clearTimeout(session.timer);
    this.keepGoing();
  }

  /** The sample that can be heard right now, or null. */
  position(): number | null {
    const { context, session } = this;
    if (!context || !session) return null;
    const heard = context.currentTime - (context.outputLatency || 0);
    const pass = session.passes.find(p => heard >= p.begins && heard < p.ends);
    return pass ? pass.from + (heard - pass.begins) * session.sound.rate : null;
  }

  /** Gives the sound back to other apps. */
  close() {
    this.stop();
    const { context } = this;
    this.context = null;
    if (context && context.state !== 'closed') {
      context.onstatechange = null;
      void context.close();
    }
  }
}
