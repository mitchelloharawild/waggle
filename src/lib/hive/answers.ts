/** Pre-filling, answer origins, issues and the pests list (SPEC: Pre-filling, Pests and diseases). */
import type { QuestionRow } from "./types";

export type Origin = "observed" | "carried" | "default" | "unchecked";

export const VARROA_KEY = "varroa";
/** Offered only after a mite test, or when found last time. */
export const TROPILAELAPS_KEY = "tropilaelaps";
export const PESTS_SECTION_KEY = "pests";

export type MiteMethod = "wash" | "sugar" | "drone";

export interface VarroaValue {
  seen?: "yes" | "no";
  /** `rate` is mites per 100 bees, or per 100 cells for drone brood. */
  test?: { method: MiteMethod; count: number; sampled: number; rate: number };
}

export const DEFAULT_SAMPLED: Record<MiteMethod, number> = { wash: 300, sugar: 300, drone: 100 };

/** Mites per 100 bees or cells, to one decimal. */
export function miteRate(count: number, sampled: number): number {
  return sampled > 0 ? Math.round((count / sampled) * 1000) / 10 : 0;
}

/** The latest observed answer to one question in one colony. */
export interface AnswerState {
  questionId: string;
  value: unknown;
  observedAt: string;
  /** What was known before, to go back to when this answer is corrected. */
  previous: Omit<AnswerState, "questionId" | "previous"> | null;
  /** Start of the current unbroken run of flagged answers. */
  flaggedSince: string | null;
  /** Start of the current unbroken run of answers above "none". */
  foundSince: string | null;
  lastTest: { at: string; method: MiteMethod; count: number; sampled: number; rate: number } | null;
}

export interface AnswerInput {
  questionId: string;
  value: unknown;
  origin: Origin;
  /** For a carried answer, when it was last observed. */
  observedAt: string | null;
}

/** Whether an answer counts as a problem. */
export function isFlagged(question: Pick<QuestionRow, "kind" | "flag">, value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (question.kind === "varroa") {
    const v = value as VarroaValue;
    return Boolean(question.flag) && (v.seen === "yes" || (v.test?.count ?? 0) > 0);
  }
  const flag = question.flag;
  if (!flag) return false;
  if ("in" in flag) return flag.in.includes(String(value));
  const n = Number(value);
  return (flag.min !== undefined && n >= flag.min) || (flag.max !== undefined && n <= flag.max);
}

/** Whether a pest entry was found: anything above its default ("none" or "no"). */
export function isFound(question: Pick<QuestionRow, "kind" | "flag" | "defaultValue">, value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (question.kind === "varroa") return isFlagged({ kind: "varroa", flag: { in: [] } }, value);
  return question.defaultValue !== null && value !== question.defaultValue;
}

/** Add an answer older than the latest one, as if both had arrived in order. */
function withOlder(latest: AnswerState, question: QuestionRow, value: unknown, inspectedAt: string, test: VarroaValue["test"]): AnswerState {
  const older = (time: string | null | undefined) => Boolean(time) && Date.parse(time!) < Date.parse(inspectedAt);
  const tested = test ? { at: inspectedAt, ...test } : null;
  const lastTest = tested && (!latest.lastTest || older(latest.lastTest.at)) ? tested : latest.lastTest;
  const before = latest.previous;
  if (before && !older(before.observedAt)) return { ...latest, lastTest };
  // It falls between the two latest answers, so it starts or extends their runs.
  const since = (key: "flaggedSince" | "foundSince", holds: boolean) => ({
    latest: !latest[key] || (holds && older(latest[key])) ? latest[key] : holds ? inspectedAt : latest.observedAt,
    previous: holds ? (before?.[key] ?? (older(latest[key]) ? latest[key] : inspectedAt)) : null,
  });
  const flagged = since("flaggedSince", isFlagged(question, value));
  const found = since("foundSince", isFound(question, value));
  return {
    ...latest,
    flaggedSince: flagged.latest,
    foundSince: found.latest,
    lastTest,
    previous: {
      value,
      observedAt: inspectedAt,
      flaggedSince: flagged.previous,
      foundSince: found.previous,
      lastTest: tested ?? before?.lastTest ?? (older(latest.lastTest?.at) ? latest.lastTest : null),
    },
  };
}

/** Fold one saved answer into what is known. Only observed answers change anything. */
export function foldAnswer(
  before: AnswerState | undefined,
  question: QuestionRow,
  answer: Pick<AnswerInput, "value" | "origin">,
  inspectedAt: string,
): AnswerState | undefined {
  if (answer.origin !== "observed" || answer.value === null || answer.value === undefined) return before;
  const test = question.kind === "varroa" ? (answer.value as VarroaValue).test : undefined;
  if (before && Date.parse(before.observedAt) > Date.parse(inspectedAt)) return withOlder(before, question, answer.value, inspectedAt, test);
  return {
    questionId: question.id,
    value: answer.value,
    observedAt: inspectedAt,
    previous: before
      ? { value: before.value, observedAt: before.observedAt, flaggedSince: before.flaggedSince, foundSince: before.foundSince, lastTest: before.lastTest }
      : null,
    flaggedSince: isFlagged(question, answer.value) ? (before?.flaggedSince ?? inspectedAt) : null,
    foundSince: isFound(question, answer.value) ? (before?.foundSince ?? inspectedAt) : null,
    lastTest: test ? { at: inspectedAt, ...test } : (before?.lastTest ?? null),
  };
}

/** How a question starts in a new inspection. */
export function prefill(question: QuestionRow, last: AnswerState | undefined): AnswerInput {
  const empty: AnswerInput = { questionId: question.id, value: null, origin: "unchecked", observedAt: null };
  const carried = last && {
    questionId: question.id,
    value: last.value,
    origin: "carried" as const,
    observedAt: last.observedAt,
  };
  switch (question.prefill) {
    case "ask":
      return empty;
    case "carry":
      return carried || empty;
    case "default":
      // A pest found last time carries even below its flag, as the form lists it under "Found last time".
      if (carried && (isFlagged(question, carried.value) || isFound(question, carried.value))) return carried;
      return question.defaultValue === null ? empty : { ...empty, value: question.defaultValue, origin: "default" };
  }
}

/** The answers to save: what was tapped is observed, the rest keeps its pre-fill. */
export function finishAnswers(
  questions: QuestionRow[],
  states: AnswerState[],
  touched: Record<string, unknown>,
): AnswerInput[] {
  const byQuestion = new Map(states.map((s) => [s.questionId, s]));
  return questions.map((q) =>
    touched[q.id] === undefined || touched[q.id] === null
      ? prefill(q, byQuestion.get(q.id))
      : { questionId: q.id, value: touched[q.id], origin: "observed", observedAt: null },
  );
}

/** "I looked, nothing else found": untouched entries become observed none. Varroa is left alone. */
export function markNothingElse(pests: QuestionRow[], touched: Record<string, unknown>): Record<string, unknown> {
  const next = { ...touched };
  for (const q of pests) {
    if (q.kind === "varroa" || q.key === TROPILAELAPS_KEY || q.defaultValue === null) continue;
    if (next[q.id] === undefined || next[q.id] === null) next[q.id] = q.defaultValue;
  }
  return next;
}

export interface Issue {
  question: QuestionRow;
  state: AnswerState;
}

/** Open issues: questions whose latest observed answer meets the flag. */
export function openIssues(questions: QuestionRow[], states: AnswerState[]): Issue[] {
  const byQuestion = new Map(states.map((s) => [s.questionId, s]));
  return questions.flatMap((question) => {
    const state = byQuestion.get(question.id);
    return state && !question.archivedAt && isFlagged(question, state.value) ? [{ question, state }] : [];
  });
}

/** The questions asked of a hive type, in order. */
export function questionsFor(questions: QuestionRow[], typeId: string): QuestionRow[] {
  return questions
    .filter((q) => !q.archivedAt && (q.typeIds.length === 0 || q.typeIds.includes(typeId)))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export interface PestsList {
  foundLastTime: QuestionRow[];
  /** Set when varroa has its own place above the button. */
  varroa: QuestionRow | null;
  others: QuestionRow[];
  /** Nothing to put above the button, so the others show straight away. */
  showAll: boolean;
}

/** Arrange the pests section. `testDue` is true when a varroa test is due or overdue. */
export function pestsList(pests: QuestionRow[], states: AnswerState[], testDue: boolean): PestsList {
  const byQuestion = new Map(states.map((s) => [s.questionId, s]));
  const found = (q: QuestionRow) => isFound(q, byQuestion.get(q.id)?.value);
  const varroaEntry = pests.find((q) => q.kind === "varroa") ?? null;
  const varroa = varroaEntry && (testDue || found(varroaEntry)) ? varroaEntry : null;
  const foundLastTime = pests.filter((q) => q.kind !== "varroa" && found(q));
  const others = pests.filter(
    (q) => q !== varroa && !foundLastTime.includes(q) && q.key !== TROPILAELAPS_KEY,
  );
  return { foundLastTime, varroa, others, showAll: foundLastTime.length === 0 && !varroa };
}
