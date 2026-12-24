/** What the inspection form holds and what it saves. Pure; the rules are in src/lib/hive. */
import { finishAnswers, miteRate, prefill, type AnswerState, type MiteMethod, type VarroaValue } from "@/lib/hive/answers";
import type { HiveEventInput } from "@/lib/hive/events";
import type { InspectionInput, InspectionPatch } from "@/lib/hive/submission";
import type { QuestionRow } from "@/lib/hive/types";

/** Answers tapped or changed, by question id. */
export interface Answers {
  touched: Record<string, unknown>;
  /** Entries filled in by "I looked, nothing else found". */
  marked: string[];
}

/** An unsaved inspection, as kept on the phone. */
export interface InspectionDraft extends Answers {
  colonyId: string;
  /** The clientId of the inspection, which becomes its id. */
  inspectionId: string;
  /** Time of the visit. */
  startedAt: string;
  tagId: string | null;
  note: string;
  /** Inspections whose note was ticked off. Missing from a draft of an older version. */
  doneNotes?: string[];
  events: HiveEventInput[];
}

/** A varroa entry being filled in: the count is null until it is entered. */
export interface VarroaEntry {
  seen?: "yes" | "no";
  test?: { method: MiteMethod; count: number | null; sampled: number };
}

/** What a row shows: the answer selected now and whether it was observed. */
export interface Shown {
  value: unknown;
  checked: boolean;
}

/** An entered answer ready to store, or null when nothing was entered. */
export function entered(question: Pick<QuestionRow, "kind">, value: unknown): InspectionInput["answers"][number]["value"] {
  if (value === null || value === undefined) return null;
  if (question.kind !== "varroa") return value as string | number;
  const { seen, test } = value as VarroaEntry;
  const done: VarroaValue = {
    ...(seen ? { seen } : {}),
    ...(test && test.count !== null
      ? { test: { method: test.method, count: test.count, sampled: test.sampled, rate: miteRate(test.count, test.sampled) } }
      : {}),
  };
  return done.seen || done.test ? done : null;
}

/** How a question shows in a new inspection. */
export function shownInNew(question: QuestionRow, states: AnswerState[], touched: Answers["touched"]): Shown {
  if (touched[question.id] !== undefined) return { value: touched[question.id], checked: entered(question, touched[question.id]) !== null };
  return { value: prefill(question, states.find((s) => s.questionId === question.id)).value, checked: false };
}

/** Change one answer. Null takes it back. */
export function setAnswer(answers: Answers, questionId: string, value: unknown): Answers {
  const touched = { ...answers.touched };
  if (value === null) delete touched[questionId];
  else touched[questionId] = value;
  return { touched, marked: answers.marked.filter((id) => id !== questionId) };
}

/** The inspection a draft saves. `all` also holds questions no longer asked, whose answers are kept when already given. */
export function toInspection(draft: InspectionDraft, questions: QuestionRow[], states: AnswerState[], all: QuestionRow[]): InspectionInput {
  const removed = all.filter((q) => !questions.some((asked) => asked.id === q.id));
  const touched = Object.fromEntries(questions.map((q) => [q.id, entered(q, draft.touched[q.id])]));
  return {
    clientId: draft.inspectionId,
    colonyId: draft.colonyId,
    tagId: draft.tagId,
    startedAt: draft.startedAt,
    inspectedAt: draft.startedAt,
    nextNote: draft.note.trim() || null,
    ...(draft.doneNotes?.length ? { doneNotes: draft.doneNotes } : {}),
    answers: [
      ...finishAnswers(questions, states, touched).map((a) => ({ ...a, value: a.value as InspectionPatch["answers"][number]["value"] })),
      ...toPatchAnswers(removed, draft.touched).filter((a) => a.value !== null),
    ],
  };
}

/** The answers a correction sends: only what was changed. A null in `touched` means not checked. */
export function toPatchAnswers(questions: QuestionRow[], touched: Answers["touched"]): InspectionPatch["answers"] {
  return questions
    .filter((q) => touched[q.id] !== undefined)
    .map((q) => {
      const value = entered(q, touched[q.id]);
      return { questionId: q.id, value, origin: value === null ? ("unchecked" as const) : ("observed" as const) };
    });
}
