import { forecastDay } from "@/test/weather";
import { describe, expect, it } from "vitest";
import { questions } from "@/test/questions";
import { foldInspection } from "./pending";
import { colonyStatus, siteProgress } from "./status";
import { SNAPSHOT_VERSION, type ColonyRow, type InspectionSummary, type SiteRow, type Snapshot } from "./types";
import { EMPTY_HIVE } from "./events";

const NOW = new Date("2026-12-22T00:00:00.000Z");
const colony: ColonyRow = {
  id: "banksia",
  siteId: "home",
  name: "Banksia",
  typeId: "langstroth",
  inspectEveryDays: null,
  parentId: null,
  startedAt: "2026-01-01T00:00:00.000Z",
  endedAt: null,
  endReason: null,
  combinedIntoId: null,
  newKeeperRegistration: null,
};
const site: SiteRow = {
  id: "home",
  name: "Home",
  lat: null,
  lon: null,
  timezone: "Australia/Melbourne",
  goodDay: { minHigh: 15, maxHigh: 35, maxWind: 25, maxRainChance: 30 },
  followUpDays: 7,
  varroaEveryDays: 90,
  remindersOn: false,
  sortOrder: 0,
  archivedAt: null,
  stages: [
    { stage: "winter", startMonth: 6, everyDays: null },
    { stage: "buildup", startMonth: 8, everyDays: 21 },
    { stage: "flow", startMonth: 12, everyDays: 21 },
  ],
  forecast: null,
};

const inspection = (at: string, answers: Record<string, unknown>, origin = "observed"): InspectionSummary => ({
  id: at,
  clientId: at,
  inspectedAt: at,
  memberId: null,
  nextNote: null,
  answers: Object.entries(answers).map(([questionId, value]) => ({ questionId, value, origin, label: questionId })),
});

function snapshot(last: InspectionSummary | null, over: Partial<SiteRow> = {}): Snapshot {
  return {
    version: SNAPSHOT_VERSION,
    generatedAt: NOW.toISOString(),
    group: { id: "g", name: "Bees", timezone: "UTC", joinFromTag: false, hasSettingsPin: false },
    members: [],
    sites: [{ ...site, ...over }],
    types: [{ id: "langstroth", key: "langstroth", name: "Langstroth", drawing: "langstroth", stingless: false, sortOrder: 0, archivedAt: null }],
    sections: [],
    questions,
    hive: { ...EMPTY_HIVE, colonies: [colony] },
    answers: last ? { banksia: foldInspection(questions, [], last) } : {},
    inspections: last ? { banksia: last } : {},
    sensors: [],
    notices: [],
  };
}

describe("colonyStatus", () => {
  it("is due now, with a mite test, when never inspected", () => {
    const status = colonyStatus(snapshot(null), colony, NOW);
    expect(status).toMatchObject({ last: null, sinceLast: null, issues: [], weather: null, nextGoodDay: null });
    expect(status.due).toMatchObject({ date: "2026-12-22", reason: "never", varroa: { testNow: true } });
    expect(status.recommendation).toEqual({ kind: "noForecast" });
  });

  it("comes forward to 7 days only for what was observed", () => {
    const at = "2026-12-20T00:00:00.000Z";
    const due = (answers: Record<string, unknown>, origin?: string) => colonyStatus(snapshot(inspection(at, answers, origin)), colony, NOW).due.date;
    expect(due({ honey: "low" })).toBe("2027-01-10");
    expect(due({ room: "crowded" }, "carried")).toBe("2027-01-10");
    for (const seen of [{ room: "crowded" }, { eggs: "no" }, { queen_cells: "few" }]) expect(due(seen)).toBe("2026-12-27");
  });

  it("reads today and the next good day from the forecast", () => {
    const days = [
      forecastDay("2026-12-22", { wind: 38 }),
      forecastDay("2026-12-23", { rain: 4 }),
      forecastDay("2026-12-24"),
    ];
    const status = colonyStatus(snapshot(null, { forecast: { days, fetchedAt: NOW.toISOString() } }), colony, NOW);
    expect(status.weather?.verdict).toBe("windy");
    expect(status.nextGoodDay).toMatchObject({ date: "2026-12-24", from: 10, to: 16 });
    expect(status.recommendation).toEqual({ kind: "day", date: "2026-12-24", from: 10, to: 16 });
  });

  it("leaves today out once too few of its hours are left", () => {
    const days = [forecastDay("2026-12-22"), forecastDay("2026-12-23")];
    const at = (time: string) => colonyStatus(snapshot(null, { forecast: { days, fetchedAt: NOW.toISOString() } }), colony, new Date(time));
    // 13:00 and 14:00 in Melbourne. Three hours are left, then two.
    expect(at("2026-12-22T02:00:00.000Z")).toMatchObject({ weather: { verdict: "good", from: 13 }, recommendation: { date: "2026-12-22", from: 13, to: 16 } });
    expect(at("2026-12-22T03:00:00.000Z")).toMatchObject({ weather: { verdict: "late", from: null }, recommendation: { date: "2026-12-23", from: 10 } });
  });

  it("works for a colony without a site", () => {
    const status = colonyStatus(snapshot(inspection("2026-12-01T00:00:00.000Z", { honey: "full" })), { ...colony, siteId: null }, NOW);
    expect(status).toMatchObject({ site: null, timezone: "UTC", sinceLast: 21, shut: false });
    expect(status.due.date).toBe("2026-12-22");
  });

  it("knows when hives are left shut, and what is still in the hive", () => {
    const data = snapshot(null);
    data.hive.treatments = [
      { id: "t", eventId: "e", colonyId: "banksia", product: "Strips", batch: null, amount: null, startedAt: "2026-05-01T00:00:00.000Z", removeBy: "2026-06-19T00:00:00.000Z", removedAt: null },
    ];
    const status = colonyStatus(data, colony, new Date("2026-06-22T00:00:00.000Z"));
    expect(status.shut).toBe(true);
    expect(status.treatments).toMatchObject([{ date: "2026-06-19", overdueDays: 3 }]);
  });

  it("counts the colonies done today at a site", () => {
    expect(siteProgress(snapshot(inspection(NOW.toISOString(), { honey: "full" })), site, NOW)).toEqual({ done: 1, total: 1, left: [] });
    expect(siteProgress(snapshot(null), site, NOW)).toEqual({ done: 0, total: 1, left: [colony] });
    const data = snapshot(null, { colonyOrder: ["wattle", "banksia"] });
    data.hive.colonies = [colony, { ...colony, id: "wattle" }, { ...colony, id: "gone", endedAt: NOW.toISOString() }];
    expect(siteProgress(data, data.sites[0], NOW).left.map((c) => c.id)).toEqual(["wattle", "banksia"]);
  });
});
