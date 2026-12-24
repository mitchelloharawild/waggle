import { describe, expect, it } from "vitest";
import { applyEvent, EMPTY_HIVE, hiveEventSchema, stackOf, type EventData, type HiveEventInput, type HiveEventType } from "./events";
import { currentQueen, daughtersOf, mothersOf, suggestMother } from "./lineage";
import { mixedFrames, nextCode, resolveScan } from "./resolve";
import type { HiveState, TagRow } from "./types";

const KNOWN = { siteIds: new Set(["home", "creek"]), typeIds: new Set(["nuc", "langstroth"]) };
let n = 0;
const at = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString();

function send<T extends HiveEventType>(state: HiveState, type: T, day: number, colonyId: string | null, data: EventData<T>) {
  const event = hiveEventSchema.parse({ clientId: `client-${++n}`, type, at: at(day), colonyId, data }) as HiveEventInput;
  return applyEvent(state, event, KNOWN);
}
const asset = (id: string, kind: "box" | "base" | "lid" = "box", frames = 8) => ({
  id,
  code: id.replace(/\D/g, "").padStart(3, "0"),
  kind,
  typeId: "langstroth",
  frames: kind === "box" ? frames : null,
  depth: kind === "box" ? ("deep" as const) : null,
});
const part = (id: string, kind: "box" | "base" | "lid" = "box", frames = 8) => ({ assetId: id, asset: asset(id, kind, frames) });
const queen = (id: string, over: object = {}) => ({ id, name: id, origin: "bought" as const, year: 2025, ...over });
const tag = (assetId: string | null, token = `t-${assetId}`): TagRow => ({ id: token, token, assetId, qr: true, nfc: false, label: null, revokedAt: null });

function hive(colony = "banksia", boxes = ["b1"], base: HiveState = EMPTY_HIVE, q: string | null = `q-${colony}`) {
  return send(base, "colony.started", 1, colony, {
    colony: { id: colony, name: colony, typeId: "langstroth", siteId: "home" },
    parts: [part(`${colony}-base1`, "base"), ...boxes.map((b) => part(b)), part(`${colony}-lid2`, "lid")],
    queen: q ? queen(q) : null,
  }).state;
}
const stack = (s: HiveState, colony: string) => stackOf(s, colony).map((p) => p.assetId);
const open = (s: HiveState, assetId: string) => s.placements.filter((p) => p.assetId === assetId && !p.toAt);
const reason = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { reason?: string }).reason;
  }
};

describe("moving bees to new gear", () => {
  it("moves a colony from a 5-frame nuc to an 8-frame deep, keeping its queen and history", () => {
    let s = send(EMPTY_HIVE, "colony.started", 1, "grevillea", {
      colony: { id: "grevillea", name: "Grevillea", typeId: "nuc", siteId: "creek" },
      parts: [part("n11", "base"), part("n9", "box", 5), part("n10", "lid")],
      queen: queen("q1"),
    }).state;
    s = { ...s, tags: ["n9", "n31"].map((id) => tag(id)) };
    expect(resolveScan(s, "t-n9")).toMatchObject({ kind: "colony", colony: { id: "grevillea" } });

    s = send(s, "gear.moved", 20, "grevillea", {
      remove: ["n11", "n9", "n10"],
      to: "storage",
      parts: [part("n46", "base"), part("n31"), part("n44", "lid")],
    }).state;
    expect(stack(s, "grevillea")).toEqual(["n46", "n31", "n44"]);
    expect(currentQueen(s, "grevillea")?.id).toBe("q1");
    expect(s.placements.filter((p) => p.assetId === "n9")).toMatchObject([{ colonyId: "grevillea", toAt: at(20) }]);
    expect(resolveScan(s, "t-n31")).toMatchObject({ kind: "colony", colony: { id: "grevillea" } });
    expect(resolveScan(s, "t-n9")).toMatchObject({ kind: "asset", asset: { status: "storage", statusSince: at(20) } });
  });
});

describe("boxes and the excluder", () => {
  it("puts an added box under the lid as honey, and closes it on removal", () => {
    let s = hive();
    s = send(s, "box.added", 5, "banksia", { part: part("b9") }).state;
    expect(stack(s, "banksia")).toEqual(["banksia-base1", "b1", "b9", "banksia-lid2"]);
    expect(open(s, "b1")[0].role).toBe("brood");
    expect(open(s, "b9")[0].role).toBe("honey");
    s = send(s, "box.removed", 6, "banksia", { assetId: "b9", to: "cleaning" }).state;
    expect(stackOf(s, "banksia").map((p) => p.position)).toEqual([0, 1, 2]);
    expect(s.assets.find((a) => a.id === "b9")?.status).toBe("cleaning");
  });

  it("keeps an excluder below the part it names, and asks where it goes when that part leaves", () => {
    let s = hive("banksia", ["b1", "b2", "b3"]);
    s = send(s, "excluder.set", 2, "banksia", { belowAssetId: "b2" }).state;
    const moved = send(s, "box.removed", 3, "banksia", { assetId: "b2", to: "storage", excluderBelow: "b3" }).state;
    const [e] = moved.excluders.filter((x) => !x.toAt);
    expect(moved.placements.find((p) => p.id === e.belowPlacementId)?.assetId).toBe("b3");
    const gone = send(s, "box.removed", 3, "banksia", { assetId: "b2", to: "storage" }).state;
    expect(gone.excluders.filter((x) => !x.toAt)).toEqual([]);
  });

  it("never leaves an asset in two places, and the later change wins", () => {
    const two = hive("wattle", ["w1"], hive());
    const later = send(two, "box.added", 10, "wattle", { part: { assetId: "b1", fromColonyId: "banksia" } });
    expect(later.conflicts).toEqual([]);
    expect(open(later.state, "b1")).toMatchObject([{ colonyId: "wattle" }]);

    // Another phone moved it earlier, but its change arrives second.
    const third = hive("waratah", ["r1"], later.state);
    const late = send(third, "box.added", 8, "waratah", { part: { assetId: "b1", fromColonyId: "banksia" } });
    expect(open(late.state, "b1")).toMatchObject([{ colonyId: "wattle" }]);
    expect(late.conflicts).toEqual([{ assetId: "b1", keptColonyId: "wattle", otherColonyId: "waratah" }]);
    expect(stack(late.state, "waratah")).not.toContain("b1");
  });

  it("warns about mixed frame counts and counts identifiers up", () => {
    expect(mixedFrames([asset("b1"), asset("b2", "box", 10), asset("l3", "lid")])).toEqual([8, 10]);
    expect(mixedFrames([asset("b1"), asset("b2")])).toEqual([]);
    expect(nextCode([{ code: "041" }, { code: "A7" }])).toBe("042");
    expect(nextCode([])).toBe("001");
  });
});

describe("split, combine and end", () => {
  it("a split records the parent, and the queenless side raises her daughter", () => {
    const s = hive("banksia", ["b1", "b2"]);
    const stays = send(s, "colony.split", 30, "banksia", {
      colony: { id: "acacia", name: "Acacia", typeId: "langstroth" },
      parts: [{ assetId: "b2" }, part("a5", "lid")],
      queen: "stays",
    }).state;
    expect(stays.colonies.find((c) => c.id === "acacia")).toMatchObject({ parentId: "banksia", siteId: null });
    expect(stack(stays, "banksia")).toEqual(["banksia-base1", "b1", "banksia-lid2"]);
    expect(stack(stays, "acacia")).toEqual(["b2", "a5"]);
    expect(currentQueen(stays, "banksia")?.id).toBe("q-banksia");
    expect(currentQueen(stays, "acacia")).toBeUndefined();
    expect(suggestMother(stays, { origin: "reared", colonyId: "acacia", at: at(40) }).motherId).toBe("q-banksia");

    const moves = send(s, "colony.split", 30, "banksia", {
      colony: { id: "acacia", name: "Acacia", typeId: "langstroth" },
      parts: [{ assetId: "b2" }],
      queen: "moves",
    }).state;
    expect(currentQueen(moves, "acacia")?.id).toBe("q-banksia");
    expect(currentQueen(moves, "banksia")).toBeUndefined();
    expect(suggestMother(moves, { origin: "reared", colonyId: "banksia", at: at(40) }).motherId).toBe("q-banksia");
  });

  it("combining ends one colony, keeps the chosen queen and closes the right placements", () => {
    const s = hive("wattle", ["w1"], hive());
    const joined = send(s, "colony.combined", 30, "banksia", { intoColonyId: "wattle", parts: [{ assetId: "b1" }], to: "storage", queen: "this" }).state;
    expect(joined.colonies.find((c) => c.id === "banksia")).toMatchObject({ endReason: "combined", combinedIntoId: "wattle", endedAt: at(30) });
    expect(stack(joined, "banksia")).toEqual([]);
    expect(stack(joined, "wattle")).toEqual(["wattle-base1", "w1", "b1", "wattle-lid2"]);
    expect(joined.assets.find((a) => a.id === "banksia-lid2")?.status).toBe("storage");
    expect(currentQueen(joined, "wattle")?.id).toBe("q-banksia");
    expect(joined.queens.find((q) => q.id === "q-wattle")?.endedAt).toBe(at(30));
  });

  it("keeps who took over a colony that was sold", () => {
    const s = send(hive(), "colony.ended", 30, "banksia", { reason: "sold", to: "retired", newKeeperRegistration: " V1234 " }).state;
    expect(s.colonies[0]).toMatchObject({ endReason: "sold", newKeeperRegistration: "V1234", endedAt: at(30) });
  });

  it("corrects the order of the boxes, and leaves a newer order alone", () => {
    let s = hive("banksia", ["b1", "b2", "b3"]);
    s = send(s, "hive.arranged", 10, "banksia", { order: ["banksia-base1", "b3", "b1", "b2", "banksia-lid2"] }).state;
    expect(stack(s, "banksia")).toEqual(["banksia-base1", "b3", "b1", "b2", "banksia-lid2"]);
    const late = send(s, "hive.arranged", 9, "banksia", { order: ["b1", "b2", "b3"] });
    expect([late.late, stack(late.state, "banksia")]).toEqual([true, stack(s, "banksia")]);
    // Another phone did not know about b2, and still lists a box that is not here.
    s = send(s, "hive.arranged", 11, "banksia", { order: ["banksia-base1", "b1", "gone", "b3", "banksia-lid2"] }).state;
    expect(stack(s, "banksia")).toEqual(["banksia-base1", "b1", "b2", "b3", "banksia-lid2"]);
  });

  it("refuses changes to an ended colony, but accepts a record from before it ended", () => {
    const s = send(hive(), "colony.ended", 30, "banksia", { reason: "died", to: "cleaning" }).state;
    expect(stack(s, "banksia")).toEqual([]);
    expect(reason(() => send(s, "box.added", 31, "banksia", { part: part("b9") }))).toBe("COLONY_ENDED");
    expect(reason(() => send(s, "fed", 31, "banksia", {}))).toBe("COLONY_ENDED");
    expect(reason(() => send(s, "fed", 29, "banksia", {}))).toBeUndefined();
  });
});

describe("queens and lineage", () => {
  const rear = (s: HiveState, day: number, colony: string, id: string, source?: string) => {
    const { motherId } = suggestMother(s, { origin: "reared", colonyId: colony, sourceColonyId: source, at: at(day) });
    return send(s, "queen.changed", day, colony, { queen: queen(id, { origin: "reared", motherId, year: 2026 }) }).state;
  };

  it("fills in the mother for each way a queen arrives", () => {
    const s = hive("wattle", ["w1"], hive());
    const ask = (origin: "reared" | "bought" | "swarm" | "unknown", sourceColonyId?: string) =>
      suggestMother(s, { origin, colonyId: "banksia", sourceColonyId, at: at(50) }).motherId;
    expect(ask("reared")).toBe("q-banksia");
    expect(ask("reared", "wattle")).toBe("q-wattle");
    expect(ask("bought")).toBeNull();
    expect(ask("swarm")).toBeNull();
    expect(ask("unknown")).toBeNull();
  });

  it("uses the source colony's queen on the date given", () => {
    const s = rear(hive(), 40, "banksia", "q2");
    expect(suggestMother(s, { origin: "reared", colonyId: "x", sourceColonyId: "banksia", at: at(20) }).motherId).toBe("q-banksia");
    expect(suggestMother(s, { origin: "reared", colonyId: "x", sourceColonyId: "banksia", at: at(60) }).motherId).toBe("q2");
  });

  it("suggests a daughter after a swarm leaves bees behind", () => {
    const lost = send(hive(), "colony.swarmed", 30, "banksia", { caught: null }).state;
    expect(currentQueen(lost, "banksia")).toBeUndefined();
    expect(suggestMother(lost, { origin: "reared", colonyId: "banksia", at: at(45) }).motherId).toBe("q-banksia");

    const caught = send(hive(), "colony.swarmed", 30, "banksia", {
      caught: { colony: { id: "swarm", name: "Swarm", typeId: "langstroth" }, parts: [part("s1")] },
    }).state;
    expect(currentQueen(caught, "swarm")?.id).toBe("q-banksia");
    expect(caught.queens[0].endedAt).toBeNull();
  });

  it("keeps a line of three generations after a colony ends", () => {
    let s = hive("wattle", ["w1"], hive());
    s = rear(s, 40, "wattle", "q2", "banksia");
    s = send(s, "colony.ended", 50, "wattle", { reason: "died", to: "storage" }).state;
    s = hive("acacia", ["a1"], s, null);
    s = send(s, "queen.changed", 60, "acacia", { queen: queen("q3", { origin: "reared", motherId: "q2", year: 2026 }) }).state;
    expect(mothersOf(s.queens, "q3").map((q) => q.id)).toEqual(["q2", "q-banksia"]);
    expect(daughtersOf(s.queens, "q-banksia").map((d) => [d.queen.id, d.depth])).toEqual([["q2", 1], ["q3", 2]]);
  });

  it("refuses a loop, an unknown mother and a mother younger than her daughter", () => {
    const s = rear(hive(), 40, "banksia", "q2");
    const mother = (queenId: string, patch: object) => reason(() => send(s, "queen.updated", 41, null, { queenId, patch }));
    expect(mother("q-banksia", { motherId: "q2", year: 2026 })).toBe("LINEAGE_LOOP");
    expect(mother("q2", { motherId: "q2" })).toBe("LINEAGE_LOOP");
    expect(mother("q2", { motherId: "nobody" })).toBe("MOTHER_NOT_FOUND");
    expect(mother("q2", { year: 2024 })).toBe("MOTHER_YOUNGER");
    expect(mother("q-banksia", { year: 2027 })).toBe("MOTHER_YOUNGER");
  });

  it("files a queen recorded late before the newer one", () => {
    const s = rear(rear(hive(), 40, "banksia", "q3"), 20, "banksia", "q2");
    expect(currentQueen(s, "banksia")?.id).toBe("q3");
    expect(s.reigns.find((r) => r.queenId === "q2")).toMatchObject({ fromAt: at(20), toAt: at(40) });
  });
});

describe("tags", () => {
  it("assigns a blank tag once, and refuses unknown, revoked and taken ones", () => {
    let s: HiveState = { ...hive(), tags: [tag(null, "blank"), { ...tag(null, "old"), revokedAt: at(1) }] };
    expect(resolveScan(s, "blank").kind).toBe("blank");
    expect(resolveScan(s, "old").kind).toBe("revoked");
    expect(resolveScan(s, "nope").kind).toBe("unknown");
    s = send(s, "tag.assigned", 3, null, { token: "blank", assetId: "b1" }).state;
    expect(resolveScan(s, "blank")).toMatchObject({ kind: "colony", colony: { id: "banksia" } });
    const assign = (token: string) => reason(() => send(s, "tag.assigned", 4, null, { token, assetId: "banksia-lid2" }));
    expect([assign("blank"), assign("old"), assign("nope")]).toEqual(["TAG_TAKEN", "TAG_REVOKED", "TAG_NOT_FOUND"]);
  });
});
