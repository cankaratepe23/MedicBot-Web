import { fadeAt, toFactor, type Edit } from './edit';
import { measure, measureAll, type Peaks } from './peaks';
import { formatTime, rulerStep } from './time';
import { knobY, toSample, toX, type View } from './view';

/** A canvas can't use CSS variables by itself. */
export interface Look {
  kept: string;
  away: string;
  wave: string;
  rms: string;
  awayWave: string;
  awayRms: string;
  danger: string;
  coin: string;
  line: string;
  text: string;
  font: string;
}

export function lookOf(element: Element): Look {
  const style = getComputedStyle(element);
  const color = (name: string) => style.getPropertyValue(name).trim();
  return {
    kept: color('--wave-kept'), away: color('--wave-away'), wave: color('--wave'), rms: color('--wave-rms'),
    awayWave: color('--wave-cut'), awayRms: color('--wave-cut-rms'), danger: color('--danger'), coin: color('--coin'),
    line: color('--line'), text: color('--muted'), font: style.fontFamily,
  };
}

/** Gives the canvas as many pixels as the screen really has. Returns a context that is ready to draw in CSS pixels. */
export function prepare(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const density = window.devicePixelRatio || 1;
  const w = Math.round(width * density);
  const h = Math.round(height * density);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const context = canvas.getContext('2d')!;
  context.setTransform(density, 0, 0, density, 0, 0);
  context.clearRect(0, 0, width, height);
  return context;
}

interface Area { top: number; width: number; height: number }

/** Draws the sound as it will be saved: with the volume and the fades. What is cut away is there too, but dark. */
export function drawWave(context: CanvasRenderingContext2D, channels: Peaks[], edit: Edit, view: View, look: Look, area: Area, isSplit: boolean) {
  const { top, width, height } = area;
  const from = Math.max(0, Math.min(width, toX(view, edit.start)));
  const to = Math.max(0, Math.min(width, toX(view, edit.end)));
  context.fillStyle = look.away;
  context.fillRect(0, top, width, height);
  context.fillStyle = look.kept;
  context.fillRect(from, top, to - from, height);

  const lanes = isSplit ? channels.map(channel => [channel]) : [channels];
  const laneHeight = height / lanes.length;
  lanes.forEach((lane, i) => {
    const laneTop = top + i * laneHeight;
    if (i > 0) {
      context.fillStyle = look.line;
      context.fillRect(0, laneTop, width, 1);
    }
    const middle = laneTop + laneHeight / 2;
    const half = laneHeight / 2 - 2;
    const density = context.getTransform().a;
    if (view.scale / density < 1.5) lane.forEach(channel => drawLine(context, channel, edit, view, look, width, middle, half));
    else drawColumns(context, lane, edit, view, look, width, middle, half, density);
  });
}

/** One column for each real pixel: the outermost samples, and inside them the average loudness. */
function drawColumns(context: CanvasRenderingContext2D, lane: Peaks[], edit: Edit, view: View, look: Look, width: number, middle: number, half: number, density: number) {
  const scale = view.scale / density;
  const pixel = 1 / density;
  const volume = toFactor(edit.volume);
  const length = lane[0].samples.length;
  // The columns stay on a fixed grid of samples. Otherwise the waveform would flicker while it scrolls.
  const offset = Math.round(view.start / scale);
  const paths = { wave: new Path2D(), rms: new Path2D(), awayWave: new Path2D(), awayRms: new Path2D(), danger: new Path2D() };
  const fadeInEnd = edit.start + edit.fadeIn;
  const fadeOutStart = edit.end - edit.fadeOut;
  let lastMin = 0, lastMax = 0;

  for (let i = 0; i < width * density; i++) {
    const first = Math.floor((offset + i) * scale);
    const last = Math.max(first + 1, Math.floor((offset + i + 1) * scale));
    if (last <= 0 || first >= length) continue;
    const { min, max, rms } = lane.length === 1 ? measure(lane[0], first, last) : measureAll(lane, first, last);
    const center = (first + last) / 2;
    const isKept = center >= edit.start && center < edit.end;
    // The fades only rise or only fall inside a column, so the loudest place is at one of its ends.
    const fade = !isKept || (last > fadeInEnd && first < fadeOutStart) ? 1
      : Math.max(fadeAt(edit, Math.max(edit.start, first)), fadeAt(edit, Math.min(edit.end, last) - 1));
    const gain = volume * fade;
    const isClipping = isKept && Math.max(max, -min) * gain > 1.0001;
    let low = Math.max(-1, min * gain);
    let high = Math.min(1, max * gain);
    const ownLow = low, ownHigh = high;
    // With few samples per pixel the columns would not touch each other.
    if (scale < 16 && i > 0) {
      if (low > lastMax) low = lastMax;
      if (high < lastMin) high = lastMin;
    }
    lastMin = ownLow;
    lastMax = ownHigh;
    const x = i * pixel;
    const bar = (path: Path2D, bottom: number, top: number) =>
      path.rect(x, middle - top * half, pixel, Math.max(pixel, (top - bottom) * half));
    bar(isClipping ? paths.danger : isKept ? paths.wave : paths.awayWave, low, high);
    const inner = Math.min(rms * gain, 1);
    if (inner * half > 1) bar(isKept ? paths.rms : paths.awayRms, Math.max(-inner, low), Math.min(inner, high));
  }
  for (const name of ['awayWave', 'awayRms', 'wave', 'danger', 'rms'] as const) {
    context.fillStyle = look[name];
    context.fill(paths[name]);
  }
}

/** Far zoomed in: the line through the single samples. */
function drawLine(context: CanvasRenderingContext2D, { samples }: Peaks, edit: Edit, view: View, look: Look, width: number, middle: number, half: number) {
  const first = Math.max(0, Math.floor(view.start) - 1);
  const last = Math.min(samples.length - 1, Math.ceil(toSample(view, width)) + 1);
  const volume = toFactor(edit.volume);
  const paths = { wave: new Path2D(), awayWave: new Path2D(), danger: new Path2D() };
  const dots = { wave: new Path2D(), awayWave: new Path2D(), danger: new Path2D() };
  const hasDots = view.scale < 1 / 5;
  let lastX = 0, lastY = 0, wasClipping = false;

  for (let i = first; i <= last; i++) {
    const isKept = i >= edit.start && i < edit.end;
    const value = samples[i] * volume * (isKept ? fadeAt(edit, i) : 1);
    const isClipping = isKept && Math.abs(value) > 1.0001;
    const x = toX(view, i);
    const y = middle - Math.max(-1, Math.min(1, value)) * half;
    const isJoined = isKept && i > edit.start;
    if (i > first) {
      const path = isJoined ? (isClipping || wasClipping ? paths.danger : paths.wave) : paths.awayWave;
      path.moveTo(lastX, lastY);
      path.lineTo(x, y);
    }
    if (hasDots) {
      const path = isClipping ? dots.danger : isKept ? dots.wave : dots.awayWave;
      path.moveTo(x + 2.5, y);
      path.arc(x, y, 2.5, 0, 2 * Math.PI);
    }
    lastX = x;
    lastY = y;
    wasClipping = isClipping;
  }
  context.lineWidth = 1.5;
  context.lineJoin = 'round';
  const colors = { wave: look.rms, awayWave: look.awayRms, danger: look.danger };
  for (const name of ['awayWave', 'wave', 'danger'] as const) {
    context.strokeStyle = context.fillStyle = colors[name];
    context.stroke(paths[name]);
    context.fill(dots[name]);
  }
}

/** The fades as curves, from silent at the bottom to full at the knob. */
export function drawFades(context: CanvasRenderingContext2D, edit: Edit, view: View, look: Look, { top, width, height }: Area) {
  context.strokeStyle = look.coin;
  context.lineWidth = 1.5;
  const bottom = top + height;
  const full = top + knobY;
  const draw = (from: number, to: number) => {
    const x1 = Math.max(0, toX(view, from));
    const x2 = Math.min(width, toX(view, to));
    if (toX(view, to) - toX(view, from) < 2 || x2 <= x1) return;
    context.beginPath();
    for (let x = x1; x < x2 + 1; x++) {
      const sample = Math.min(to, toSample(view, Math.min(x, x2)));
      context.lineTo(Math.min(x, x2), bottom - fadeAt(edit, sample) * (bottom - full));
    }
    context.stroke();
  };
  if (edit.fadeIn > 0) draw(edit.start, edit.start + edit.fadeIn);
  if (edit.fadeOut > 0) draw(edit.end - 1 - edit.fadeOut, edit.end - 1);
}

export function drawRuler(context: CanvasRenderingContext2D, view: View, rate: number, length: number, look: Look, width: number, height: number) {
  const { seconds, decimals, parts } = rulerStep(view.scale / rate, 62 + 7 * Math.max(0, -Math.log10(view.scale / rate) - 2));
  context.font = `500 11px ${look.font}`;
  context.textBaseline = 'top';
  context.fillStyle = look.text;
  const small = seconds / parts;
  const first = Math.max(0, Math.ceil(view.start / rate / small));
  const last = Math.floor(Math.min(length, toSample(view, width)) / rate / small);
  for (let i = first; i <= last; i++) {
    const x = toX(view, i * small * rate);
    const isLabel = i % parts === 0;
    context.globalAlpha = isLabel ? 1 : 0.5;
    context.fillRect(Math.round(x), isLabel ? height - 8 : height - 4, 1, isLabel ? 8 : 4);
    if (!isLabel) continue;
    const text = formatTime(i * small, decimals);
    const textWidth = context.measureText(text).width;
    // The text stands beside its mark. At the right edge there is no room for it.
    if (x + 4 + textWidth <= width) context.fillText(text, x + 4, 2);
  }
  context.globalAlpha = 1;
}
