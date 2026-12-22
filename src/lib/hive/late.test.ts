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
