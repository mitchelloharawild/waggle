import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_HIVE_TYPES } from "@/lib/hive/defaults";
import { mixedFrames } from "@/lib/hive/resolve";
import { HiveDrawing, hivePieces, type DrawnPart } from "./hive-drawing";

const part = (id: string, drawing: DrawnPart["drawing"], kind: DrawnPart["asset"]["kind"], frames: number | null = null, depth: "deep" | "ideal" | null = null, role: "brood" | "honey" | null = null): DrawnPart => ({
  id,
  drawing,
  role,
  asset: { kind, frames, depth },
});
const draw = (parts: DrawnPart[], excluder: string | null = null) => renderToStaticMarkup(<HiveDrawing parts={parts} excluderBelow={excluder} />);
const widths = (svg: string) => [...svg.matchAll(/<rect[^>]* width="([\d.]+)"/g)].map((m) => Number(m[1]));

describe("hive drawings", () => {
  it.each(DEFAULT_HIVE_TYPES.map((t) => t.drawing))("draws a %s from its parts with valid shapes", (drawing) => {
    const svg = draw([part("base", drawing, "base"), part("box", drawing, "box", null, "deep", "brood"), part("lid", drawing, "lid")]);
    expect(svg.match(/<g /g)).toHaveLength(3);
    expect(svg).not.toMatch(/NaN|undefined/);
    for (const [, d] of svg.matchAll(/ d="([^"]+)"/g)) {
      const curves = d.slice(d.indexOf("c") + 1).match(/-?\d*\.?\d+/g)!;
      expect(curves.length % 6).toBe(0);
    }
  });

  it("draws a Flow super flush with the box under it, without a warning", () => {
    const parts = [part("box", "flow", "box", 8, "deep"), part("super", "flow", "flowSuper", 6)];
    const [top, , bottom] = widths(draw(parts));
    expect(top).toBe(bottom);
    expect(mixedFrames(parts.map((p) => p.asset))).toEqual([]);
    expect(mixedFrames([{ kind: "box", frames: 10 }, { kind: "flowSuper", frames: 6 }])).toEqual([8, 10]);
  });

  it("draws a mixed stack from each asset's own frames and depth", () => {
    const parts = [part("base", "langstroth", "base"), part("ten", "langstroth", "box", 10, "deep", "brood"), part("five", "nuc", "box", 5, "ideal", "honey"), part("lid", "nuc", "lid")];
    const pieces = hivePieces(parts, "five");
    expect(pieces.map((p) => p.id)).toEqual(["lid", "five", "excluder", "ten", "base"]);
    expect(pieces[1].height).toBeLessThan(pieces[3].height);
    const svg = draw(parts, "five");
    // The lid follows the top box, the base follows the bottom one.
    expect(widths(svg)).toEqual([75, 69, 124, 130]);
    expect(svg.match(/<line/g)!.length).toBe(5 + 1 + 10 + 3);
  });
});
