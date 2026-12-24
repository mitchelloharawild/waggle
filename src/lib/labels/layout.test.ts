import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { placeLabel, QUIET, type LabelContent, type LabelSize, type PlacedLabel, type Rect } from "./layout";

const DPMM = 203 / 25.4;
const URL_ = "https://bees.example.com/t/abc234def567";
const LONG = "https://beehives.my-long-farm-name.example.org/t/abc234def567";
const measure = (text: string, size: number) => text.length * size * 0.58;
const size = (widthMm: number, heightMm: number, dotsPerMm = DPMM): LabelSize => ({ width: Math.round(widthMm * dotsPerMm), height: Math.round(heightMm * dotsPerMm), dotsPerMm });
const label = (change: Partial<LabelContent> = {}, code: string | null = "014"): LabelContent => ({
  url: URL_,
  phone: { ask: "Problem? Call", number: "0400 000 000" },
  registration: "Reg. V0000",
  number: { label: "No.", code },
  added: { label: "Added", date: code && "14 Sep 2025" },
  ...change,
});
const words = (placed: PlacedLabel | null) => placed!.lines.map((l) => l.text);
const everything = ["Problem? Call", "0400 000 000", "Reg. V0000", "No. 014", "Added 14 Sep 2025"];

/** The code can be read, and nothing touches it, the edge or anything else. */
function check(placed: PlacedLabel, { width, height, dotsPerMm }: LabelSize, url: string) {
  const { qr, lines, rules, logo } = placed;
  const side = qr.modules * qr.dots;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  qr.dark.forEach((on, i) => {
    if (!on) return;
    for (let y = 0; y < qr.dots; y++)
      for (let x = 0; x < qr.dots; x++) {
        const from = ((qr.y + Math.floor(i / qr.modules) * qr.dots + y) * width + qr.x + (i % qr.modules) * qr.dots + x) * 4;
        pixels.fill(0, from, from + 3);
      }
  });
  expect(jsQR(pixels, width, height)?.data).toBe(url);
  expect(qr.dots / dotsPerMm).toBeGreaterThanOrEqual(3 / DPMM - 0.001);
  const quiet = Math.floor(3.5 * qr.dots);
  expect(Math.min(qr.x, qr.y, width - qr.x - side, height - qr.y - side)).toBeGreaterThanOrEqual(quiet);

  const clear = QUIET * qr.dots;
  const code = { x: qr.x - clear, y: qr.y - clear, width: side + 2 * clear, height: side + 2 * clear };
  const boxes: [string, Rect][] = [
    ...lines.map((l): [string, Rect] => [l.text, { x: l.x, y: l.baseline - 0.75 * l.size, width: measure(l.text, l.size), height: 0.95 * l.size }]),
    ...rules.map((r): [string, Rect] => ["rule", r]),
    ...(logo ? [["logo", logo] as [string, Rect]] : []),
  ];
  const apart = (a: Rect, b: Rect) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
  for (const [i, [name, box]] of boxes.entries()) {
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${name} is on the label`).toBe(true);
    expect(apart(box, code), `${name} is clear of the code`).toBe(true);
    for (const [other, b] of boxes.slice(i + 1)) if (name !== "rule" && other !== "rule") expect(apart(box, b), `${name} is clear of ${other}`).toBe(true);
  }
  for (const l of lines) expect(l.size / dotsPerMm).toBeGreaterThanOrEqual(13.9 / DPMM);
}

const SIZES = [[30, 20], [40, 30], [48, 30], [20, 40], [30, 40], [57, 32], [63.5, 38.1], [48, 70], [70, 48], [50, 50], [100, 70], [150, 20], [25, 60]];

describe.each(SIZES)("a label of %f × %f mm", (w, h) => {
  it.each([URL_, LONG])("can be read, with nothing on top of anything else (%s)", (url) => {
    for (const code of ["7", "014", "BROOD-12", "ABCDEFGHIJKL", null])
      for (const change of [{}, { phone: null }, { registration: null }, { phone: null, registration: null }, { phone: { ask: "Problem? Call", number: "+61 400 000 000 ext 1" } }]) {
        const placed = placeLabel(label({ url, ...change }, code), size(w, h), measure)!;
        check(placed, size(w, h), url);
        if (code && placed.missing !== "text") expect(words(placed).join("")).toContain(code);
        expect(placed.rules.length > 0).toBe(code === null && placed.missing !== "text");
      }
  });
});

it("follows the design at each size sold", () => {
  const at = (w: number, h: number) => placeLabel(label(), size(w, h), measure)!;
  // Turned on a roll of 50 mm labels, of which 48 can be printed.
  expect(at(70, 48).qr.dots).toBe(9);
  expect(at(48, 70).qr.dots).toBe(8);
  expect(at(63.5, 38.1).qr.dots).toBe(8);
  expect(at(57, 32).qr.dots).toBe(7);
  for (const placed of [at(70, 48), at(48, 70), at(63.5, 38.1), at(57, 32)]) {
    expect(words(placed)).toEqual(everything);
    expect(placed.missing).toBe("nothing");
  }
  expect(at(40, 30).qr.dots).toBe(5);
  expect(words(at(40, 30))).toEqual(everything.slice(0, 4));
  expect(at(30, 20).qr.dots).toBe(4);
  expect(words(at(30, 20))).toEqual(["No.", "014"]);
  expect(at(30, 20)).toMatchObject({ missing: "details", logo: expect.anything() });
});

it("puts lines on a blank label, for the number and the date", () => {
  const placed = placeLabel(label({}, null), size(70, 48), measure)!;
  expect(words(placed)).toEqual(["Problem? Call", "0400 000 000", "Reg. V0000", "No.", "Added"]);
  expect(placed.rules).toHaveLength(2);
});

it("refuses a size too small for the code, and leaves the text out where there is no room", () => {
  expect(placeLabel(label(), size(12, 12), measure)).toBeNull();
  expect(placeLabel(label(), size(16, 16), measure)).toMatchObject({ missing: "text", lines: [] });
});

it("draws nothing smaller on paper on a printer with 300 dots to the inch", () => {
  const fine = 300 / 25.4;
  for (const [w, h] of SIZES) check(placeLabel(label(), size(w, h, fine), measure)!, size(w, h, fine), URL_);
});
