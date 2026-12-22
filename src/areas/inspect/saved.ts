/** One saved inspection, from this phone, the server or both. */
import type { HiveView } from "@/lib/client/hive-store";
import type { InspectionPatch } from "@/lib/hive/submission";
import type { InspectionSummary, QuestionRow, Snapshot } from "@/lib/hive/types";
import type { SavedEvent, SavedInspection } from "@/lib/services/inspection-history";

export interface InspectionView extends SavedInspection {
  events: SavedEvent[];
}

/** Add waiting corrections to an inspection. */
export function withPatch(view: InspectionView, patch: InspectionPatch, questions: QuestionRow[]): InspectionView {
  const answers = [...view.answers];
  for (const a of patch.answers) {
    const index = answers.findIndex((b) => b.questionId === a.questionId);
    const question = questions.find((q) => q.id === a.questionId);
    const wording = index >= 0 ? answers[index] : { label: question?.label ?? "", options: question?.options ?? null };
    const next = { questionId: a.questionId, value: a.value, origin: a.origin, observedAt: null, label: wording.label, options: wording.options };
    if (index >= 0) answers[index] = next;
    else answers.push(next);
  }
  return {
    ...view,
    answers,
    inspectedAt: patch.inspectedAt ?? view.inspectedAt,
    nextNote: patch.nextNote === undefined ? view.nextNote : patch.nextNote || null,
  };
}

/** A phone's summary with the wording this phone knows. */
function fromSummary(data: Snapshot, colonyId: string, summary: InspectionSummary): InspectionView {
  const { id, memberId, inspectedAt, nextNote } = summary;
  return {
    id,
    colonyId,
    memberId,
    inspectedAt,
    nextNote,
    events: [],
    answers: summary.answers.map((a) => ({
      ...a,
      observedAt: a.origin === "carried" ? (data.answers[colonyId]?.find((s) => s.questionId === a.questionId)?.observedAt ?? null) : null,
      options: data.questions.find((q) => q.id === a.questionId)?.options ?? null,
    })),
  };
}

/** Find an inspection on this phone: the latest of a colony, or one still waiting to be sent. */
export function localInspection(view: Pick<HiveView, "waiting" | "refused"> & { data: Snapshot }, id: string): InspectionView | null {
  const { data } = view;
  const latest = Object.entries(data.inspections).find(([, i]) => i.id === id);
  if (latest) return fromSummary(data, ...latest);
  for (const { item } of [...view.waiting, ...view.refused]) {
    if (item.kind !== "inspection" || item.input.clientId !== id) continue;
    const { input } = item;
    const summary = {
      id,
      clientId: id,
      inspectedAt: input.inspectedAt,
      memberId: item.actor.memberId ?? null,
      nextNote: input.nextNote ?? null,
      answers: input.answers.map((a) => ({ ...a, label: data.questions.find((q) => q.id === a.questionId)?.label ?? "" })),
    };
    return patched(view, fromSummary(data, input.colonyId, summary));
  }
  return null;
}

/** Apply the corrections waiting on this phone. */
export function patched(view: Pick<HiveView, "waiting"> & { data: Snapshot }, inspection: InspectionView): InspectionView {
  return view.waiting.reduce(
    (now, { item }) => (item.kind === "inspection.update" && item.input.inspectionId === now.id ? withPatch(now, item.input, view.data.questions) : now),
    inspection,
  );
}

/** Take the answers from this phone and the wording of the time from the server. */
export function mergeInspection(local: InspectionView | null, remote: InspectionView | null): InspectionView | null {
  if (!local || !remote) return local ?? remote;
  return {
    ...local,
    events: remote.events,
    answers: local.answers.map((a) => {
      const saved = remote.answers.find((r) => r.questionId === a.questionId);
      return saved ? { ...a, label: saved.label, options: saved.options, observedAt: a.origin === "carried" ? saved.observedAt : null } : a;
    }),
  };
}

/** Questions as an inspection asked them, with its own wording. */
export function questionsAsAsked(questions: QuestionRow[], inspection: InspectionView): QuestionRow[] {
  const byId = new Map(inspection.answers.map((a) => [a.questionId, a]));
  return questions.map((q) => {
    const saved = byId.get(q.id);
    return saved ? { ...q, label: saved.label, options: saved.options ?? q.options } : q;
  });
}

export interface AnswerChange {
  questionId: string;
  from: unknown;
  to: unknown;
}

/** What one inspection observed, beside what was known before it. */
export function changesIn(data: Snapshot, inspection: InspectionView): { since: string | null; answers: AnswerChange[] } {
  const states = (data.answers[inspection.colonyId] ?? []).filter(
    (s) => s.previous && Date.parse(s.observedAt) === Date.parse(inspection.inspectedAt),
  );
  return {
    since: states.map((s) => s.previous!.observedAt).sort().at(-1) ?? null,
    answers: states.map((s) => ({ questionId: s.questionId, from: s.previous!.value, to: s.value })),
  };
}
