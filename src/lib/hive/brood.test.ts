import { expect, it } from "vitest";
import { nestsOf, roleOf } from "./brood";
import type { AssetKind } from "./types";

const stack = (...kinds: AssetKind[]) => kinds.map((kind, i) => ({ id: String(i), asset: { kind } }));

it("fills every box under the excluder with brood", () => {
  expect(nestsOf(stack("base", "box", "box", "box", "lid"), "3")).toEqual(["none", "full", "full", "none", "none"]);
});

it("curves the nest into the second box without an excluder", () => {
  expect(nestsOf(stack("base", "box", "lid"), null)).toEqual(["none", "arch", "none"]);
  expect(nestsOf(stack("box", "box"), null)).toEqual(["full", "dome"]);
  expect(nestsOf(stack("base", "box", "box", "box", "lid"), null)).toEqual(["none", "full", "dome", "none", "none"]);
});

it("ignores an excluder without a box under it, and never puts brood in a Flow super", () => {
  expect(nestsOf(stack("base", "box", "box"), "1")).toEqual(["none", "full", "dome"]);
  expect(nestsOf(stack("box", "flowSuper"), null)).toEqual(["arch", "none"]);
  expect([roleOf("box", "dome"), roleOf("box", "none"), roleOf("flowSuper", "none"), roleOf("lid", "none")]).toEqual(["brood", "honey", "honey", null]);
});
