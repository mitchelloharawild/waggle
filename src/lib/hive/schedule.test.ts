import { describe, expect, it } from "vitest";
import { combineVisits, DEFAULT_GOOD_DAY, dueDate, inspectHours, judgeDay, recommendDay, stageMonths, stageOfMonth, suggestStages, type DueInput, type WeatherHour } from "./schedule";
import { forecastDay as day } from "@/test/weather";

// Average daily highs, January first.
const COOL_SOUTH = [26, 26, 24, 20, 17, 14, 13.5, 15, 17, 20, 22, 24];
const COOL_NORTH = [...COOL_SOUTH.slice(6), ...COOL_SOUTH.slice(0, 6)];
const WARM = [30, 30, 29, 27, 25, 23, 22, 23, 26, 28, 29, 30];
const LONG_WINTER = [-2, 0, 5, 11, 17, 21, 23, 22, 18, 12, 6, 1];

const south = suggestStages(COOL_SOUTH);
const months = (stages: typeof south) => Object.fromEntries(stages.map((s) => [s.stage, stageMonths(stages, s.stage)]));

describe("season rule", () => {
  it("gives the sample months for a cool southern site", () => {
    expect(months(south)).toEqual({ winter: [6, 7], buildup: [8, 9], swarm: [10, 11], flow: [12, 1, 2], autumn: [3, 4, 5] });
  });

  it("shifts by six months in the north", () => {
    expect(months(suggestStages(COOL_NORTH))).toEqual({ winter: [12, 1], buildup: [2, 3], swarm: [4, 5], flow: [6, 7, 8], autumn: [9, 10, 11] });
  });

  it("has no winter rest where the coldest month is 15 °C or more", () => {
    expect(months(suggestStages(WARM))).toEqual({ buildup: [7, 8], swarm: [9, 10], flow: [11, 12, 1], autumn: [2, 3, 4, 5, 6] });
  });

  it("keeps winter rest to the four coldest months", () => {
    expect(months(suggestStages(LONG_WINTER)).winter).toEqual([12, 1, 2, 3]);
  });

  it("covers every month exactly once", () => {
    for (const highs of [COOL_SOUTH, COOL_NORTH, WARM, LONG_WINTER]) {
      const stages = suggestStages(highs);
      expect(Object.values(months(stages)).flat().sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    }
  });

  it("finds the stage across the new year", () => {
    expect(stageOfMonth(south, 1)?.stage).toBe("flow");
    expect(stageOfMonth([], 1)).toBeNull();
  });
});

const input = (over: Partial<DueInput>): DueInput => ({
  today: "2026-12-22",
  stages: south,
  stingless: false,
  varroaAsked: true,
  inspectEveryDays: null,
  followUpDays: 7,
  varroaEveryDays: 90,
  lastInspected: "2026-12-01",
  needsFollowUp: false,
  lastTested: "2026-12-01",
  ...over,
});

describe("due dates", () => {
  it("adds the interval of the stage the last inspection fell in", () => {
    expect(dueDate(input({}))).toMatchObject({ date: "2026-12-22", reason: "interval", overdueDays: 0 });
    expect(dueDate(input({ lastInspected: "2026-10-05", today: "2026-10-06" })).date).toBe("2026-10-15");
  });

  it("uses the colony's own interval when set", () => {
    expect(dueDate(input({ inspectEveryDays: 5 })).date).toBe("2026-12-06");
  });

  it("brings a colony forward to 7 days", () => {
    expect(dueDate(input({ needsFollowUp: true, lastInspected: "2026-11-28" }))).toMatchObject({ date: "2026-12-05", reason: "followUp", overdueDays: 17 });
  });

  it("keeps a sooner interval over the follow-up", () => {
    expect(dueDate(input({ needsFollowUp: true, inspectEveryDays: 3 }))).toMatchObject({ date: "2026-12-04", reason: "interval" });
  });

  it("moves a date in winter rest to the first day of the next stage", () => {
    expect(dueDate(input({ lastInspected: "2026-05-20", today: "2026-05-21" })).date).toBe("2026-08-01");
    expect(dueDate(input({ lastInspected: "2026-06-10", today: "2026-06-11" })).date).toBe("2026-08-01");
  });

  it("does not move a follow-up out of winter rest", () => {
    expect(dueDate(input({ lastInspected: "2026-05-28", today: "2026-05-29", needsFollowUp: true }))).toMatchObject({ date: "2026-06-04", reason: "followUp" });
  });

  it("makes a colony never inspected due now", () => {
    expect(dueDate(input({ lastInspected: null, lastTested: null }))).toMatchObject({ date: "2026-12-22", reason: "never" });
  });

  it("gives stingless types 60 days, no stages and no varroa test", () => {
    expect(dueDate(input({ stingless: true, lastInspected: "2026-05-01", lastTested: null, today: "2026-05-02" }))).toMatchObject({ date: "2026-06-30", varroa: null });
  });
});

describe("varroa tests", () => {
  it("never tested is due at the next visit, without making the colony due", () => {
    const due = dueDate(input({ lastInspected: "2026-12-20", lastTested: null }));
    expect(due).toMatchObject({ date: "2027-01-10", reason: "interval", varroa: { date: null, overdueDays: 0, testNow: true } });
  });

  it("is due 90 days after the last one and joins a visit within 14 days", () => {
    expect(dueDate(input({ lastTested: "2026-10-07" })).varroa).toEqual({ date: "2027-01-05", overdueDays: 0, testNow: true });
    expect(dueDate(input({ lastTested: "2026-10-08" })).varroa).toEqual({ date: "2027-01-06", overdueDays: 0, testNow: false });
  });

  it("once overdue makes the colony due by itself", () => {
    expect(dueDate(input({ lastInspected: "2026-12-20", lastTested: "2026-09-15" }))).toMatchObject({
      date: "2026-12-14",
      reason: "varroa",
      varroa: { overdueDays: 8, testNow: true },
    });
  });

  it("in winter rest shows overdue without recommending a visit", () => {
    const due = dueDate(input({ today: "2026-06-20", lastInspected: "2026-05-25", lastTested: "2026-03-01" }));
    expect(due).toMatchObject({ date: "2026-08-01", reason: "interval", overdueDays: 0 });
    expect(due.varroa?.overdueDays).toBeGreaterThan(0);
  });
});

const allDay = { from: 10, to: 16 };
const WEEK = [
  day("2026-12-22"),
  day("2026-12-23", { temp: 27 }),
  day("2026-12-24", { rain: 4 }),
  day("2026-12-25", { wind: 40 }),
  day("2026-12-26"),
  day("2026-12-27", { temp: 37 }),
  day("2026-12-28"),
];
const TODAY = "2026-12-22";

describe("recommended days", () => {
  it("judges a day", () => {
    expect(WEEK.map((d) => judgeDay(d, DEFAULT_GOOD_DAY).verdict)).toEqual(["good", "good", "rain", "windy", "good", "hot", "good"]);
    expect(judgeDay(day(TODAY, { temp: 14.9 }), DEFAULT_GOOD_DAY).verdict).toBe("cold");
  });

  const judge = (all: Partial<WeatherHour>, byHour?: Record<number, Partial<WeatherHour>>, limits = {}) =>
    judgeDay(day(TODAY, all, byHour), { ...DEFAULT_GOOD_DAY, ...limits });
  const wet = { rain: 2, chance: 90 };

  it("opens hives from 2 hours after sunrise until 1.5 before sunset", () => {
    expect(inspectHours(5.9, 20.7)).toEqual({ from: 8, to: 19 }); // Melbourne, December
    expect(inspectHours(7.6, 17.15)).toEqual({ from: 10, to: 15 }); // Melbourne, June
  });

  it("uses the middle 3 hours of a short day, or about noon when the sun does not rise or set", () => {
    expect(inspectHours(9.1, 15)).toEqual({ from: 11, to: 14 }); // Shetland, December
    expect(inspectHours(0, 0)).toEqual({ from: 11, to: 14 });
    expect(inspectHours(2.7, 24.5)).toEqual({ from: 5, to: 23 });
  });

  it("accepts an overcast day with a low chance of rain or a trace of it", () => {
    expect(judge({ rain: 0.2, chance: 30 })).toMatchObject({ verdict: "good", ...allDay });
    expect(judge({ rain: 0, chance: 31 }).verdict).toBe("rain");
    expect(judge({ rain: 0.5, chance: 10 }).verdict).toBe("rain");
    expect(judge({ rain: 0, chance: 50 }, {}, { maxRainChance: 50 }).verdict).toBe("good");
  });

  it("goes by the amount when the service gives no chance of rain", () => {
    expect(judge({ rain: 0.2, chance: null }).verdict).toBe("good");
    expect(judge({ rain: 1, chance: null }).verdict).toBe("rain");
  });

  it("needs 3 suitable hours in a row, and says which", () => {
    expect(judge({}, { 13: wet, 14: wet, 15: wet })).toMatchObject({ verdict: "good", from: 10, to: 13 });
    expect(judge({}, { 10: wet, 11: { wind: 40 } })).toMatchObject({ verdict: "good", from: 12, to: 16, wind: 12 });
    expect(judge({}, { 12: wet, 15: wet })).toMatchObject({ verdict: "rain", from: null, to: null });
  });

  it("uses the cooler hours of a hot day and needs one warm enough hour", () => {
    expect(judge({ temp: 33 }, { 13: { temp: 37 }, 14: { temp: 38 }, 15: { temp: 38 } })).toMatchObject({ verdict: "good", from: 10, to: 13, high: 33 });
    expect(judge({ temp: 13 }, { 14: { temp: 16 } })).toMatchObject({ verdict: "good", ...allDay });
    expect(judge({ temp: 13 }, { 13: wet, 14: { temp: 16 } }).verdict).toBe("cold");
  });

  it("picks the good day closest to the due date, from 3 days before", () => {
    expect(recommendDay("2026-12-27", TODAY, WEEK, DEFAULT_GOOD_DAY)).toEqual({ kind: "day", date: "2026-12-26", ...allDay });
    const early = WEEK.map((d, i) => (i > 1 ? day(d.date, { rain: 1 }) : d));
    expect(recommendDay("2026-12-28", TODAY, early, DEFAULT_GOOD_DAY)).toEqual({ kind: "noGoodDay" });
  });

  it("picks the first good day for an overdue colony", () => {
    expect(recommendDay("2026-12-05", TODAY, [day(TODAY, { wind: 38 }), ...WEEK.slice(1)], DEFAULT_GOOD_DAY)).toEqual({ kind: "day", date: "2026-12-23", ...allDay });
  });

  it("says so when no day suits, never dropping the colony", () => {
    expect(recommendDay(TODAY, TODAY, WEEK.map((d) => day(d.date, { rain: 5 })), DEFAULT_GOOD_DAY)).toEqual({ kind: "noGoodDay" });
  });

  it("handles a missing, stale or short forecast", () => {
    expect(recommendDay(TODAY, TODAY, null, DEFAULT_GOOD_DAY)).toEqual({ kind: "noForecast" });
    expect(recommendDay("2027-01-05", "2027-01-05", WEEK, DEFAULT_GOOD_DAY)).toEqual({ kind: "noForecast" });
    expect(recommendDay("2027-01-11", TODAY, WEEK, DEFAULT_GOOD_DAY)).toEqual({ kind: "tooFar" });
  });

  it("offers to share a trip within 10 days", () => {
    const shared = combineVisits([
      { colonyId: "grevillea", due: "2026-12-05", recommendation: { kind: "day", date: "2026-12-23", ...allDay } },
      { colonyId: "waratah", due: "2026-12-31", recommendation: { kind: "tooFar" } },
      { colonyId: "wattle", due: "2027-01-12", recommendation: { kind: "tooFar" } },
    ]);
    expect([...shared]).toEqual([["waratah", "2026-12-23"]]);
  });

  it("moves one of two visits, not both", () => {
    const shared = combineVisits([
      { colonyId: "a", due: "2026-12-23", recommendation: { kind: "day", date: "2026-12-23", ...allDay } },
      { colonyId: "b", due: "2026-12-26", recommendation: { kind: "day", date: "2026-12-26", ...allDay } },
    ]);
    expect(shared.size).toBe(1);
  });
});
