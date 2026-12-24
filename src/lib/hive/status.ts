/** Where one colony stands today: what to check, when it is due and whether today suits. Worked out on read. */
import { daysBetween, localDay, localHour, monthOf } from "@/lib/time";
import { openIssues, questionsFor, type AnswerState, type Issue } from "./answers";
import { inSiteOrder } from "./site-order";
import { DEFAULT_GOOD_DAY, judgeDay, stageOfMonth, type DayJudgement, type Due, type Recommendation } from "./schedule";
import type { ColonyRow, HiveTypeRow, InspectionSummary, OpenNote, QuestionRow, SiteRow, Snapshot, TreatmentRow } from "./types";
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
  /** Notes from earlier visits that are not done. */
  notes: OpenNote[];
  due: Due;
  /** Null without a site or a due date. */
  recommendation: Recommendation | null;
  /** What is left of today, when the forecast covers it. */
  weather: DayJudgement | null;
  /** The first good day after today in the forecast. */
  nextGoodDay: { date: string; from: number; to: number; high: number } | null;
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
  const hour = localHour(now, timezone);
  const questions = questionsFor(data.questions, colony.typeId);
  const states = data.answers[colony.id] ?? [];
  const last = data.inspections[colony.id] ?? null;
  const lastInspected = last && localDay(last.inspectedAt, timezone);
  const goodDay = site?.goodDay ?? DEFAULT_GOOD_DAY;
  const { due, recommendation } = colonyVisit(data, colony, today, hour);
  const forecast = site?.forecast?.days ?? [];
  const day = forecast.find((d) => d.date === today);
  return {
    site,
    type,
    timezone,
    today,
    questions,
    states,
    notes: data.notes ? (data.notes[colony.id] ?? []) : last?.nextNote ? [{ inspectionId: last.id, at: last.inspectedAt, note: last.nextNote }] : [],
    last,
    sinceLast: lastInspected ? daysBetween(lastInspected, today) : null,
    issues: openIssues(questions, states),
    due,
    recommendation,
    weather: day ? judgeDay(day, goodDay, hour) : null,
    nextGoodDay:
      forecast
        .flatMap((d) => {
          const { from, to, high } = judgeDay(d, goodDay);
          return d.date > today && from !== null && to !== null ? [{ date: d.date, from, to, high }] : [];
        })
        .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null,
    shut: !type?.stingless && stageOfMonth(site?.stages ?? [], monthOf(today))?.everyDays === null,
    treatments: data.hive.treatments
      .filter((t) => t.colonyId === colony.id && t.removeBy && !t.removedAt)
      .map((row) => {
        const date = localDay(row.removeBy!, timezone);
        return { row, date, overdueDays: Math.max(0, daysBetween(date, today)) };
      }),
  };
}

/** The living colonies of a site inspected today, and those still to go in the order they stand. */
export function siteProgress(data: Snapshot, site: SiteRow, now: Date): { done: number; total: number; left: ColonyRow[] } {
  const today = localDay(now, site.timezone);
  const live = data.hive.colonies.filter((c) => c.siteId === site.id && !c.endedAt);
  const left = live.filter((c) => {
    const last = data.inspections[c.id];
    return !last || localDay(last.inspectedAt, site.timezone) !== today;
  });
  return { done: live.length - left.length, total: live.length, left: inSiteOrder(left, site.colonyOrder) };
}
