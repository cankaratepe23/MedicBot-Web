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
/** In kbit/s. */
const bitrates = {
  layer1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  layer2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  layer3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  lowLayer1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  low: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

/** The rate of the MP3 or AAC frame that starts here, and how many bytes it has. Null when no frame starts here. */
function frameAt(bytes: Uint8Array, at: number): { rate: number; size: number; isAac: boolean } | null {
  if (at + 6 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return null;
  const version = bytes[at + 1] >> 3 & 3;
  const layer = bytes[at + 1] >> 1 & 3;
  if (layer === 0) {
    const rate = aacRates[bytes[at + 2] >> 2 & 15];
    const size = (bytes[at + 3] & 3) << 11 | bytes[at + 4] << 3 | bytes[at + 5] >> 5;
    return (bytes[at + 1] & 0xf0) === 0xf0 && rate && size > 7 ? { rate, size, isAac: true } : null;
  }
  const isFirst = version === 3;
  const base = mpegRates[bytes[at + 2] >> 2 & 3];
  const table = layer === 3 ? (isFirst ? bitrates.layer1 : bitrates.lowLayer1)
    : !isFirst ? bitrates.low : layer === 2 ? bitrates.layer2 : bitrates.layer3;
  const bits = (table[bytes[at + 2] >> 4] ?? 0) * 1000;
  if (version === 1 || !base || !bits) return null;
  const rate = base / (isFirst ? 1 : version === 2 ? 2 : 4);
  const padding = bytes[at + 2] >> 1 & 1;
  const size = layer === 3 ? (Math.floor(12 * bits / rate) + padding) * 4
    : Math.floor((layer === 1 && !isFirst ? 72 : 144) * bits / rate) + padding;
  return { rate, size, isAac: false };
}

/**
 * A file that was cut by another program can begin in the middle of a frame, so this looks a little further. But packed
 * data of other formats also has bytes that look like a frame. Only a real one is followed by two more of the same kind.
 */
function mpegRate(bytes: Uint8Array) {
  let begin = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    begin = 10 + ((bytes[6] & 127) << 21 | (bytes[7] & 127) << 14 | (bytes[8] & 127) << 7 | bytes[9] & 127);
  }
  for (let at = begin; at < Math.min(bytes.length, begin + 8192); at++) {
    const frame = frameAt(bytes, at);
    if (!frame) continue;
    let next = at + frame.size;
    let followers = 0;
    while (followers < 2) {
      const follower = frameAt(bytes, next);
      if (follower?.rate !== frame.rate || follower.isAac !== frame.isAac) break;
      next += follower.size;
      followers++;
    }
    if (followers === 2 || (at === begin && next === bytes.length)) return frame.isAac ? fullAacRate(frame.rate) : frame.rate;
  }
  return null;
}
