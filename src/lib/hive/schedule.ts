/** Seasons, due dates and recommended days (SPEC: Scheduling). Worked out on read, never stored. */
import { addDays, daysBetween, monthOf } from "@/lib/time";
import type { StageRow } from "./types";

export const STAGES = ["winter", "buildup", "swarm", "flow", "autumn"] as const;
export type Stage = (typeof STAGES)[number];

/** Default interval of each stage in days; null = leave shut. */
export const DEFAULT_EVERY_DAYS: Record<Stage, number | null> = { winter: null, buildup: 21, swarm: 10, flow: 21, autumn: 28 };
/** Stingless colonies ignore the stages. */
export const STINGLESS_EVERY_DAYS = 60;
/** A varroa test joins any visit this close before its due date. */
export const TEST_JOINS_DAYS = 14;
/** Winter rest is made of months with an average high below this. */
export const WINTER_BELOW_C = 15;
const MAX_WINTER_MONTHS = 4;
/** Offer to visit two colonies together when their days are this close. */
export const COMBINE_WITHIN_DAYS = 10;

export interface GoodDay {
  minHigh: number;
  maxHigh: number;
  maxWind: number;
  /** % in any one hour */
  maxRainChance: number;
}
export const DEFAULT_GOOD_DAY: GoodDay = { minHigh: 15, maxHigh: 35, maxWind: 25, maxRainChance: 30 };
/** Hives are opened from this long after sunrise, once the bees are flying. */
export const AFTER_SUNRISE_HOURS = 2;
/** And closed this long before sunset, so the bees settle before dark. */
export const BEFORE_SUNSET_HOURS = 1.5;
/** A good day has this many suitable hours in a row. */
export const GOOD_HOURS = 3;
/** An hour with this much rain is wet, however small its chance. */
export const WET_HOUR_MM = 0.5;

/** The forecast for the hour starting at `hour`, local time. */
export interface WeatherHour {
  hour: number;
  /** °C */
  temp: number;
  /** mm */
  rain: number;
  /** % chance of rain; null when the service gives none. */
  chance: number | null;
  /** km/h */
  wind: number;
}

/** One forecast day, with the hours that hives can be opened in. */
export interface WeatherDay {
  date: string;
  hours: WeatherHour[];
}

/** `late`: a good day with too few of its hours left. */
export type DayVerdict = "good" | "late" | "rain" | "hot" | "cold" | "windy";

export interface DayJudgement {
  verdict: DayVerdict;
  /** The hours that suit; null unless the day is good. */
  from: number | null;
  to: number | null;
  /** Warmest and windiest of the hours that suit, or of the whole day. */
  high: number;
  wind: number;
}

const wrap = (month: number) => ((month - 1 + 120) % 12) + 1;

/** Suggest a site's stages from the average daily high of each month (January first). */
export function suggestStages(highs: number[]): StageRow[] {
  if (highs.length !== 12) throw new Error("suggestStages needs 12 months");
  const high = (month: number) => highs[wrap(month) - 1];
  let coldest = 1;
  for (let m = 2; m <= 12; m++) if (high(m) < high(coldest)) coldest = m;

  let first = coldest;
  let last = coldest;
  const winter = high(coldest) < WINTER_BELOW_C;
  // Grow the cold run from the coldest month, taking the colder neighbour each time.
  while (winter && last - first + 1 < MAX_WINTER_MONTHS) {
    const side = high(first - 1) <= high(last + 1) ? "first" : "last";
    if (high(side === "first" ? first - 1 : last + 1) >= WINTER_BELOW_C) break;
    if (side === "first") first--;
    else last++;
  }

  const buildup = winter ? last + 1 : coldest;
  const starts: [Stage, number][] = [
    ...(winter ? [["winter", first] as [Stage, number]] : []),
    ["buildup", buildup],
    ["swarm", buildup + 2],
    ["flow", buildup + 4],
    ["autumn", buildup + 7],
  ];
  return starts.map(([stage, month]) => ({ stage, startMonth: wrap(month), everyDays: DEFAULT_EVERY_DAYS[stage] }));
}

/** The stage a month falls in, or null when the site has none. */
export function stageOfMonth(stages: StageRow[], month: number): StageRow | null {
  let best: StageRow | null = null;
  let bestGap = 12;
  for (const s of stages) {
    const gap = (month - s.startMonth + 12) % 12;
    if (gap < bestGap) [best, bestGap] = [s, gap];
  }
  return best;
}

/** The months of each stage, in calendar order from its start. */
export function stageMonths(stages: StageRow[], stage: Stage): number[] {
  const row = stages.find((s) => s.stage === stage);
  if (!row) return [];
  const months: number[] = [];
  for (let i = 0; i < 12; i++) {
    const m = wrap(row.startMonth + i);
    if (stageOfMonth(stages, m)?.stage !== stage) break;
    months.push(m);
  }
  return months;
}

/** First day on or after `day` that is not in a leave-shut stage; null when every month is shut. */
function nextOpenDay(stages: StageRow[], day: string): string | null {
  let d = day;
  for (let i = 0; i < 13; i++) {
    const stage = stageOfMonth(stages, monthOf(d));
    if (!stage || stage.everyDays !== null) return d;
    const [y, m] = d.split("-").map(Number);
    d = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  return null;
}

export interface DueInput {
  today: string;
  stages: StageRow[];
  stingless: boolean;
  /** Whether the inspection form asks this colony for a varroa test. */
  varroaAsked: boolean;
  followUpDays: number;
  varroaEveryDays: number;
  /** Local day of the last inspection; null = never inspected. */
  lastInspected: string | null;
  /** The last inspection observed queen cells, crowding or no eggs and larvae. */
  needsFollowUp: boolean;
  /** Local day of the last varroa test; null = never tested. */
  lastTested: string | null;
}

export type DueReason = "never" | "followUp" | "interval" | "varroa";

export interface VarroaDue {
  /** Null when never tested: the test is due at the next visit. */
  date: string | null;
  overdueDays: number;
  /** Whether a visit today should include a test. */
  testNow: boolean;
}

export interface Due {
  /** Null when every stage is set to leave shut. */
  date: string | null;
  reason: DueReason;
  overdueDays: number;
  /** Null when no varroa test is asked for, as for stingless types. */
  varroa: VarroaDue | null;
}

/** When a varroa test is due. */
export function varroaDue(input: DueInput): VarroaDue | null {
  if (input.stingless || !input.varroaAsked) return null;
  if (!input.lastTested) return { date: null, overdueDays: 0, testNow: true };
  const date = addDays(input.lastTested, input.varroaEveryDays);
  return {
    date,
    overdueDays: Math.max(0, daysBetween(date, input.today)),
    testNow: daysBetween(input.today, date) <= TEST_JOINS_DAYS,
  };
}

/** When a colony is due an inspection, and why. */
export function dueDate(input: DueInput): Due {
  const varroa = varroaDue(input);
  const done = (date: string | null, reason: DueReason): Due => ({
    date,
    reason,
    overdueDays: date ? Math.max(0, daysBetween(date, input.today)) : 0,
    varroa,
  });
  if (!input.lastInspected) return done(input.today, "never");

  const stages = input.stingless ? [] : input.stages;
  const stage = stageOfMonth(stages, monthOf(input.lastInspected));
  const every = input.stingless ? STINGLESS_EVERY_DAYS : stage ? stage.everyDays : DEFAULT_EVERY_DAYS.flow;
  // An inspection during a leave-shut stage is next due when the stage ends.
  let date: string | null = nextOpenDay(stages, every === null ? input.lastInspected : addDays(input.lastInspected, every));
  let reason: DueReason = "interval";

  if (input.needsFollowUp) {
    const soon = addDays(input.lastInspected, input.followUpDays);
    if (!date || soon < date) [date, reason] = [soon, "followUp"];
  }
  // An overdue test makes the colony due by itself, except while it is left shut.
  if (varroa?.date && varroa.overdueDays > 0 && (!date || varroa.date < date) && nextOpenDay(stages, input.today) === input.today) {
    [date, reason] = [varroa.date, "varroa"];
  }
  return done(date, reason);
}

/** The whole local hours to open hives in, from the hours of sunrise and sunset. Short days give the middle GOOD_HOURS. */
export function inspectHours(sunrise: number, sunset: number): { from: number; to: number } {
  const from = Math.ceil(sunrise + AFTER_SUNRISE_HOURS);
  const to = Math.floor(sunset - BEFORE_SUNSET_HOURS);
  if (to - from >= GOOD_HOURS) return { from, to };
  // Without a sunrise or sunset that day, noon stands in for the middle.
  const middle = sunset > sunrise ? (sunrise + sunset) / 2 : 12;
  const start = Math.round(middle - GOOD_HOURS / 2);
  return { from: start, to: start + GOOD_HOURS };
}

/** The longest run of hours in a row that pass, the earliest of equals; empty when shorter than GOOD_HOURS. */
function longestRun(hours: WeatherHour[], passes: (h: WeatherHour) => boolean): WeatherHour[] {
  let best: WeatherHour[] = [];
  let run: WeatherHour[] = [];
  for (const h of hours) {
    if (!passes(h)) run = [];
    else run = run.at(-1)?.hour === h.hour - 1 ? [...run, h] : [h];
    if (run.length > best.length) best = run;
  }
  return best.length >= GOOD_HOURS ? best : [];
}

/** Whether a day has enough suitable hours to open a hive, or the first reason it does not. `hour` is the local hour now, when the day is today. */
export function judgeDay(day: WeatherDay, good: GoodDay, hour = 0): DayJudgement {
  const dry = (h: WeatherHour) => h.rain < WET_HOUR_MM && (h.chance ?? 0) <= good.maxRainChance;
  const mild = (h: WeatherHour) => dry(h) && h.temp <= good.maxHigh;
  const suitable = (h: WeatherHour) => mild(h) && h.wind <= good.maxWind;
  const whole = longestRun(day.hours, suitable);
  const suits = longestRun(day.hours, (h) => h.hour >= hour && suitable(h));
  const warm = (hours: WeatherHour[]) => hours.some((h) => h.temp >= good.minHigh);
  const isGood = suits.length > 0 && warm(suits);
  const measured = isGood ? suits : day.hours;
  const verdict = (): DayVerdict => {
    if (isGood) return "good";
    if (whole.length > 0 && warm(whole)) return "late";
    if (longestRun(day.hours, dry).length === 0) return "rain";
    const mildRun = longestRun(day.hours, mild);
    if (mildRun.length === 0) return "hot";
    return warm(mildRun) ? "windy" : "cold";
  };
  return {
    verdict: verdict(),
    from: isGood ? suits[0].hour : null,
    to: isGood ? suits[suits.length - 1].hour + 1 : null,
    high: Math.max(...measured.map((h) => h.temp)),
    wind: Math.max(...measured.map((h) => h.wind)),
  };
}

export type Recommendation =
  | { kind: "day"; date: string; from: number; to: number }
  | { kind: "tooFar" }
  | { kind: "noGoodDay" }
  | { kind: "noForecast" };

/** Pick a day for a due date from the forecast. `hour` is the local hour now, so that a day nearly over is not picked. */
export function recommendDay(due: string, today: string, forecast: WeatherDay[] | null, good: GoodDay, hour = 0): Recommendation {
  const days = (forecast ?? []).filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (days.length === 0) return { kind: "noForecast" };
  if (due > days[days.length - 1].date) return { kind: "tooFar" };
  const suits = days.flatMap((d) => {
    const { from, to } = judgeDay(d, good, d.date === today ? hour : 0);
    return from !== null && to !== null && d.date >= addDays(due, -3) ? [{ kind: "day" as const, date: d.date, from, to }] : [];
  });
  if (suits.length === 0) return { kind: "noGoodDay" };
  if (due < today) return suits[0];
  return suits.reduce((a, b) => (Math.abs(daysBetween(due, b.date)) < Math.abs(daysBetween(due, a.date)) ? b : a));
}

export interface Visit {
  colonyId: string;
  due: string;
  recommendation: Recommendation;
}

/** For each visit, another visit's recommended day at the same site it could share. */
export function combineVisits(visits: Visit[]): Map<string, string> {
  const shared = new Map<string, string>();
  const days = [...new Set(visits.flatMap((v) => (v.recommendation.kind === "day" ? [v.recommendation.date] : [])))].sort();
  /** Whether a visit is still planned that day. */
  const stays = (day: string) => visits.some((o) => !shared.has(o.colonyId) && o.recommendation.kind === "day" && o.recommendation.date === day);
  for (const v of visits) {
    const own = v.recommendation.kind === "day" ? v.recommendation.date : null;
    // Someone already joins this one.
    if (own && [...shared.values()].includes(own)) continue;
    if (own && visits.some((o) => o !== v && o.recommendation.kind === "day" && o.recommendation.date === own)) continue;
    const near = days
      .filter((d) => d !== own && stays(d) && Math.abs(daysBetween(d, v.due)) <= COMBINE_WITHIN_DAYS)
      .sort((a, b) => Math.abs(daysBetween(a, v.due)) - Math.abs(daysBetween(b, v.due)));
    if (near[0]) shared.set(v.colonyId, near[0]);
  }
  return shared;
}
