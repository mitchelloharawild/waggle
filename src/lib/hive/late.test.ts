/** Changes that reach the server after newer ones, because a phone was out of reception. */
import { describe, expect, it } from "vitest";
import { applyEvent, EMPTY_HIVE, hiveEventSchema, stackOf, type EventData, type HiveEventInput, type HiveEventType } from "./events";
import { currentQueen } from "./lineage";
import type { HiveState } from "./types";

const KNOWN = { siteIds: new Set(["home", "creek"]), typeIds: new Set(["langstroth"]) };
let n = 0;
const at = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString();

function send<T extends HiveEventType>(state: HiveState, type: T, day: number, colonyId: string | null, data: EventData<T>) {
  const event = hiveEventSchema.parse({ clientId: `late-${++n}-id`, type, at: at(day), colonyId, data }) as HiveEventInput;
  return applyEvent(state, event, KNOWN);
}
const box = (id: string) => ({ assetId: id, asset: { id, code: id, kind: "box" as const, typeId: "langstroth", frames: 8, depth: "deep" as const } });
const queen = (id: string) => ({ id, name: id, origin: "bought" as const });
const colony = (id: string) => ({ id, name: id, typeId: "langstroth", siteId: "home" });
const start = (s: HiveState, id: string) => send(s, "colony.started", 1, id, { colony: colony(id), parts: [box(`${id}1`), box(`${id}2`)], queen: queen(`q-${id}`) }).state;
const hive = () => start(start(EMPTY_HIVE, "a"), "b");
const reason = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { reason?: string }).reason;
  }
};
const placed = (s: HiveState, assetId: string) => s.placements.filter((p) => p.assetId === assetId).map((p) => [p.colonyId, p.fromAt, p.toAt]);
const reigns = (s: HiveState, colonyId: string) => s.reigns.filter((r) => r.colonyId === colonyId).map((r) => [r.queenId, r.fromAt, r.toAt]);
const requeened = () => send(hive(), "queen.changed", 12, "a", { queen: queen("new") }).state;

describe("a change dated before a newer one", () => {
  it("leaves the newer queen in place when a swarm is reported late", () => {
    const { state, late } = send(requeened(), "colony.swarmed", 10, "a", {});
    expect(late).toBe(true);
    expect(currentQueen(state, "a")).toMatchObject({ id: "new", endedAt: null });
    expect(reigns(state, "a")).toEqual([["q-a", at(1), at(10)], ["new", at(12), null]]);
    expect(state.queens.find((q) => q.id === "q-a")?.endedAt).toBe(at(10));
  });

  it("keeps the old queen alive when she had left with a caught swarm or a split", () => {
    const caught = send(requeened(), "colony.swarmed", 10, "a", { caught: { colony: colony("c"), parts: [] } }).state;
    const split = send(requeened(), "colony.split", 10, "a", { colony: colony("c"), parts: [], queen: "moves" }).state;
    for (const s of [caught, split]) {
      expect(currentQueen(s, "a")?.id).toBe("new");
      expect(currentQueen(s, "c")).toMatchObject({ id: "q-a", endedAt: null });
    }
  });

  it("files a requeening between the queens before and after it", () => {
    const { state } = send(requeened(), "queen.changed", 10, "a", { queen: queen("between") });
    expect(reigns(state, "a")).toEqual([["q-a", at(1), at(10)], ["new", at(12), null], ["between", at(10), at(12)]]);
  });

  it("keeps a colony at the site it moved to last, and each field at its last change", () => {
    let s = send(hive(), "site.moved", 12, "a", { siteId: "creek" }).state;
    s = send(s, "site.moved", 10, "a", { siteId: "home" }).state;
    expect(s.colonies[0].siteId).toBe("creek");
    s = send(s, "colony.updated", 12, "a", { inspectEveryDays: 30 }).state;
    s = send(s, "colony.updated", 10, "a", { inspectEveryDays: 5, name: "Renamed" }).state;
    expect(s.colonies[0]).toMatchObject({ inspectEveryDays: 30, name: "Renamed" });
  });

  it("does not reopen a box that was in another hive since, and reports it", () => {
    let s = send(hive(), "asset.registered", 2, null, { asset: box("x").asset }).state;
    s = send(s, "box.added", 11, "b", { part: { assetId: "x" } }).state;
    s = send(s, "box.removed", 12, "b", { assetId: "x", to: "cleaning" }).state;
    const { state, conflicts } = send(s, "box.added", 10, "a", { part: { assetId: "x" } });
    expect(placed(state, "x")).toEqual([["b", at(11), at(12)], ["a", at(10), at(11)]]);
    expect(state.assets.find((a) => a.id === "x")).toMatchObject({ status: "cleaning", statusSince: at(12) });
    expect(conflicts).toEqual([{ assetId: "x", keptColonyId: "b", otherColonyId: "a" }]);
  });

  it("files an excluder placed before the one there now", () => {
    let s = send(hive(), "excluder.set", 12, "a", { belowAssetId: "a2" }).state;
    s = send(s, "excluder.set", 10, "a", { belowAssetId: "a1" }).state;
    expect(s.excluders.map((e) => [e.fromAt, e.toAt])).toEqual([[at(12), null], [at(10), at(12)]]);
  });

  it("is refused when the newer records cannot be true with it", () => {
    const added = send(hive(), "box.added", 12, "a", { part: box("x") }).state;
    expect(reason(() => send(added, "box.removed", 10, "a", { assetId: "x", to: "cleaning" }))).toBe("TOO_EARLY");
    expect(reason(() => send(added, "colony.ended", 10, "a", { reason: "died", to: "cleaning" }))).toBe("TOO_EARLY");
    expect(reason(() => send(requeened(), "colony.ended", 10, "a", { reason: "died", to: "cleaning" }))).toBe("TOO_EARLY");
    expect(reason(() => send(requeened(), "colony.combined", 10, "b", { intoColonyId: "a", parts: [], to: "storage", queen: "this" }))).toBe("TOO_EARLY");
    const taken = send(hive(), "box.removed", 12, "b", { assetId: "b2", to: "storage" }).state;
    expect(reason(() => send(taken, "box.added", 10, "a", { part: { assetId: "b2", fromColonyId: "b" } }))).toBe("TOO_EARLY");
  });

  it("is refused when an excluder went under a part after it was taken out, however often it was moved", () => {
    let s = send(hive(), "excluder.set", 5, "a", { belowAssetId: "a2" }).state;
    s = send(s, "excluder.set", 12, "a", { belowAssetId: "a2" }).state;
    expect(reason(() => send(s, "box.removed", 10, "a", { assetId: "a2", to: "cleaning" }))).toBe("TOO_EARLY");
  });

  it("does not bring a box back into use that was put away since, but accepts one registered since", () => {
    const spare = send(hive(), "asset.registered", 11, null, { asset: box("x").asset }).state;
    expect(placed(send(spare, "box.added", 10, "a", { part: { assetId: "x" } }).state, "x")).toEqual([["a", at(10), null]]);
    const retired = send(spare, "asset.status", 12, null, { assetId: "x", status: "retired" }).state;
    expect(reason(() => send(retired, "box.added", 10, "a", { part: { assetId: "x" } }))).toBe("TOO_EARLY");
    expect(send(retired, "box.added", 13, "a", { part: { assetId: "x" } }).late).toBe(false);
  });

  it("goes by time for queens, also a few minutes apart", () => {
    const minutes = (m: number) => new Date(Date.parse(at(12)) + m * 60_000).toISOString();
    const events = [
      { clientId: "minutes-requeen", type: "queen.changed", at: minutes(3), colonyId: "a", data: { queen: queen("new") } },
      { clientId: "minutes-swarmed", type: "colony.swarmed", at: minutes(0), colonyId: "a", data: {} },
    ] as HiveEventInput[];
    const s = events.reduce((state, e) => applyEvent(state, e, KNOWN).state, hive());
    expect(currentQueen(s, "a")).toMatchObject({ id: "new", endedAt: null });
  });

  it("does not end a colony before it was moved or lost a part", () => {
    const end = (s: HiveState) => reason(() => send(s, "colony.ended", 10, "a", { reason: "died", to: "cleaning" }));
    expect(end(send(hive(), "site.moved", 12, "a", { siteId: "creek" }).state)).toBe("TOO_EARLY");
    expect(end(send(hive(), "box.removed", 12, "a", { assetId: "a2", to: "storage" }).state)).toBe("TOO_EARLY");
    expect(end(hive())).toBeUndefined();
  });

  it("raises no notice when both phones put the box in the same hive", () => {
    let s = send(hive(), "box.added", 11, "a", { part: box("x") }).state;
    s = send(s, "box.removed", 12, "a", { assetId: "x", to: "cleaning" }).state;
    expect(send(s, "box.added", 10, "a", { part: { assetId: "x" } }).conflicts).toEqual([]);
  });

  it("allows for clocks that differ by a few minutes", () => {
    const added = send(hive(), "box.added", 12, "a", { part: box("x") }).state;
    const event = { clientId: "skewed-clock", type: "box.removed", at: new Date(Date.parse(at(12)) - 60_000).toISOString(), colonyId: "a", data: { assetId: "x", to: "storage" } } as HiveEventInput;
    const { state, late } = applyEvent(added, event, KNOWN);
    expect(late).toBe(false);
    expect(placed(state, "x")).toEqual([["a", at(12), at(12)]]);
    expect(stackOf(state, "a")).toHaveLength(2);
  });

  it("never names a colony the group does not have", () => {
    expect(reason(() => send(hive(), "asset.registered", 2, "elsewhere", { asset: box("x").asset }))).toBe("COLONY_NOT_FOUND");
  });
});

describe("correcting when a colony started", () => {
  const move = (s: HiveState, day: number, colonyId = "a") => send(s, "colony.updated", 20, colonyId, { startedAt: at(day) });

  it("moves its first parts and queen along, and leaves later ones", () => {
    let s = send(hive(), "box.added", 12, "a", { part: box("x") }).state;
    s = move(s, -400).state;
    expect(s.colonies[0].startedAt).toBe(at(-400));
    expect(placed(s, "a1")).toEqual([["a", at(-400), null]]);
    expect(placed(s, "x")).toEqual([["a", at(12), null]]);
    expect(reigns(s, "a")).toEqual([["q-a", at(-400), null]]);
    expect(placed(s, "b1")).toEqual([["b", at(1), null]]);
  });

  it("leaves a part in the hive it came from until it left", () => {
    const s = send(hive(), "colony.started", 10, "c", { colony: colony("c"), parts: [{ assetId: "a2", fromColonyId: "a" }, box("c1")] }).state;
    const moved = move(s, 5, "c").state;
    expect(placed(moved, "a2")).toEqual([["a", at(1), at(10)], ["c", at(10), null]]);
    expect(placed(moved, "c1")).toEqual([["c", at(5), null]]);
  });

  it("moves later only up to the first thing recorded", () => {
    const s = send(hive(), "treated", 8, "a", { product: "Strips" }).state;
    expect(move(s, 7).state.colonies[0].startedAt).toBe(at(7));
    expect(reason(() => move(s, 9))).toBe("START_TOO_LATE");
  });

  it("refuses a day ahead, one before 1900 and a colony that came from another", () => {
    const s = send(hive(), "colony.split", 5, "a", { colony: colony("c"), parts: [], queen: "stays" }).state;
    expect(reason(() => move(s, 25))).toBe("TIME_OUT_OF_RANGE");
    expect(reason(() => send(s, "colony.updated", 20, "a", { startedAt: "1890-01-01T00:00:00.000Z" }))).toBe("TIME_OUT_OF_RANGE");
    expect(reason(() => move(s, 3, "c"))).toBe("START_FROM_PARENT");
  });

  it("keeps the newest correction when an older one arrives late", () => {
    const s = send(hive(), "colony.updated", 20, "a", { startedAt: at(-10) }).state;
    const older = send(s, "colony.updated", 15, "a", { startedAt: at(-20) });
    expect(older.late).toBe(true);
    expect(older.state.colonies[0].startedAt).toBe(at(-10));
  });
});
