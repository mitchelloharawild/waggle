import { describe, expect, it } from "vitest";
import { DEFAULT_HIVE_TYPES } from "@/lib/hive/defaults";
import { EMPTY_HIVE } from "@/lib/hive/events";
import { SNAPSHOT_VERSION, type Snapshot } from "@/lib/hive/types";
import { addExcluder, arrangeChanges, arrangementOf, canExclude, EXCLUDER, kindsIn, putBack, putIn, step, takeOut, type Arrangement } from "./arrange";
import { excluderAsset, previewEvents, stackParts, toEvents, type Change } from "./changes";

const T0 = "2026-01-10T00:00:00.000Z";
const T1 = "2026-02-10T00:00:00.000Z";
const part = (id: string, kind: "box" | "base" | "lid" = "box") => ({ assetId: id, asset: { id, code: id, kind, typeId: "langstroth", frames: 8, depth: "deep" as const } });
const run = (data: Snapshot, at: string, changes: Change[]) => {
  const { data: after, problem } = previewEvents(data, toEvents(changes, at));
  expect(problem).toBeNull();
  return after;
};
const empty: Snapshot = {
  version: SNAPSHOT_VERSION,
  generatedAt: T0,
  group: { id: "g", name: "G", timezone: "UTC", joinFromTag: false, hasSettingsPin: false },
  members: [],
  sites: [],
  types: DEFAULT_HIVE_TYPES.map((t, sortOrder) => ({ id: t.key, archivedAt: null, sortOrder, stingless: false, ...t })),
  sections: [],
  questions: [],
  hive: EMPTY_HIVE,
  answers: {},
  inspections: {},
  sensors: [],
  notices: [],
};
/** Base, three boxes with an excluder under the top one, and a lid. */
const data = run(empty, T0, [
  { type: "colony.started", colonyId: "c", data: { colony: { id: "c", name: "C", typeId: "langstroth" }, parts: [part("base", "base"), part("a"), part("b"), part("top"), part("lid", "lid")] } },
  { type: "excluder.set", colonyId: "c", data: { belowAssetId: "top" } },
  { type: "asset.registered", data: { asset: part("spare").asset } },
]);
const now = arrangementOf(data, "c");
const move = (value: Arrangement, id: string, by: 1 | -1) => {
  const next = step(value.order, kindsIn(data, value), id, by);
  return next && { ...value, order: next.order };
};
const saved = (value: Arrangement) => {
  const changes = arrangeChanges(data, "c", value, T1);
  const after = run(data, T1, changes);
  return { types: changes.map((c) => c.type), order: stackParts(after.hive, "c").map((p) => p.asset.id), excluder: excluderAsset(after.hive, "c") };
};

describe("rearranging a hive", () => {
  it("changes nothing when nothing moved", () => {
    expect(now.order).toEqual(["base", "a", "b", EXCLUDER, "top", "lid"]);
    expect(arrangeChanges(data, "c", now, T1)).toEqual([]);
  });

  it("moves a box past the excluder without leaving it bare", () => {
    const next = move(now, "b", 1)!;
    expect(next.order).toEqual(["base", "a", EXCLUDER, "b", "top", "lid"]);
    expect(move(next, "a", 1)!.order).toEqual(["base", "b", EXCLUDER, "a", "top", "lid"]);
    expect(saved(next)).toEqual({ types: ["excluder.set"], order: ["base", "a", "b", "top", "lid"], excluder: "b" });
    expect(move(now, "top", -1)!.order).toEqual(["base", "a", "top", EXCLUDER, "b", "lid"]);
    expect(saved(move(now, "top", -1)!)).toEqual({ types: ["hive.arranged", "excluder.set"], order: ["base", "a", "top", "b", "lid"], excluder: "b" });
  });

  it("keeps the base at the bottom, the lid on top and the excluder between boxes", () => {
    expect(move(now, "a", -1)).toBeNull();
    expect(move(now, "top", 1)).toBeNull();
    expect(move(now, EXCLUDER, 1)).toBeNull();
    expect(move(now, "lid", -1)).toBeNull();
    const low = move(now, EXCLUDER, -1)!;
    expect(low.order).toEqual(["base", "a", EXCLUDER, "b", "top", "lid"]);
    expect(move(low, EXCLUDER, -1)).toBeNull();
  });

  it("takes a box out, puts one in and corrects a number at once", () => {
    let next = putIn(data, takeOut(data, now, "a", "cleaning"), { assetId: "spare" });
    next = { ...next, codes: { b: " 77 " } };
    expect(next.order).toEqual(["base", "b", EXCLUDER, "top", "spare", "lid"]);
    expect(saved(next)).toEqual({ types: ["box.removed", "box.added", "asset.updated"], order: ["base", "b", "top", "spare", "lid"], excluder: "top" });
    expect(putBack(data, next, "a")).toMatchObject({ order: ["base", "b", EXCLUDER, "top", "spare", "a", "lid"], gone: [] });
  });

  it("removes an excluder left without a box above it, and can add one again", () => {
    const next = takeOut(data, now, "top", "storage");
    expect(next.order).toEqual(["base", "a", "b", "lid"]);
    expect(saved(next).excluder).toBeNull();
    expect(canExclude(data, next)).toBe(true);
    expect(saved(addExcluder(data, next)).excluder).toBe("b");
  });

  it("moves the excluder under the next box when the one above it leaves", () => {
    const low = move(now, EXCLUDER, -1)!;
    const without = takeOut(data, low, "b", "storage");
    expect(saved(without)).toMatchObject({ order: ["base", "a", "top", "lid"], excluder: "top" });
  });
});
