import { expect, test } from 'vitest';
import { untouched } from './edit';
import { sampleRateOf } from './rate';
import { renderWav, wavSize } from './wav';

const samplesOf = (wav: ArrayBuffer) => new Int16Array(wav.slice(44));

test('an unchanged 16-bit sound comes out with the same numbers', () => {
  const numbers = [0, 1, -1, 12345, -12345, 32767, -32768];
  const channel = Float32Array.from(numbers, n => n / (n < 0 ? 32768 : 32767));
  const wav = renderWav([channel], 44_100, untouched({ length: numbers.length, rate: 44_100 }));
  expect([...samplesOf(wav)]).toEqual(numbers);
});

test('the header says what is in the file', () => {
  const channel = new Float32Array(100);
  const wav = renderWav([channel, channel], 48_000, { ...untouched({ length: 100, rate: 48_000 }), start: 10, end: 60 });
  const view = new DataView(wav);
  expect(wav.byteLength).toBe(wavSize(50, 2));
  expect(wav.byteLength).toBe(44 + 200);
  expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF');
  expect([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(34, true), view.getUint32(40, true)])
    .toEqual([236, 2, 48_000, 192_000, 16, 200]);
  expect(sampleRateOf(new Uint8Array(wav))).toBe(48_000);
});

test('channels stay in order, and the cut is exact', () => {
  const left = Float32Array.from({ length: 10 }, (_, i) => i / 32767);
  const right = Float32Array.from({ length: 10 }, (_, i) => -i / 32768);
  const wav = renderWav([left, right], 8000, { ...untouched({ length: 10, rate: 8000 }), start: 3, end: 6 });
  expect([...samplesOf(wav)]).toEqual([3, -3, 4, -4, 5, -5]);
});

test('volume and fades are applied, and too loud samples are cut off instead of turning around', () => {
  const channel = new Float32Array(1000).fill(0.5);
  channel[500] = -0.5;
  const edit = { start: 0, end: 1000, fadeIn: 100, fadeOut: 100, volume: 12 };
  const samples = samplesOf(renderWav([channel], 48_000, edit));
  expect([samples[0], samples[999], samples[400], samples[500]]).toEqual([0, 0, 32767, -32768]);
  const quiet = samplesOf(renderWav([channel], 48_000, { ...edit, volume: -6 }));
  expect(quiet[400]).toBe(Math.round(0.5 * 10 ** (-6 / 20) * 32767));
  expect(quiet[50]).toBe(Math.round(0.25 * 10 ** (-6 / 20) * 32767));
});
