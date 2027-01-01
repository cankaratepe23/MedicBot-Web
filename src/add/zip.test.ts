import { zipSync, strToU8 } from 'fflate';
import { expect, test } from 'vitest';
import { decodeName, isWantedEntry, listZip, unpackZip } from './zip';

const zip = (files: Record<string, Uint8Array>) => new Blob([zipSync(files) as Uint8Array<ArrayBuffer>]);
const content = (text: string) => strToU8(text.repeat(50));

test('only sounds come out, without their folders', async () => {
  const { files, failed } = await unpackZip(zip({
    'sesler/Işık.mp3': content('one'), 'sesler/readme.txt': content('no'), '__MACOSX/sesler/._Işık.mp3': content('no'),
    'sesler/.hidden.mp3': content('no'), '.git/a.wav': content('no'), 'b.wav': content('two'),
  }));
  expect(files.map(file => file.name)).toEqual(['Işık.mp3', 'b.wav']);
  expect(await files[1].text()).toBe('two'.repeat(50));
  expect(failed).toEqual([]);
});

test('hidden files and folders are left out', () => {
  expect(isWantedEntry('a/b.mp3')).toBe(true);
  expect(isWantedEntry('a\\b.mp3')).toBe(true);
  expect(isWantedEntry('a/.b.mp3')).toBe(false);
  expect(isWantedEntry('a.mp3/')).toBe(false);
  // Some programs write every path like this.
  expect(isWantedEntry('./a/b.mp3')).toBe(true);
  expect(isWantedEntry('../b.mp3')).toBe(true);
  expect(isWantedEntry('./.a/b.mp3')).toBe(false);
});

test('Turkish letters survive without the UTF-8 flag', () => {
  // "ışık çğöü İŞ" in the DOS and in the Windows code page.
  expect(decodeName(Uint8Array.from([0x8d, 0x9f, 0x8d, 0x6b, 0x20, 0x87, 0xa7, 0x94, 0x81, 0x20, 0x98, 0x9e]), false)).toBe('ışık çğöü İŞ');
  expect(decodeName(Uint8Array.from([0xfd, 0xfe, 0xfd, 0x6b, 0x20, 0xe7, 0xf0, 0xf6, 0xfc, 0x20, 0xdd, 0xde]), false)).toBe('ışık çğöü İŞ');
  expect(decodeName(new TextEncoder().encode('ışık'), false)).toBe('ışık');
  expect(decodeName(new TextEncoder().encode('ışık'), true)).toBe('ışık');
});

test('a zip file that would unpack to too much is refused', async () => {
  const blob = zip({ 'a.mp3': content('one'), 'b.mp3': content('two') });
  await expect(unpackZip(blob, { files: 1, fileBytes: 1e6, totalBytes: 1e6 })).rejects.toThrow('too much');
  await expect(unpackZip(blob, { files: 9, fileBytes: 1e6, totalBytes: 200 })).rejects.toThrow('too much');
  expect(await unpackZip(blob, { files: 9, fileBytes: 10, totalBytes: 1e6 })).toEqual({ files: [], failed: ['a.mp3', 'b.mp3'] });
});

test('a file that lies about its size does not fill the memory', async () => {
  const bytes = zipSync({ 'a.mp3': new Uint8Array(5_000_000) });
  const entry = (await listZip(new Blob([bytes as Uint8Array<ArrayBuffer>])))[0];
  expect(entry.size).toBe(5_000_000);
  // Writes a size of 1000 into the list at the end.
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < bytes.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 1000, true);
  const { files } = await unpackZip(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  expect(files[0].size).toBe(1000);
});

test('damaged and empty files have their own message', async () => {
  await expect(unpackZip(new Blob(['hello']))).rejects.toThrow('not a zip file');
  await expect(unpackZip(zip({ 'a.txt': content('x') }))).rejects.toThrow('no sounds');
});
