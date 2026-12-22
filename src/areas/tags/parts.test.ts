import { describe, expect, it } from "vitest";
import type { AssetRow, TagRow } from "@/lib/hive/types";
import { activeTags, partsNumbered, startingPart, untagged } from "./parts";

const asset = (id: string, code: string, extra: Partial<AssetRow> = {}): AssetRow => ({
  id,
  code,
  kind: "box",
  typeId: "langstroth",
  frames: 8,
  depth: "deep",
  status: "storage",
  statusSince: "2026-12-01T00:00:00.000Z",
  notes: null,
  ...extra,
});
const tag = (id: string, assetId: string | null, revokedAt: string | null = null): TagRow => ({ id, token: id, assetId, qr: true, nfc: false, label: null, revokedAt });

describe("finding a part by its number", () => {
  it("ignores leading zeros and puts retired parts last", () => {
    const assets = [asset("a", "014", { status: "retired" }), asset("b", "014"), asset("c", "140"), asset("d", "0")];
    expect(partsNumbered(assets, " 14 ").map((a) => a.id)).toEqual(["b", "a"]);
    expect(partsNumbered(assets, "000").map((a) => a.id)).toEqual(["d"]);
    expect(partsNumbered(assets, "4")).toEqual([]);
  });
});

describe("tags of parts", () => {
  const hive = { assets: [asset("a", "010"), asset("b", "9"), asset("c", "011"), asset("d", "012", { status: "retired" })], tags: [tag("t1", null), tag("t2", "a"), tag("t3", "b"), tag("t4", "c", "2026-12-01T00:00:00.000Z")] };
  it("lists working tags by number, blank ones last", () => {
    expect(activeTags(hive).map((x) => x.tag.id)).toEqual(["t3", "t2", "t1"]);
  });
  it("counts a part whose tag was removed as untagged, but not a retired one", () => {
    expect(untagged(hive).map((a) => a.id)).toEqual(["c"]);
  });
  it("starts a new part like the last one of its kind", () => {
    expect(startingPart(hive.assets, "box", "langstroth")).toEqual({ kind: "box", typeId: "langstroth", code: "013", frames: 8, depth: "deep" });
    expect(startingPart(hive.assets, "lid", "langstroth")).toMatchObject({ frames: null, depth: null });
  });
});
