/** The due date and recommended day of every colony, from a snapshot. Pure. */
import { localDay } from "@/lib/time";
import { questionsFor } from "./answers";
import { combineVisits, dueDate, recommendDay, varroaDue, type Due, type DueInput, type Recommendation } from "./schedule";
import type { ColonyRow, QuestionRow, SiteRow, Snapshot } from "./types";

/** Answers that bring the next inspection forward, by question key. */
const FOLLOW_UP: Record<string, string[]> = { eggs: ["no"], queen_cells: ["few", "many"], room: ["crowded"] };

export type VisitData = Pick<Snapshot, "group" | "sites" | "types" | "questions" | "hive" | "answers" | "inspections">;

export interface ColonyVisit {
  colony: ColonyRow;
  due: Due;
  /** The answers of the last inspection that need an early follow-up. */
  followUp: { question: QuestionRow; value: string }[];
  /** Null when there is no due date, because every month is left shut. */
  recommendation: Recommendation | null;
  /** A day another colony at the site is visited, close enough to save a trip. */
  shareDay: string | null;
  /** Whether a varroa test joins the visit. */
  testDue: boolean;
}

/** What the last inspection of a colony saw that needs an early follow-up. */
function followUpAnswers(data: VisitData, colonyId: string): ColonyVisit["followUp"] {
  return (data.inspections[colonyId]?.answers ?? []).flatMap((a) => {
    const question = data.questions.find((q) => q.id === a.questionId);
    const matches = question && a.origin === "observed" && FOLLOW_UP[question.key]?.includes(String(a.value));
    return matches ? [{ question, value: String(a.value) }] : [];
  });
}

/** Work out one colony's visit, without looking at its neighbours. `hour` is the local hour now. */
export function colonyVisit(data: VisitData, colony: ColonyRow, today: string, hour = 0): ColonyVisit {
  const site = data.sites.find((s) => s.id === colony.siteId) ?? null;
  const type = data.types.find((t) => t.id === colony.typeId);
  const timezone = site?.timezone ?? data.group.timezone;
  const varroa = questionsFor(data.questions, colony.typeId).find((q) => q.kind === "varroa");
  const last = data.inspections[colony.id];
  const lastTest = varroa && data.answers[colony.id]?.find((a) => a.questionId === varroa.id)?.lastTest;
  const followUp = followUpAnswers(data, colony.id);
  const input: DueInput = {
    today,
    stages: site?.stages ?? [],
    stingless: Boolean(type?.stingless),
    varroaAsked: Boolean(varroa),
    followUpDays: site?.followUpDays ?? 7,
    varroaEveryDays: site?.varroaEveryDays ?? 90,
    lastInspected: last ? localDay(last.inspectedAt, timezone) : null,
    needsFollowUp: followUp.length > 0,
    lastTested: lastTest ? localDay(lastTest.at, timezone) : null,
  };
  const due = dueDate(input);
  const recommendation = due.date && site ? recommendDay(due.date, today, site.forecast?.days ?? null, site.goodDay, hour) : null;
  const visitDay = recommendation?.kind === "day" ? recommendation.date : due.date && due.date > today ? due.date : today;
  return { colony, due, followUp, recommendation, shareDay: null, testDue: Boolean(varroaDue({ ...input, today: visitDay })?.testNow) };
}

/** Every living colony of a site, the next visit first. `null` lists colonies without a site. */
export function siteVisits(data: VisitData, site: Pick<SiteRow, "id"> | null, today: string, hour = 0): ColonyVisit[] {
  const visits = data.hive.colonies
    .filter((c) => !c.endedAt && c.siteId === (site?.id ?? null))
    .map((colony) => colonyVisit(data, colony, today, hour));
  const shared = combineVisits(
    visits.flatMap((v) => (v.due.date && v.recommendation ? [{ colonyId: v.colony.id, due: v.due.date, recommendation: v.recommendation }] : [])),
  );
  const day = (v: ColonyVisit) => (v.recommendation?.kind === "day" ? v.recommendation.date : (v.due.date ?? "9999"));
  return visits
    .map((v) => ({ ...v, shareDay: shared.get(v.colony.id) ?? null }))
    .sort((a, b) => day(a).localeCompare(day(b)) || a.colony.name.localeCompare(b.colony.name));
}
