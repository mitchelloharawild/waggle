import jsQR from "jsqr";
import { expect, it } from "vitest";
import { placeLabel, placeText, QUIET, type Rect } from "./layout";

const DPMM = 203 / 25.4;
const URL_ = "https://bees.example.com/t/abc234def567";
const LONG = "https://beehives.my-long-farm-name.example.org/t/abc234def567";
const measure = (text: string, size: number) => text.length * size * 0.62;
const words = { hint: "Scan to open this hive", blank: "No." };
const at = (widthMm: number, heightMm: number, url = URL_, dotsPerMm = DPMM) => placeLabel(url, Math.round(widthMm * dotsPerMm), Math.round(heightMm * dotsPerMm), dotsPerMm);

it.each([[30, 20], [40, 30], [48, 30], [20, 40], [57, 32]])("reads the code of a %i × %i mm label and keeps the text clear of it", (w, h) => {
  for (const url of [URL_, LONG]) {
    const { qr, area } = at(w, h, url)!;
    const [width, height] = [Math.round(w * DPMM), Math.round(h * DPMM)];
    const side = (qr.modules + 2 * QUIET) * qr.dots;
    expect(qr.dots).toBeGreaterThanOrEqual(3);
    expect(qr.x + side <= width && qr.y + side <= height).toBe(true);
    const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
    qr.dark.forEach((on, i) => {
      if (!on) return;
      for (let y = 0; y < qr.dots; y++)
        for (let x = 0; x < qr.dots; x++) {
          const from = ((qr.y + (Math.floor(i / qr.modules) + QUIET) * qr.dots + y) * width + qr.x + ((i % qr.modules) + QUIET) * qr.dots + x) * 4;
          pixels.fill(0, from, from + 3);
        }
    });
    expect(jsQR(pixels, width, height)?.data).toBe(url);

    expect(area!.x >= qr.x + side || area!.y >= qr.y + side).toBe(true);
    for (const code of ["7", "014", "BROOD-12", "ABCDEFGHIJKL", null]) {
      const { lines, rule } = placeText({ ...words, code }, area!, DPMM, measure);
      const inside = (r: Rect) => r.x >= area!.x && r.y >= area!.y && r.x + r.width <= area!.x + area!.width && r.y + r.height <= area!.y + area!.height;
      for (const l of lines) expect(inside({ x: l.x, y: l.baseline - 0.88 * l.size + 1, width: measure(l.text, l.size) - 0.01, height: l.size }), `${code} ${l.text}`).toBe(true);
      if (code) expect(lines.map((l) => l.text).join("")).toContain(code);
      expect(rule === null).toBe(code !== null);
      if (rule) expect(inside(rule)).toBe(true);
    }
  }
});

it("refuses a size too small for the code, and leaves the text out where there is no room", () => {
  expect(at(12, 12)).toBeNull();
  expect(at(16, 16)!.area).toBeNull();
});

it("draws nothing smaller on paper on a printer with 300 dots to the inch", () => {
  const fine = 300 / 25.4;
  const { qr } = at(48, 30, URL_, fine)!;
  expect(qr.dots / fine).toBeGreaterThanOrEqual(3 / DPMM - 0.001);
});
