import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_HIVE_TYPES } from "@/lib/hive/defaults";
import { mixedFrames } from "@/lib/hive/resolve";
import { HiveDrawing, hivePieces, partPiece, type DrawnPart } from "./hive-drawing";

const part = (id: string, drawing: DrawnPart["drawing"], kind: DrawnPart["asset"]["kind"], frames: number | null = null, depth: "deep" | "ideal" | null = null): DrawnPart => ({
  id,
  drawing,
  asset: { kind, frames, depth },
});
const draw = (parts: DrawnPart[], excluder: string | null = null) => renderToStaticMarkup(<HiveDrawing parts={parts} excluderBelow={excluder} />);
const widths = (svg: string) => [...svg.matchAll(/<rect[^>]* width="([\d.]+)"/g)].map((m) => Number(m[1]));

describe("hive drawings", () => {
  it.each(DEFAULT_HIVE_TYPES.map((t) => t.drawing))("draws a %s from its parts with valid shapes", (drawing) => {
    const svg = draw([part("base", drawing, "base"), part("box", drawing, "box", null, "deep"), part("lid", drawing, "lid")]);
    expect(svg.match(/<g /g)).toHaveLength(3);
    expect(svg).not.toMatch(/NaN|undefined/);
    for (const [, d] of svg.matchAll(/ d="([^"]*c[^"]*)"/g)) {
      const curves = d.slice(d.indexOf("c") + 1).match(/-?\d*\.?\d+/g)!;
      expect(curves.length % 6).toBe(0);
    }
  });

  it("draws brood by the excluder and the order of the boxes", () => {
    const parts = ["one", "two", "three"].map((id) => part(id, "langstroth", "box", 8, "deep"));
    const nests = (svg: string) => [...svg.matchAll(/data-nest="(\w+)"/g)].map((m) => m[1]);
    expect(nests(draw(parts, "three"))).toEqual(["full", "full"]);
    expect(nests(draw(parts))).toEqual(["dome", "full"]);
    expect(nests(draw(parts.slice(0, 1)))).toEqual(["arch"]);
  });

  it("draws a hive without a separate base or lid closed, in as many pieces as it has parts", () => {
    const box = part("box", "nuc", "box", 5, "deep");
    const lid = part("lid", "nuc", "lid");
    const height = (parts: DrawnPart[]) => hivePieces(parts).find((p) => p.id === "box")!.height;
    expect(hivePieces([box]).map((p) => p.id)).toEqual(["box"]);
    expect(widths(draw([box]))).toEqual([69, 69, 69]);
    expect(widths(draw([box, lid]))).toEqual([75, 69, 69]);
    expect(height([box])).toBeGreaterThan(height([box, lid]));
    expect(height([part("base", "nuc", "base"), box, lid])).toBe(partPiece(box)!.height);
    // With a box on top, the floor is in the bottom one and the top in the other.
    expect(widths(draw([box, part("second", "nuc", "box", 5, "deep")]))).toEqual([69, 69, 69, 69]);
  });

  it("draws a Flow super flush with the box under it, without a warning", () => {
    const parts = [part("box", "flow", "box", 8, "deep"), part("super", "flow", "flowSuper", 6)];
    const [top] = widths(renderToStaticMarkup(<svg>{partPiece(parts[1])!.node}</svg>));
    const [bottom] = widths(renderToStaticMarkup(<svg>{partPiece(parts[0])!.node}</svg>));
    expect(top).toBe(bottom);
    expect(mixedFrames(parts.map((p) => p.asset))).toEqual([]);
    expect(mixedFrames([{ kind: "box", frames: 10 }, { kind: "flowSuper", frames: 6 }])).toEqual([8, 10]);
  });

  it("draws a mixed stack from each asset's own frames and depth", () => {
    const parts = [part("base", "langstroth", "base"), part("ten", "langstroth", "box", 10, "deep"), part("five", "nuc", "box", 5, "ideal"), part("lid", "nuc", "lid")];
    const pieces = hivePieces(parts, "five");
    expect(pieces.map((p) => p.id)).toEqual(["lid", "five", "excluder", "ten", "base"]);
    expect(pieces[1].height).toBeLessThan(pieces[3].height);
    const svg = draw(parts, "five");
    // The lid follows the top box, the base follows the bottom one.
    expect(widths(svg)).toEqual([75, 69, 124, 130]);
    expect(svg.match(/<line/g)!.length).toBe(5 + 1 + 10 + 3);
  });
});
