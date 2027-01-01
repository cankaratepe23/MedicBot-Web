/**
 * The sample rate that a sound file says it has. Browsers convert every sound to the rate that the page asks for, so the
 * page has to ask for the right one. Null when the file doesn't tell.
 */
export function sampleRateOf(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const has = (at: number, text: string) => at + text.length <= bytes.length && [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  const rate = has(0, 'RIFF') && has(8, 'WAVE') ? wavRate(view, has)
    : has(0, 'fLaC') ? flacRate(view)
    : has(0, 'OggS') ? oggRate(view, has)
    : has(4, 'ftyp') ? mp4Rate(view, has)
    : mpegRate(bytes);
  return rate !== null && rate >= 8000 && rate <= 192_000 ? rate : null;
}

type Has = (at: number, text: string) => boolean;

function wavRate(view: DataView, has: Has) {
  for (let at = 12; at + 16 <= view.byteLength; at += 8 + view.getUint32(at + 4, true) + (view.getUint32(at + 4, true) & 1)) {
    if (has(at, 'fmt ')) return view.getUint32(at + 12, true);
  }
  return null;
}

const flacRate = (view: DataView) => view.byteLength > 22 ? view.getUint32(18) >>> 12 : null;

function oggRate(view: DataView, has: Has) {
  if (view.byteLength < 64) return null;
  const packet = 27 + view.getUint8(26);
  // Opus always plays at 48000.
  if (has(packet, 'OpusHead')) return 48_000;
  return has(packet, '\x01vorbis') && packet + 16 <= view.byteLength ? view.getUint32(packet + 12, true) : null;
}

function mp4Rate(view: DataView, has: Has) {
  for (let at = 0; at + 8 <= view.byteLength;) {
    let size = view.getUint32(at);
    if (size === 1 && at + 16 <= view.byteLength) size = Number(view.getBigUint64(at + 8));
    if (size === 0) size = view.byteLength - at;
    if (size < 8) return null;
    if (has(at + 4, 'moov')) {
      const end = Math.min(at + size, view.byteLength) - 32;
      for (let i = at; i < end; i++) {
        if (has(i, 'mp4a')) return fullAacRate(view.getUint16(i + 28));
      }
      return null;
    }
    at += size;
  }
  return null;
}

/** Small AAC files often announce half of their real rate (HE-AAC). Asking for too much loses nothing. */
const fullAacRate = (rate: number) => rate > 0 && rate <= 24_000 ? rate * 2 : rate;

const mpegRates = [44_100, 48_000, 32_000];
const aacRates = [96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8000, 7350];

function mpegRate(bytes: Uint8Array) {
  let at = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    at = 10 + ((bytes[6] & 127) << 21 | (bytes[7] & 127) << 14 | (bytes[8] & 127) << 7 | bytes[9] & 127);
  }
  for (const end = Math.min(bytes.length - 4, at + 8192); at < end; at++) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) continue;
    const version = bytes[at + 1] >> 3 & 3;
    const layer = bytes[at + 1] >> 1 & 3;
    if (layer === 0 && (bytes[at + 1] & 0xf0) === 0xf0) return fullAacRate(aacRates[bytes[at + 2] >> 2 & 15] ?? 0) || null;
    const index = bytes[at + 2] >> 2 & 3;
    const bitrate = bytes[at + 2] >> 4;
    if (version === 1 || layer === 0 || index === 3 || bitrate === 15 || bitrate === 0) continue;
    return mpegRates[index] / (version === 3 ? 1 : version === 2 ? 2 : 4);
  }
  return null;
}
