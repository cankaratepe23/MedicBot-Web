import { inflate, inflateSync } from 'fflate';
import { isSoundName } from './names';

/** The names in a zip file without the UTF-8 flag are in the old code page of the computer. This is the Turkish one of Windows. */
const cp857 = 'ÇüéâäàåçêëèïîıÄÅÉæÆôöòûùİÖÜø£ØŞşáíóúñÑĞğ¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ºªÊËÈ€ÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµ\ufffd×ÚÛÙìÿ¯´\u00ad±\ufffd¾¶§÷¸°¨·¹³²■\u00a0';

const letters = (text: string) => text.match(/[\p{L}\p{M}]/gu)?.length ?? 0;

export function decodeName(bytes: Uint8Array, isUtf8: boolean): string {
  try {
    // Many programs write UTF-8 and forget the flag. Other text is almost never valid UTF-8 by accident.
    return new TextDecoder('utf-8', { fatal: !isUtf8 }).decode(bytes);
  } catch {
    const dos = Array.from(bytes, byte => byte < 128 ? String.fromCharCode(byte) : cp857[byte - 128]).join('');
    const windows = new TextDecoder('windows-1254').decode(bytes);
    return letters(windows) > letters(dos) ? windows : dos;
  }
}

/** A message that can be shown as it is. */
export class ZipError extends Error {}

export interface ZipEntry {
  path: string;
  method: number;
  isLocked: boolean;
  packedSize: number;
  size: number;
  offset: number;
}

async function read(blob: Blob, start: number, end: number) {
  const bytes = new Uint8Array(await blob.slice(start, end).arrayBuffer());
  return { bytes, view: new DataView(bytes.buffer) };
}

/** Reads the list at the end of the file only, so a large zip file is never in memory as a whole. */
export async function listZip(blob: Blob): Promise<ZipEntry[]> {
  const tail = await read(blob, Math.max(0, blob.size - 65_557), blob.size);
  let end = tail.bytes.length - 22;
  while (end >= 0 && tail.view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ZipError('The file is damaged or not a zip file.');
  const count = tail.view.getUint16(end + 10, true);
  const size = tail.view.getUint32(end + 12, true);
  const start = tail.view.getUint32(end + 16, true);
  if (count === 0xffff || start === 0xffffffff) throw new ZipError('The file is too large to unpack here. Drop the sounds themselves.');

  const { bytes, view } = await read(blob, start, start + size);
  const entries: ZipEntry[] = [];
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new ZipError('The file is damaged or not a zip file.');
    const flags = view.getUint16(at + 8, true);
    const nameLength = view.getUint16(at + 28, true);
    entries.push({
      path: decodeName(bytes.subarray(at + 46, at + 46 + nameLength), (flags & 0x800) !== 0),
      method: view.getUint16(at + 10, true),
      isLocked: (flags & 1) !== 0,
      packedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

const parts = (path: string) => path.split(/[\\/]/);

/** Folders, hidden files and the files that Macs add next to each file are not sounds. Some programs start with "./". */
export const isWantedEntry = (path: string) =>
  isSoundName(path) && !parts(path).some(part => part === '__MACOSX' || (part.startsWith('.') && !/^\.\.?$/.test(part)));

/** The output has the announced size and can't grow, so a file that lies about its size does no harm. */
async function unpack(bytes: Uint8Array, size: number): Promise<Uint8Array> {
  // Starting a worker takes longer than unpacking a small file.
  if (size < 2_000_000) return inflateSync(bytes, { out: new Uint8Array(size) });
  return new Promise((resolve, reject) =>
    inflate(bytes, { size, consume: true }, (error, data) => error ? reject(error) : resolve(data)));
}

async function unpackEntry(blob: Blob, entry: ZipEntry): Promise<File> {
  const header = await read(blob, entry.offset, entry.offset + 30);
  if (header.bytes.length < 30 || header.view.getUint32(0, true) !== 0x04034b50) throw new ZipError('The file is damaged.');
  const start = entry.offset + 30 + header.view.getUint16(26, true) + header.view.getUint16(28, true);
  const name = parts(entry.path).pop()!;
  const packed = blob.slice(start, start + entry.packedSize);
  if (entry.method === 0) return new File([packed], name);

  const bytes = new Uint8Array(await packed.arrayBuffer());
  const unpacked = await unpack(bytes, entry.size).catch(() => { throw new ZipError('The file is damaged.'); });
  if (unpacked.length !== entry.size) throw new ZipError('The file is damaged.');
  return new File([unpacked as Uint8Array<ArrayBuffer>], name);
}

export interface ZipLimits { files: number; fileBytes: number; totalBytes: number }
const defaultLimits: ZipLimits = { files: 1000, fileBytes: 300_000_000, totalBytes: 1_500_000_000 };

export interface Unpacked {
  files: File[];
  /** Names of sounds that could not be unpacked. */
  failed: string[];
}

export async function unpackZip(blob: Blob, limits = defaultLimits): Promise<Unpacked> {
  const wanted = (await listZip(blob)).filter(entry => isWantedEntry(entry.path));
  if (wanted.length === 0) throw new ZipError('There are no sounds in it.');
  if (wanted.every(entry => entry.isLocked)) throw new ZipError('It has a password. Unpack it yourself and drop the sounds.');
  if (wanted.length > limits.files || wanted.reduce((sum, entry) => sum + entry.size, 0) > limits.totalBytes) {
    throw new ZipError('There is too much in it to unpack here. Split it, or drop the sounds themselves.');
  }

  const files: File[] = [];
  const failed: string[] = [];
  for (const entry of wanted) {
    const isPossible = !entry.isLocked && (entry.method === 0 || entry.method === 8) && entry.size <= limits.fileBytes;
    const file = isPossible ? await unpackEntry(blob, entry).catch(() => null) : null;
    if (file) files.push(file);
    else failed.push(parts(entry.path).pop()!);
  }
  return { files, failed };
}
