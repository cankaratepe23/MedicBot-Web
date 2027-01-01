import { expect, test } from 'vitest';
import { sampleRateOf } from './rate';

const bytes = (...parts: (string | number[])[]) => Uint8Array.from(parts.flatMap(part => typeof part === 'string' ? [...part].map(c => c.charCodeAt(0)) : part));
const zeros = (count: number) => new Array<number>(count).fill(0);

test('wav, also with another chunk before the format', () => {
  const format = [16, 0, 0, 0, 1, 0, 1, 0, 0x22, 0x56, 0, 0, ...zeros(8)];
  expect(sampleRateOf(bytes('RIFF', zeros(4), 'WAVE', 'fmt ', format))).toBe(22_050);
  expect(sampleRateOf(bytes('RIFF', zeros(4), 'WAVE', 'LIST', [3, 0, 0, 0, 1, 2, 3, 0], 'fmt ', format))).toBe(22_050);
});

test('mp3, also after a tag', () => {
  expect(sampleRateOf(bytes([0xff, 0xfb, 0x90, 0], zeros(20)))).toBe(44_100);
  expect(sampleRateOf(bytes('ID3', [4, 0, 0, 0, 0, 1, 2], zeros(130), [0xff, 0xfb, 0x94, 0], zeros(20)))).toBe(48_000);
  expect(sampleRateOf(bytes([0xff, 0xf3, 0x90, 0], zeros(20)))).toBe(22_050);
});

test('flac and ogg', () => {
  expect(sampleRateOf(bytes('fLaC', zeros(14), [0x0a, 0xc4, 0x42, 0xf0], zeros(20)))).toBe(44_100);
  const page = (packet: number[]) => bytes('OggS', zeros(22), [1, 30], packet, zeros(40));
  expect(sampleRateOf(page([...bytes('OpusHead')]))).toBe(48_000);
  expect(sampleRateOf(page([1, ...bytes('vorbis'), 0, 0, 0, 0, 2, 0x44, 0xac, 0, 0]))).toBe(44_100);
});

test('mp4, where small files announce half of their rate', () => {
  const file = (rate: number) => bytes([0, 0, 0, 16], 'ftypM4A ', zeros(4), [0, 0, 0, 100], 'moov', zeros(20), 'mp4a', zeros(24), [rate >> 8, rate & 255], zeros(60));
  expect(sampleRateOf(file(44_100))).toBe(44_100);
  expect(sampleRateOf(file(22_050))).toBe(44_100);
});

test('unknown files have no rate', () => {
  expect(sampleRateOf(bytes('hello world, this is a text'))).toBe(null);
  expect(sampleRateOf(new Uint8Array(0))).toBe(null);
});
