/** Show queued changes on the phone's snapshot before the server has them. Pure. */
import { foldAnswer, type AnswerState } from "./answers";
import { applyEvent } from "./events";
import type { Submission } from "./submission";
import type { InspectionSummary, Snapshot } from "./types";

/** Fold one inspection's answers into a colony's latest observed answers. */
export function foldInspection(
  questions: Snapshot["questions"],
  states: AnswerState[],
  inspection: Pick<InspectionSummary, "inspectedAt" | "answers">,
): AnswerState[] {
  const byQuestion = new Map(states.map((s) => [s.questionId, s]));
  for (const a of inspection.answers) {
    const question = questions.find((q) => q.id === a.questionId);
    if (!question) continue;
    const next = foldAnswer(byQuestion.get(a.questionId), question, { value: a.value, origin: a.origin as never }, inspection.inspectedAt);
    if (next) byQuestion.set(a.questionId, next);
  }
  return [...byQuestion.values()];
}

/** Apply one queued item. An item that no longer applies changes nothing. */
export function applySubmission(snapshot: Snapshot, item: Submission): Snapshot {
  if (item.kind === "event") {
    try {
      const { state, ops } = applyEvent(snapshot.hive, item.input, {
        siteIds: new Set(snapshot.sites.map((s) => s.id)),
        typeIds: new Set(snapshot.types.map((t) => t.id)),
      });
      // Already in the snapshot: sent, but this phone never got the answer.
      const known = ops.some((op) => op.op === "create" && snapshot.hive[op.table].some((row) => row.id === op.row.id));
      return known ? snapshot : { ...snapshot, hive: state };
    } catch {
      return snapshot;
    }
  }

  const label = (questionId: string) => snapshot.questions.find((q) => q.id === questionId)?.label ?? "";
  if (item.kind === "inspection") {
    const { input } = item;
    const summary: InspectionSummary = {
      id: input.clientId,
      clientId: input.clientId,
      inspectedAt: input.inspectedAt,
      memberId: item.actor.memberId ?? null,
      nextNote: input.nextNote || null,
      answers: input.answers.map((a) => ({ questionId: a.questionId, value: a.value, origin: a.origin, label: label(a.questionId) })),
    };
    const latest = snapshot.inspections[input.colonyId];
    if (latest?.id === summary.id) return snapshot;
    const isLatest = !latest || Date.parse(latest.inspectedAt) <= Date.parse(summary.inspectedAt);
    return {
      ...snapshot,
      inspections: isLatest ? { ...snapshot.inspections, [input.colonyId]: summary } : snapshot.inspections,
      answers: {
        ...snapshot.answers,
        [input.colonyId]: foldInspection(snapshot.questions, snapshot.answers[input.colonyId] ?? [], summary),
      },
    };
  }

  const { input } = item;
  const entry = Object.entries(snapshot.inspections).find(([, i]) => i.id === input.inspectionId);
  if (!entry) return snapshot;
  const [colonyId, before] = entry;
  const changed = new Map(input.answers.map((a) => [a.questionId, a]));
  // A new time moves every answer of the inspection.
  const refolded = new Set(input.inspectedAt ? [...before.answers.map((a) => a.questionId), ...changed.keys()] : changed.keys());
  const answers = before.answers.map((a) => ({ ...a, ...changed.get(a.questionId), label: a.label }));
  for (const a of input.answers) {
    if (!before.answers.some((b) => b.questionId === a.questionId)) answers.push({ ...a, label: label(a.questionId) });
  }
  const after: InspectionSummary = {
    ...before,
    answers,
    inspectedAt: input.inspectedAt ?? before.inspectedAt,
    nextNote: input.nextNote === undefined ? before.nextNote : input.nextNote || null,
  };
  // Wind each of these answers back to what was known before this inspection, then fold it again.
  const states = (snapshot.answers[colonyId] ?? []).flatMap((s) => {
    if (!refolded.has(s.questionId) || Date.parse(s.observedAt) !== Date.parse(before.inspectedAt)) return [s];
    if (!s.previous) return [];
    return [{ ...s, ...s.previous, previous: null }];
  });
  const edited = { ...after, answers: answers.filter((a) => refolded.has(a.questionId)) };
  return {
    ...snapshot,
    inspections: { ...snapshot.inspections, [colonyId]: after },
    answers: { ...snapshot.answers, [colonyId]: foldInspection(snapshot.questions, states, edited) },
  };
}

/** Apply every queued item, oldest first. */
export function applyPending(snapshot: Snapshot, items: Submission[]): Snapshot {
  return items.filter((i) => i.groupId === snapshot.group.id).reduce(applySubmission, snapshot);
}
