import { maxEditSeconds } from './names';
import { buildPeaks, type Peaks } from './peaks';
import { limiter } from './queue';
import { sampleRateOf } from './rate';

/** A sound that is unpacked and ready to draw, play and cut. */
export interface Sound {
  buffer: AudioBuffer;
  channels: Float32Array[];
  peaks: Peaks[];
  rate: number;
  length: number;
}

export class TooLongError extends Error {
  constructor(readonly seconds: number) {
    super('The sound is too long to edit here.');
  }
}

/** More than this can't be read into the memory of a phone. */
const maxReadBytes = 400_000_000;
const limited = limiter(2);
const sounds = new Map<Blob, { promise: Promise<Sound>; isKept: boolean }>();

/**
 * Decodes a file. Decoded sounds are large, so only the last two that were opened stay in memory. `keep` is for a sound
 * that somebody opens or plays; without it the sound is forgotten as soon as the caller is done.
 */
export function loadSound(file: Blob, keep: boolean): Promise<Sound> {
  let entry = sounds.get(file);
  if (!entry) {
    const promise = limited(() => decode(file), keep);
    entry = { promise, isKept: keep };
    const forget = () => { if (!sounds.get(file)?.isKept) sounds.delete(file); };
    promise.then(forget, () => sounds.delete(file));
  }
  entry.isKept ||= keep;
  // The newest is last.
  sounds.delete(file);
  sounds.set(file, entry);
  if (keep) {
    const kept = [...sounds].filter(([, other]) => other.isKept);
    kept.slice(0, -2).forEach(([old]) => sounds.delete(old));
  }
  return entry.promise;
}

export function forgetSounds() {
  sounds.clear();
}

async function decode(file: Blob): Promise<Sound> {
  if (file.size > maxReadBytes) throw new Error('The file is too large to read.');
  // A small file can't be long enough to fill the memory.
  if (file.size > 4_000_000) {
    const seconds = await secondsOf(file);
    if (seconds !== null && seconds > maxEditSeconds) throw new TooLongError(seconds);
  }

  const bytes = await file.arrayBuffer();
  const rate = sampleRateOf(new Uint8Array(bytes)) ?? 48_000;
  let buffer = await decoderFor(rate).decodeAudioData(bytes);
  if (buffer.length === 0) throw new Error('The file is empty.');
  if (buffer.duration > maxEditSeconds) throw new TooLongError(buffer.duration);
  if (buffer.numberOfChannels > 2) buffer = await toStereo(buffer);

  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  return { buffer, channels, peaks: channels.map(buildPeaks), rate: buffer.sampleRate, length: buffer.length };
}

function decoderFor(rate: number): BaseAudioContext {
  try {
    return new OfflineAudioContext(1, 1, rate);
  } catch {
    // Not every browser allows unusual rates.
    return new OfflineAudioContext(1, 1, 48_000);
  }
}

function toStereo(buffer: AudioBuffer): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, buffer.length, buffer.sampleRate);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return context.startRendering();
}

/** Reads only the beginning of the file. Null when the browser can't tell. */
function secondsOf(file: Blob): Promise<number | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const media = new Audio();
    const finish = (seconds: number | null) => {
      clearTimeout(timer);
      media.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(seconds !== null && Number.isFinite(seconds) ? seconds : null);
    };
    const timer = setTimeout(() => finish(null), 4000);
    media.preload = 'metadata';
    media.onloadedmetadata = () => finish(media.duration);
    media.onerror = () => finish(null);
    media.src = url;
  });
}
