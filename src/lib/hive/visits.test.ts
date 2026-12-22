import { describe, expect, it } from "vitest";
import { questions } from "@/test/questions";
import { DEFAULT_GOOD_DAY, suggestStages, type WeatherDay } from "./schedule";
import type { ColonyRow, SiteRow } from "./types";
import { siteVisits, type VisitData } from "./visits";

const TODAY = "2026-12-22";
const site = {
  id: "home",
  name: "Home",
  lat: -37.8,
  lon: 145,
  timezone: "Australia/Melbourne",
  followUpDays: 7,
  varroaEveryDays: 90,
  goodDay: DEFAULT_GOOD_DAY,
  stages: suggestStages([26, 26, 24, 20, 17, 14, 13.5, 15, 17, 20, 22, 24]),
  forecast: null,
} as unknown as SiteRow;
const colony = (id: string, typeId = "langstroth") => ({ id, name: id, typeId, siteId: "home", inspectEveryDays: null, endedAt: null }) as unknown as ColonyRow;
const at = (day: string) => `${day}T01:00:00.000Z`;

/** A colony inspected and tested on the given days. */
function data(colonies: { colony: ColonyRow; inspected?: string; tested?: string; answers?: Record<string, string> }[], forecast?: WeatherDay[]): VisitData {
  return {
    group: { timezone: "Australia/Melbourne" },
    sites: [{ ...site, forecast: forecast ? { days: forecast, fetchedAt: at(TODAY) } : null }],
    types: [
      { id: "langstroth", stingless: false },
      { id: "stingless", stingless: true },
    ],
    questions: questions.map((q) => ({ ...q, typeIds: [] })),
    hive: { colonies: colonies.map((c) => c.colony) },
    inspections: Object.fromEntries(
      colonies.flatMap((c) =>
        c.inspected
          ? [[c.colony.id, { inspectedAt: at(c.inspected), answers: Object.entries(c.answers ?? {}).map(([questionId, value]) => ({ questionId, value, origin: "observed" })) }]]
          : [],
      ),
    ),
    answers: Object.fromEntries(colonies.map((c) => [c.colony.id, c.tested ? [{ questionId: "varroa", value: { seen: "no" }, lastTest: { at: at(c.tested), count: 0 } }] : []])),
  } as unknown as VisitData;
}
const day = (date: string, over: Partial<WeatherDay> = {}): WeatherDay => ({ date, high: 25, rain: 0, wind: 10, ...over });

describe("visits", () => {
  it("shows an overdue varroa test in a colony with no mites found", () => {
    const [visit] = siteVisits(data([{ colony: colony("a"), inspected: "2026-12-18", tested: "2026-09-15" }]), site, TODAY);
    expect(visit.due.varroa?.overdueDays).toBe(8);
    expect(visit.due).toMatchObject({ reason: "varroa", date: "2026-12-14" });
    expect(visit.testDue).toBe(true);
  });

  it("asks for no varroa test once its question is archived", () => {
    const known = data([{ colony: colony("a"), inspected: "2026-12-18", tested: "2026-09-15" }]);
    const asked = known.questions.map((q) => (q.kind === "varroa" ? { ...q, archivedAt: at("2026-12-01") } : q));
    const [visit] = siteVisits({ ...known, questions: asked }, site, TODAY);
    expect(visit).toMatchObject({ testDue: false, due: { varroa: null } });
  });

  it("asks no varroa test of stingless bees", () => {
    const [visit] = siteVisits(data([{ colony: colony("s", "stingless"), inspected: "2026-12-18" }]), site, TODAY);
    expect(visit.due.varroa).toBeNull();
    expect(visit.testDue).toBe(false);
  });

  it("keeps due dates without a forecast", () => {
    const [visit] = siteVisits(data([{ colony: colony("a"), inspected: "2026-11-28", tested: "2026-11-28", answers: { room: "crowded" } }]), site, TODAY);
    expect(visit.due).toMatchObject({ date: "2026-12-05", reason: "followUp", overdueDays: 17 });
    expect(visit.followUp[0].question.key).toBe("room");
    expect(visit.recommendation?.kind).not.toBe("day");
  });

  it("recommends the first good day, soonest colony first", () => {
    const visits = siteVisits(
      data(
        [
          { colony: colony("later"), inspected: "2026-12-20", tested: "2026-12-20" },
          { colony: colony("now"), inspected: "2026-11-20", tested: "2026-12-01" },
        ],
        [day(TODAY, { rain: 8 }), day("2026-12-23"), day("2026-12-24")],
      ),
      site,
      TODAY,
    );
    expect(visits.map((v) => v.colony.id)).toEqual(["now", "later"]);
    expect(visits[0].recommendation).toMatchObject({ kind: "day", date: "2026-12-23" });
  });
});
