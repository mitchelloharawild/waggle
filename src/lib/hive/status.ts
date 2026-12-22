/** Where one colony stands today: what to check, when it is due and whether today suits. Worked out on read. */
import { daysBetween, localDay, monthOf } from "@/lib/time";
import { openIssues, questionsFor, type AnswerState, type Issue } from "./answers";
import { DEFAULT_GOOD_DAY, judgeDay, stageOfMonth, type DayVerdict, type Due, type Recommendation, type WeatherDay } from "./schedule";
import type { ColonyRow, HiveTypeRow, InspectionSummary, QuestionRow, SiteRow, Snapshot, TreatmentRow } from "./types";
import { colonyVisit } from "./visits";

export interface ColonyStatus {
  site: SiteRow | null;
  type: HiveTypeRow | null;
  timezone: string;
  /** Local day at the site. */
  today: string;
  /** Questions asked of this hive type. */
  questions: QuestionRow[];
  states: AnswerState[];
  last: InspectionSummary | null;
  /** Days since the last inspection; null = never inspected. */
  sinceLast: number | null;
  issues: Issue[];
  due: Due;
  /** Null without a site or a due date. */
  recommendation: Recommendation | null;
  /** Today's weather, when the forecast covers it. */
  weather: { day: WeatherDay; verdict: DayVerdict } | null;
  /** The first good day after today in the forecast. */
  nextGoodDay: string | null;
  /** Hives are left shut in the stage today falls in. */
  shut: boolean;
  /** Treatments still in the hive that have a date to come out. */
  treatments: { row: TreatmentRow; date: string; overdueDays: number }[];
}

/** Work out a colony's status from the snapshot. */
export function colonyStatus(data: Snapshot, colony: ColonyRow, now: Date): ColonyStatus {
  const site = data.sites.find((s) => s.id === colony.siteId) ?? null;
  const type = data.types.find((t) => t.id === colony.typeId) ?? null;
  const timezone = site?.timezone ?? data.group.timezone;
  const today = localDay(now, timezone);
  const questions = questionsFor(data.questions, colony.typeId);
  const states = data.answers[colony.id] ?? [];
  const last = data.inspections[colony.id] ?? null;
  const lastInspected = last && localDay(last.inspectedAt, timezone);
  const goodDay = site?.goodDay ?? DEFAULT_GOOD_DAY;
  const { due, recommendation } = colonyVisit(data, colony, today);
  const forecast = site?.forecast?.days ?? [];
  const day = forecast.find((d) => d.date === today);
  return {
    site,
    type,
    timezone,
    today,
    questions,
    states,
    last,
    sinceLast: lastInspected ? daysBetween(lastInspected, today) : null,
    issues: openIssues(questions, states),
    due,
    recommendation,
    weather: day ? { day, verdict: judgeDay(day, goodDay) } : null,
    nextGoodDay:
      forecast
        .filter((d) => d.date > today && judgeDay(d, goodDay) === "good")
        .map((d) => d.date)
        .sort()[0] ?? null,
    shut: !type?.stingless && stageOfMonth(site?.stages ?? [], monthOf(today))?.everyDays === null,
    treatments: data.hive.treatments
      .filter((t) => t.colonyId === colony.id && t.removeBy && !t.removedAt)
      .map((row) => {
        const date = localDay(row.removeBy!, timezone);
        return { row, date, overdueDays: Math.max(0, daysBetween(date, today)) };
      }),
  };
}

/** How many living colonies at a site were inspected today. */
export function siteProgress(data: Snapshot, site: SiteRow, now: Date): { done: number; total: number } {
  const today = localDay(now, site.timezone);
  const live = data.hive.colonies.filter((c) => c.siteId === site.id && !c.endedAt);
  const done = live.filter((c) => {
    const last = data.inspections[c.id];
    return last && localDay(last.inspectedAt, site.timezone) === today;
  });
  return { done: done.length, total: live.length };
}
