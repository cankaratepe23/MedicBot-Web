import { fadeAt, toFactor, type Edit } from './edit';

export const wavSize = (samples: number, channels: number) => 44 + samples * channels * 2;

/**
 * Rounds to the nearest number that a 16-bit file can hold, and cuts off what is too loud. Chrome reads 16-bit files with
 * these two factors, so there an unchanged sample gets exactly its old value back. Elsewhere it is off by 1 at most.
 */
const toInt16 = (value: number) => value < 0 ? Math.max(-32768, Math.round(value * 32768)) : Math.min(32767, Math.round(value * 32767));

/** The selection with its fades and volume, as a 16-bit WAV file. */
export function renderWav(channels: Float32Array[], rate: number, edit: Edit): ArrayBuffer {
  const count = edit.end - edit.start;
  const buffer = new ArrayBuffer(wavSize(count, channels.length));
  const view = new DataView(buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  const frame = channels.length * 2;
  text(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * frame, true);
  view.setUint16(32, frame, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, count * frame, true);

  const volume = toFactor(edit.volume);
  for (let i = 0, at = 44; i < count; i++) {
    const gain = volume * fadeAt(edit, edit.start + i);
    for (const samples of channels) {
      view.setInt16(at, toInt16(samples[edit.start + i] * gain), true);
      at += 2;
    }
  }
  return buffer;
}
