/** Where one colony stands today: what to check, when it is due and whether today suits. Worked out on read. */
import { daysBetween, localDay, monthOf } from "@/lib/time";
import { isFlagged, openIssues, questionsFor, type AnswerState, type Issue } from "./answers";
import {
  DEFAULT_GOOD_DAY,
  dueDate,
  judgeDay,
  recommendDay,
  stageOfMonth,
  type DayVerdict,
  type Due,
  type Recommendation,
  type WeatherDay,
} from "./schedule";
import type { ColonyRow, HiveTypeRow, InspectionSummary, QuestionRow, SiteRow, Snapshot, TreatmentRow } from "./types";

/** Used for a colony without a site; the same as a new site's. */
export const DEFAULT_FOLLOW_UP_DAYS = 7;
export const DEFAULT_VARROA_EVERY_DAYS = 90;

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
  recommendation: Recommendation;
  /** Today's weather, when the forecast covers it. */
  weather: { day: WeatherDay; verdict: DayVerdict } | null;
  /** The first good day after today in the forecast. */
  nextGoodDay: string | null;
  /** Hives are left shut in the stage today falls in. */
  shut: boolean;
  /** Treatments still in the hive that have a date to come out. */
  treatments: { row: TreatmentRow; date: string; overdueDays: number }[];
}

/** Whether an inspection observed queen cells, crowding or no eggs and larvae. */
export function needsFollowUp(questions: QuestionRow[], inspection: InspectionSummary | null): boolean {
  return (inspection?.answers ?? []).some((a) => {
    if (a.origin !== "observed") return false;
    const question = questions.find((q) => q.id === a.questionId);
    if (question?.key === "eggs") return a.value === "no";
    return (question?.key === "queen_cells" || question?.key === "room") && isFlagged(question, a.value);
  });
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
  const lastTest = questions.flatMap((q) => (q.kind === "varroa" ? [states.find((s) => s.questionId === q.id)?.lastTest] : []))[0];
  const stages = site?.stages ?? [];
  const stingless = type?.stingless ?? false;
  const goodDay = site?.goodDay ?? DEFAULT_GOOD_DAY;
  const due = dueDate({
    today,
    stages,
    stingless,
    inspectEveryDays: colony.inspectEveryDays,
    followUpDays: site?.followUpDays ?? DEFAULT_FOLLOW_UP_DAYS,
    varroaEveryDays: site?.varroaEveryDays ?? DEFAULT_VARROA_EVERY_DAYS,
    lastInspected,
    needsFollowUp: needsFollowUp(data.questions, last),
    lastTested: lastTest ? localDay(lastTest.at, timezone) : null,
  });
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
    recommendation: due.date ? recommendDay(due.date, today, forecast, goodDay) : { kind: "noForecast" },
    weather: day ? { day, verdict: judgeDay(day, goodDay) } : null,
    nextGoodDay:
      forecast
        .filter((d) => d.date > today && judgeDay(d, goodDay) === "good")
        .map((d) => d.date)
        .sort()[0] ?? null,
    shut: !stingless && stageOfMonth(stages, monthOf(today))?.everyDays === null,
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
