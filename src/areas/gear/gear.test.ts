import { describe, expect, it } from "vitest";
import { DEFAULT_HIVE_TYPES } from "@/lib/hive/defaults";
import { EMPTY_HIVE, hiveEventSchema } from "@/lib/hive/events";
import { currentQueen } from "@/lib/hive/lineage";
import { SNAPSHOT_VERSION, type AssetKind, type HiveTypeRow, type Snapshot } from "@/lib/hive/types";
import { excluderAsset, nextAboveExcluder, previewEvents, stackParts, stillApplying, toEvents, type Change } from "./changes";
import { drawnHive, inStackOrder, newPart, placeInStack, spareParts, startingParts, startingSize, type Picked } from "./parts";
import { draftToQueen, emptyQueen, queenToDraft } from "./queens";

const types: HiveTypeRow[] = DEFAULT_HIVE_TYPES.map((t, sortOrder) => ({ id: t.key, archivedAt: null, sortOrder, stingless: false, ...t }));
const type = (key: string) => types.find((t) => t.key === key)!;
const empty: Snapshot = {
  version: SNAPSHOT_VERSION,
  generatedAt: "2026-06-01T00:00:00.000Z",
  group: { id: "g", name: "G", timezone: "Australia/Melbourne", joinFromTag: false, hasSettingsPin: false },
  members: [],
  sites: [],
  types,
  sections: [],
  questions: [],
  hive: EMPTY_HIVE,
  answers: {},
  inspections: {},
  sensors: [],
  notices: [],
};
const T0 = "2026-01-10T00:00:00.000Z";
const T1 = "2026-02-10T00:00:00.000Z";
const T2 = "2026-03-10T00:00:00.000Z";

/** Apply changes, checking that the server would accept their shape. */
function apply(data: Snapshot, at: string, ...changes: Change[]): Snapshot {
  const events = toEvents(changes, at);
  for (const e of events) expect(hiveEventSchema.safeParse(e).error).toBeUndefined();
  const result = previewEvents(data, events);
  expect(result.problem).toBeNull();
  return result.data;
}

function start(data: Snapshot, id: string, key: string, kinds?: AssetKind[], at = T0): Snapshot {
  const parts = startingParts(data.hive.assets, type(key), startingSize(type(key).drawing), [], kinds);
  const queen = draftToQueen(data.hive, { ...emptyQueen(`${id}-queen`, "bought"), line: `${id} line` }, { colony: { id, name: id }, at, timezone: "UTC" });
  return apply(data, at, { type: "colony.started", colonyId: id, data: { colony: { id, name: id, typeId: key }, parts, queen } });
}
const codes = (data: Snapshot, colonyId: string) => stackParts(data.hive, colonyId).map((p) => p.asset.code);
const two = start(start(empty, "a", "nuc", ["base", "box", "lid"]), "b", "langstroth");

describe("starting a hive", () => {
  it("numbers its parts in order and stacks them", () => {
    expect(codes(two, "a")).toEqual(["001", "002", "003"]);
    expect(codes(two, "b")).toEqual(["004", "005", "006"]);
    expect(stackParts(two.hive, "a").map((p) => p.asset.kind)).toEqual(["base", "box", "lid"]);
    expect(stackParts(two.hive, "a")[1].asset).toMatchObject({ frames: 5, depth: "deep" });
  });

  it.each(types.map((t) => t.key))("makes a %s that can be drawn", (key) => {
    const data = start(empty, "x", key);
    const { parts } = drawnHive(data, "x");
    expect(parts.every((p) => p.drawing === key)).toBe(true);
    expect(parts.length).toBe(key === "flow" ? 4 : key === "nuc" || key === "mating" ? 1 : 3);
  });

  it("keeps a chosen part instead of making one", () => {
    const parts = startingParts(two.hive.assets, type("langstroth"), startingSize("langstroth"), [{ assetId: stackParts(two.hive, "a")[1].asset.id }]);
    expect(parts.map((p) => p.asset?.code ?? "kept")).toEqual(["007", "kept", "008"]);
  });
});

describe("moving gear", () => {
  const box = (data: Snapshot, waiting: Picked[] = []) => newPart(data.hive.assets, waiting, "box", "langstroth", { frames: 8, depth: "deep" });

  it("moves a nuc into an 8 frame deep and stores the old parts", () => {
    const old = stackParts(two.hive, "a").map((p) => p.asset.id);
    const parts = startingParts(two.hive.assets, type("langstroth"), startingSize("langstroth"));
    const placed = placeInStack(two.hive.assets, stackParts(two.hive, "a"), new Set(old), parts);
    const after = apply(two, T1, { type: "gear.moved", colonyId: "a", data: { remove: old, to: "storage", parts: placed } });
    expect(codes(after, "a")).toEqual(["007", "008", "009"]);
    expect(spareParts(after, ["base", "box", "lid"]).map((a) => a.id)).toEqual(old);
    expect(currentQueen(after.hive, "a")?.id).toBe("a-queen");
  });

  it("puts a new box where the old one was", () => {
    let data = apply(two, T1, { type: "box.added", colonyId: "b", data: { part: box(two) } });
    const [, bottom] = stackParts(data.hive, "b");
    const parts = [box(data)];
    const leaving = new Set([bottom.asset.id]);
    const placed = placeInStack(data.hive.assets, stackParts(data.hive, "b"), leaving, parts);
    data = apply(data, T2, { type: "gear.moved", colonyId: "b", data: { remove: [...leaving], to: "storage", parts: placed } });
    expect(codes(data, "b")).toEqual(["004", "008", "007", "006"]);
  });

  it("moves the excluder up when the part above it leaves", () => {
    let data = apply(two, T1, { type: "box.added", colonyId: "b", data: { part: box(two) } });
    data = apply(data, T1, { type: "box.added", colonyId: "b", data: { part: box(data) } });
    const stack = stackParts(data.hive, "b");
    const top = stack[2].asset.id;
    data = apply(data, T1, { type: "excluder.set", colonyId: "b", data: { belowAssetId: top } });
    const next = nextAboveExcluder(stack, excluderAsset(data.hive, "b"), new Set([top]));
    expect(next).toBe(stack[3].asset.id);
    expect(nextAboveExcluder(stack, top, new Set([top, next!]))).toBeNull();
    data = apply(data, T2, { type: "box.removed", colonyId: "b", data: { assetId: top, to: "storage", excluderBelow: next } });
    expect(excluderAsset(data.hive, "b")).toBe(next);
  });

  it("sorts a base first and a lid last", () => {
    const parts = startingParts([], type("langstroth"), startingSize("langstroth"));
    expect(inStackOrder([], [parts[2], parts[1], parts[0]])).toEqual(parts);
  });
});

describe("previews", () => {
  it("refuses a time before what is already recorded, and changes nothing", () => {
    const early = toEvents([{ type: "colony.ended", colonyId: "a", data: { reason: "died", to: "storage" } }], "2026-01-01T00:00:00.000Z");
    expect(previewEvents(two, early)).toEqual({ data: two, problem: "TOO_EARLY" });
    const parts = [newPart(two.hive.assets, [], "box", "nuc", { frames: 5, depth: "deep" })];
    const later = apply(two, T2, { type: "box.added", colonyId: "a", data: { part: parts[0] } });
    const split = toEvents([{ type: "colony.split", colonyId: "a", data: { colony: { id: "c", name: "c", typeId: "nuc" }, parts: [{ assetId: parts[0].assetId, fromColonyId: "a" }], queen: "stays" } }], T1);
    expect(previewEvents(later, split).problem).toBe("TOO_EARLY");
  });

  it("names the rule a change breaks", () => {
    expect(previewEvents(two, toEvents([{ type: "colony.combined", colonyId: "a", data: { intoColonyId: "none", parts: [], to: "storage", queen: "this" } }], T1)).problem).toBe("COLONY_NOT_FOUND");
  });

  it("drops changes that need one taken back", () => {
    const part = newPart(two.hive.assets, [], "box", "langstroth", { frames: 8, depth: "deep" });
    const events = toEvents(
      [
        { type: "box.added", colonyId: "b", data: { part } },
        { type: "excluder.set", colonyId: "b", data: { belowAssetId: part.assetId } },
        { type: "fed", colonyId: "b", data: {} },
      ],
      T1,
    );
    expect(stillApplying(two, events)).toEqual(events);
    expect(stillApplying(two, events.slice(1)).map((e) => e.type)).toEqual(["fed"]);
  });
});

describe("queen records", () => {
  const arriving = { colony: { id: "a", name: "a" }, at: T1, timezone: "Australia/Melbourne" };

  it("fills in the mother from how she arrived", () => {
    expect(draftToQueen(two.hive, emptyQueen("q", "here"), arriving)).toMatchObject({ motherId: "a-queen", rearedInColonyId: "a", origin: "reared", line: "a line", name: "a 2026 (2)", year: 2026 });
    expect(draftToQueen(two.hive, { ...emptyQueen("q", "other"), sourceColonyId: "b" }, arriving)).toMatchObject({ motherId: "b-queen", rearedInColonyId: "a", line: "b line" });
    expect(draftToQueen(two.hive, emptyQueen("q", "swarm"), arriving)).toMatchObject({ motherId: null, rearedInColonyId: null, year: null, origin: "swarm" });
  });

  it("keeps what was typed over a suggestion", () => {
    const queen = draftToQueen(two.hive, { ...emptyQueen("q", "here"), motherId: null, year: "2025", line: "Local" }, arriving);
    expect(queen).toMatchObject({ motherId: null, year: 2025, name: "a 2025", line: "Local" });
  });

  it("changes nothing when a record is opened and saved", () => {
    const [stored] = two.hive.queens;
    const queen = draftToQueen(two.hive, queenToDraft(stored), { colony: null, at: stored.createdAt, timezone: "UTC" });
    expect(stored).toMatchObject(queen);
  });

  it("suggests the parent colony's queen for a split that reared its own", () => {
    const box = newPart(two.hive.assets, [], "box", "nuc", { frames: 5, depth: "deep" });
    const data = apply(two, T1, { type: "colony.split", colonyId: "a", data: { colony: { id: "c", name: "c", typeId: "nuc" }, parts: [box], queen: "stays" } });
    expect(draftToQueen(data.hive, emptyQueen("q", "here"), { ...arriving, colony: { id: "c", name: "c" }, at: T2 }).motherId).toBe("a-queen");
  });
});
