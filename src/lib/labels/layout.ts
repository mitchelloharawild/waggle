/** Where everything on a printed label goes, in printer dots. Pure. */
import QRCode from "qrcode";
import { BEE, WORDMARK, type Logo } from "./logo";

/** Everything is already in words. */
export interface LabelContent {
  url: string;
  /** Who to call about a problem, and the beekeeper's registration. Null when the group has none. */
  phone: { ask: string; number: string } | null;
  registration: string | null;
  /** The words before the number, and the number: null on a blank tag, which gets a line to write on. */
  number: { label: string; code: string | null };
  added: { label: string; date: string | null };
}
export interface LabelSize {
  /** Dots. */
  width: number;
  height: number;
  dotsPerMm: number;
}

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
export interface PlacedLabel {
  qr: LabelQr;
  logo: (Rect & { art: Logo }) | null;
  lines: TextLine[];
  /** Lines to write on. */
  rules: Rect[];
  /** What this size has no room for. */
  missing: "nothing" | "details" | "text";
}
/** Width of a bold text at a size. */
export type Measure = (text: string, size: number) => number;

/** The sizes below are for 203 dpi. A finer printer gets more dots, so nothing comes out smaller. */
const USUAL = 203 / 25.4;
/** Clear modules on each side of a QR code. At the edge of the label half a module less does. */
export const QUIET = 4;
const AT_EDGE = 3.5;
const MIN_TEXT = 14;
/** Height of a line for its size, and how far down its baseline is. */
const LINE = 1.25;
const BASELINE = 0.96;
/** Least space between the logo, the contact details and the number. */
const GAP = 8;
const RULE = 3;

/** How much goes on a label. Widths are of the text beside or below the QR code, and `sizes` fit it at that width. */
interface Tier {
  width: number;
  /** How far the text may shrink. */
  shrink: number;
  /** Fewest dots in a module. */
  dots: number;
  sizes: { text: number; phone: number; number: number };
  date: boolean;
}
const TIERS: Tier[] = [
  { width: 192, shrink: 0.9, dots: 5, sizes: { text: 21, phone: 27, number: 21 }, date: true },
  { width: 122, shrink: 0.94, dots: 4, sizes: { text: 17, phone: 17, number: 20 }, date: false },
];
/** The smallest: a bee and a large number. */
const TINY = { width: 70, dots: 3, bee: 58, label: 18, number: 36 };

/** A block of the text column, placed once its top is known. */
interface Block {
  height: number;
  place: (x: number, y: number) => Partial<Pick<PlacedLabel, "lines" | "rules" | "logo">>;
}

const logoBlock = (art: Logo, width: number): Block => {
  const height = Math.round((width * art.box[3]) / art.box[2]);
  return { height, place: (x, y) => ({ logo: { x, y, width, height, art } }) };
};

/** Lines under each other. A text of null is a line to write on, after its label. */
function textBlock(rows: { text: string | null; label?: string; size: number }[], width: number, scale: number, measure: Measure): Block | null {
  const least = MIN_TEXT * scale;
  const fitted = rows.map((row) => {
    const size = Math.floor(Math.min(row.size, (100 * width) / measure(row.text ?? row.label!, 100)));
    return { ...row, size, height: Math.ceil(size * (row.text === null ? 1.5 : LINE)) };
  });
  if (fitted.some((row) => row.size < Math.floor(least))) return null;
  return {
    height: fitted.reduce((sum, row) => sum + row.height, 0),
    place: (x, top) => {
      const lines: TextLine[] = [];
      const rules: Rect[] = [];
      let y = top;
      for (const { text, label, size, height } of fitted) {
        y += height;
        // On the lower edge, so there is room to write above a rule.
        lines.push({ text: text ?? label!, size, x, baseline: Math.round(y - (LINE - BASELINE) * size) });
        if (text === null) {
          const from = x + Math.ceil(measure(label!, size) + 0.35 * size);
          const thick = Math.round(RULE * scale);
          rules.push({ x: from, y: y - thick, width: x + width - from, height: thick });
        }
      }
      return { lines, rules };
    },
  };
}

/** The logo, who to call, and the number, for a column of this width. Null when something does not fit in it. */
function column(content: LabelContent, tier: Tier, width: number, height: number, logoWidth: number | null, scale: number, measure: Measure): Block[] | null {
  const wide = width / (tier.width * scale);
  const { phone, registration, number, added } = content;
  // A little more space changes nothing. Much more makes everything larger, as far as the height allows.
  for (let grow = Math.min(2, Math.max(Math.min(1, wide), wide / 1.25)); grow >= tier.shrink; grow -= 0.02) {
    const size = (s: number) => Math.floor(s * grow * scale);
    const across = Math.min(width, Math.floor(tier.width * grow * scale));
    const contact = [
      ...(phone ? [{ text: phone.ask, size: size(tier.sizes.text) }, { text: phone.number, size: size(tier.sizes.phone) }] : []),
      ...(registration ? [{ text: registration, size: size(tier.sizes.text) }] : []),
    ];
    const which = [
      { text: number.code === null ? null : `${number.label} ${number.code}`, label: number.label, size: size(tier.sizes.number) },
      ...(tier.date ? [{ text: number.code === null ? null : `${added.label} ${added.date}`, label: added.label, size: size(tier.sizes.text) }] : []),
    ];
    const texts = [contact, which].filter((rows) => rows.length).map((rows) => textBlock(rows, across, scale, measure));
    if (texts.includes(null)) return null;
    const blocks = [logoBlock(WORDMARK, logoWidth ?? across), ...(texts as Block[])];
    if (stackHeight(blocks, GAP * scale) <= height) return blocks;
  }
  return null;
}

/** A bee where there is room, and the number as large as fits, over up to three lines. */
function tinyColumn({ number: { label, code } }: LabelContent, width: number, height: number, bee: boolean, scale: number, measure: Measure): Block[] | null {
  const small = Math.round(TINY.label * scale);
  const above = bee ? [logoBlock(BEE, Math.min(width, Math.round(TINY.bee * scale)))] : [];
  const space = height - above.reduce((sum, b) => sum + b.height + GAP * scale, 0);
  if (code === null) {
    const tall = Math.round(56 * scale);
    if (space < tall) return null;
    const thick = Math.round(RULE * scale);
    return [...above, { height: tall, place: (x, y) => ({ lines: [{ text: label, size: small, x, baseline: Math.round(y + BASELINE * small) }], rules: [{ x, y: y + tall - thick, width, height: thick }] }) }];
  }
  const letters = [...code];
  let best: { texts: string[]; size: number } | null = null;
  for (let count = 1; count <= 3 && (best?.size ?? 0) < 24 * scale; count++) {
    const each = Math.ceil(letters.length / count);
    const texts = Array.from({ length: Math.ceil(letters.length / each) }, (_, i) => letters.slice(i * each, (i + 1) * each).join(""));
    const widest = Math.max(...texts.map((text) => measure(text, 100))) / 100;
    // Each line's height is rounded up.
    const size = Math.floor(Math.min(TINY.number * scale, width / widest, (space - Math.ceil(small * LINE) - texts.length) / (texts.length * LINE)));
    if (size > (best?.size ?? 0)) best = { texts, size };
  }
  if (!best || best.size < Math.floor(MIN_TEXT * scale)) return null;
  const rows = [{ text: label, size: small }, ...best.texts.map((text) => ({ text, size: best.size }))];
  const block = textBlock(rows, width, scale, measure);
  return block && [...above, block];
}

const stackHeight = (blocks: Block[], gap: number) => Math.ceil(blocks.reduce((sum, b) => sum + b.height, 0) + gap * (blocks.length - 1));

/** Blocks one under the other, spread over a height. */
function spread(blocks: Block[], x: number, top: number, height: number): Pick<PlacedLabel, "lines" | "rules" | "logo"> {
  const gap = blocks.length > 1 ? (height - stackHeight(blocks, 0)) / (blocks.length - 1) : 0;
  const out: Pick<PlacedLabel, "lines" | "rules" | "logo"> = { lines: [], rules: [], logo: null };
  let y = top;
  for (const block of blocks) {
    const placed = block.place(x, Math.floor(y));
    out.lines.push(...(placed.lines ?? []));
    out.rules.push(...(placed.rules ?? []));
    out.logo ??= placed.logo ?? null;
    y += block.height + gap;
  }
  return out;
}

/** The QR code with the text beside it or below it, whichever leaves the code larger. Null when no code fits. */
export function placeLabel(content: LabelContent, { width, height, dotsPerMm }: LabelSize, measure: Measure): PlacedLabel | null {
  const { modules } = QRCode.create(content.url, { errorCorrectionLevel: "M" });
  const scale = dotsPerMm / USUAL;
  const edge = Math.round(8 * scale);
  const least = (dots: number) => Math.ceil(dots * scale - 0.01);
  const fits = Math.floor(Math.min(width, height) / (modules.size + 2 * AT_EDGE));
  if (fits < least(TINY.dots)) return null;
  const qrAt = (x: number, y: number, dots: number): LabelQr => ({ x: Math.floor(x), y: Math.floor(y), modules: modules.size, dots, dark: Array.from(modules.data, Boolean) });

  const beside = (dots: number, make: (width: number, height: number) => Block[] | null) => {
    const size = modules.size * dots;
    // One module more than the clear space.
    const x = size + (2 * QUIET + 1) * dots;
    const blocks = make(width - x - edge, height - 2 * edge);
    if (!blocks) return null;
    // As tall as the code, or more where the text needs it.
    const tall = Math.max(size, stackHeight(blocks, GAP * scale));
    return { qr: qrAt(QUIET * dots, (height - size) / 2, dots), ...spread(blocks, x, (height - tall) / 2, tall) };
  };
  /** `head`: whether the first block goes above the code. */
  const stacked = (dots: number, needs: number, head: boolean, make: (width: number, size: number) => Block[] | null) => {
    const size = modules.size * dots;
    const across = Math.min(width - 2 * edge, Math.max(size, Math.round(needs * scale)));
    const blocks = make(across, size);
    if (!blocks) return null;
    const [above, below] = head ? [blocks.slice(0, 1), blocks.slice(1)] : [[], blocks];
    const [aboveTall, belowTall] = [stackHeight(above, 0), stackHeight(below, 2 * GAP * scale)];
    const clear = QUIET * dots;
    const total = (head ? aboveTall + clear : AT_EDGE * dots - edge) + size + clear + belowTall;
    if (total > height - 2 * edge) return null;
    const top = (height - total) / 2;
    const y = top + total - belowTall - clear - size;
    const x = Math.floor((width - size) / 2);
    const text = spread(below, Math.floor((width - across) / 2), y + size + clear, belowTall);
    return { qr: qrAt(x, y, dots), ...text, logo: head ? spread(above, x, top, aboveTall).logo : text.logo };
  };

  for (const tier of TIERS) {
    for (let dots = fits; dots >= least(tier.dots); dots--) {
      const placed =
        beside(dots, (w, h) => column(content, tier, w, h, null, scale, measure)) ??
        stacked(dots, tier.width, true, (w, size) => column(content, tier, w, Infinity, size, scale, measure));
      if (placed) return { ...placed, missing: "nothing" };
    }
  }
  const small = (bee: boolean) => (w: number, h: number) => (w < TINY.width * scale ? null : tinyColumn(content, w, h, bee, scale, measure));
  for (let dots = fits; dots >= least(TINY.dots); dots--) {
    const placed =
      beside(dots, small(true)) ??
      beside(dots, small(false)) ??
      stacked(dots, TINY.width, false, (w) => small(false)(w, height - (modules.size + QUIET + AT_EDGE) * dots - edge));
    if (placed) return { ...placed, missing: content.phone || content.registration ? "details" : "nothing" };
  }
  return { qr: qrAt((width - modules.size * fits) / 2, (height - modules.size * fits) / 2, fits), logo: null, lines: [], rules: [], missing: "text" };
}
