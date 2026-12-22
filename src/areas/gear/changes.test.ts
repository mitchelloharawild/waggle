import { describe, expect, it } from "vitest";
import { applyEvent, EMPTY_HIVE, type HiveEventInput } from "@/lib/hive/events";
import type { HiveState, Snapshot } from "@/lib/hive/types";
import { previewEvents, type Change } from "./changes";

const at = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString();
let n = 0;
const event = (day: number, change: Change) => ({ clientId: `preview-${++n}`, at: at(day), ...change }) as HiveEventInput;
const box = (id: string) => ({ assetId: id, asset: { id, code: id, kind: "box" as const, typeId: "t", frames: 8, depth: "deep" as const } });
const known = { siteIds: new Set(["home", "creek"]), typeIds: new Set(["t"]) };

/** A colony from day 1 whose box, site, excluder and queen changed on day 12. */
const history: HiveEventInput[] = [
  event(1, { type: "colony.started", colonyId: "a", data: { colony: { id: "a", name: "A", typeId: "t", siteId: "home" }, parts: [box("a1"), box("a2")], queen: { id: "q", name: "Q", origin: "bought" } } }),
  event(12, { type: "box.added", colonyId: "a", data: { part: box("x") } }),
  event(12, { type: "site.moved", colonyId: "a", data: { siteId: "creek" } }),
  event(12, { type: "excluder.set", colonyId: "a", data: { belowAssetId: "a2" } }),
  event(12, { type: "queen.changed", colonyId: "a", data: { queen: { id: "q2", name: "Q2", origin: "bought" } } }),
];
const hive = history.reduce<HiveState>((s, e) => applyEvent(s, e, known).state, EMPTY_HIVE);
const data = { hive, sites: [{ id: "home" }, { id: "creek" }], types: [{ id: "t" }] } as Snapshot;

const changes: [string, Change][] = [
  ["removing a box", { type: "box.removed", colonyId: "a", data: { assetId: "x", to: "storage" } }],
  ["moving the colony", { type: "site.moved", colonyId: "a", data: { siteId: "home" } }],
  ["placing the excluder", { type: "excluder.set", colonyId: "a", data: { belowAssetId: "a1" } }],
  ["requeening", { type: "queen.changed", colonyId: "a", data: { queen: { id: "q3", name: "Q3", origin: "bought" } } }],
];

describe("a change dated before what is recorded", () => {
  it.each(changes)("refuses %s, and accepts it afterwards", (_, change) => {
    expect(previewEvents(data, [event(8, change)]).problem).toBe("TOO_EARLY");
    expect(previewEvents(data, [event(13, change)]).problem).toBeNull();
  });
});
