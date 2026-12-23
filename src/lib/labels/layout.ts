/** Where everything on a printed label goes, in printer dots. Pure. */
import QRCode from "qrcode";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LabelQr {
  x: number;
  y: number;
  /** Modules on a side, and dots in each. */
  modules: number;
  dots: number;
  /** Row by row. */
  dark: boolean[];
}
export interface TextLine {
  text: string;
  size: number;
  x: number;
  baseline: number;
}
/** Width of a bold text at a size. */
export type Measure = (text: string, size: number) => number;

/** Dots to the millimetre at 203 dpi. A finer printer gets more dots, so nothing comes out smaller. */
const USUAL = 203 / 25.4;
/** Clear modules on each side of a QR code. */
export const QUIET = 4;
/** Fewest dots in a module that scan well, and the smallest text. */
const MIN_DOTS = 3;
const MIN_TEXT = 14;
/** A number in smaller letters than this is broken over lines instead. */
const READABLE = 28;
/** Height of a line for its size, and how far down its baseline is. */
const LINE = 1.15;
const BASELINE = 0.88;

/** The QR code, and the space for text beside or below it (null when there is none). Null when no code fits. */
export function placeLabel(url: string, width: number, height: number, dotsPerMm: number): { qr: LabelQr; area: Rect | null } | null {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: "M" });
  const scale = dotsPerMm / USUAL;
  const side = modules.size + 2 * QUIET;
  const fits = Math.floor(Math.min(width, height) / side);
  const least = Math.ceil(MIN_DOTS * scale - 0.01);
  if (fits < least) return null;
  // Leaves about a third of the longer side for text.
  const dots = Math.max(least, Math.min(fits, Math.floor((0.65 * Math.max(width, height)) / side)));
  const size = side * dots;
  const edge = Math.round(dotsPerMm);
  const beside = width >= height;
  const qr = { x: beside ? 0 : Math.floor((width - size) / 2), y: beside ? Math.floor((height - size) / 2) : 0, modules: modules.size, dots, dark: Array.from(modules.data, Boolean) };
  const area = beside
    ? { x: size, y: edge, width: width - size - edge, height: height - 2 * edge }
    : { x: edge, y: size, width: width - 2 * edge, height: height - size - edge };
  return { qr, area: area.width >= 40 * scale && area.height >= 24 * scale ? area : null };
}

/** The number as large as fits, with the hint under it where there is room. Without a number: a line to write one on. */
export function placeText({ code, hint, blank }: { code: string | null; hint: string; blank: string }, area: Rect, dotsPerMm: number, measure: Measure): { lines: TextLine[]; rule: Rect | null } {
  const scale = dotsPerMm / USUAL;
  const smallest = Math.ceil(MIN_TEXT * scale);
  const gap = Math.round(4 * scale);
  const heightOf = (count: number, size: number) => Math.ceil(count * size * LINE);
  const place = (texts: string[], size: number, top: number): TextLine[] =>
    texts.map((text, i) => ({ text, size, x: area.x, baseline: Math.round(top + (i * LINE + BASELINE) * size) }));

  /** The hint in the space left, from its largest size down. */
  const hintIn = (height: number) => {
    for (let size = Math.round(24 * scale); size >= smallest; size--) {
      const texts = wrap(hint, size, area.width, measure);
      if (texts && heightOf(texts.length, size) <= height) return { texts, size };
    }
    return null;
  };

  if (code === null) {
    const rule = { x: area.x, y: area.y + Math.floor(area.height / 2), width: area.width, height: Math.max(2, Math.round(2 * scale)) };
    const size = Math.min(Math.round(24 * scale), Math.floor(area.height / 2 / LINE));
    const below = rule.y + rule.height + gap;
    const under = hintIn(area.y + area.height - below);
    return { lines: [...place([blank], size, rule.y - heightOf(1, size)), ...(under ? place(under.texts, under.size, below) : [])], rule };
  }

  let best = { texts: [code], size: 1 };
  for (let count = 1; count <= 3 && best.size < READABLE * scale; count++) {
    const letters = [...code];
    const each = Math.ceil(letters.length / count);
    const texts = Array.from({ length: Math.ceil(letters.length / each) }, (_, i) => letters.slice(i * each, (i + 1) * each).join(""));
    const wide = Math.max(...texts.map((text) => measure(text, 100))) / 100;
    // Rounding up a line's height can take one dot more.
    const size = Math.floor(Math.min(area.width / wide, (area.height * (count === 1 ? 0.6 : 1) - 1) / (texts.length * LINE)));
    if (size > best.size) best = { texts, size };
  }
  const used = heightOf(best.texts.length, best.size);
  const under = hintIn(area.height - used - gap);
  const total = used + (under ? gap + heightOf(under.texts.length, under.size) : 0);
  const top = area.y + Math.floor((area.height - total) / 2);
  return { lines: [...place(best.texts, best.size, top), ...(under ? place(under.texts, under.size, top + used + gap) : [])], rule: null };
}

/** Break between words. Null when a word is wider than the line. */
function wrap(text: string, size: number, width: number, measure: Measure): string[] | null {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (measure(word, size) > width) return null;
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && measure(longer, size) <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}
