import { describe, expect, it } from "vitest";
import { question, questions } from "@/test/questions";
import { foldInspection, applySubmission } from "./pending";
import type { Submission } from "./submission";
import type { InspectionSummary, Snapshot } from "./types";

const time = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString();
const wash = (count: number) => ({ test: { method: "wash", count, sampled: 300, rate: count / 3 } });
const inspection = (day: number, answers: Record<string, unknown>): InspectionSummary => ({
  id: `inspection-${day}`,
  clientId: `inspection-${day}`,
  inspectedAt: time(day),
  memberId: null,
  nextNote: null,
  answers: Object.entries(answers).map(([questionId, value]) => ({ questionId, value, origin: "observed", label: "" })),
});
const fold = (list: InspectionSummary[]) => list.reduce((states, i) => foldInspection(questions, states, i), [] as ReturnType<typeof foldInspection>);

const PESTS = ["none", "low", "medium"];
const VARROA = [{ seen: "yes" }, { seen: "no" }, wash(0), wash(6)];

describe("the phone's answers while changes wait", () => {
  it("match the server's when an older inspection is sent after a newer one", () => {
    for (const first of PESTS) for (const middle of PESTS) for (const last of PESTS) for (const test of VARROA) for (const other of VARROA) {
      const [a, b, c] = [
        inspection(1, { small_hive_beetle: first, varroa: other }),
        inspection(5, { small_hive_beetle: middle, varroa: test }),
        inspection(9, { small_hive_beetle: last, varroa: { seen: "no" } }),
      ];
      expect(foldInspection(questions, fold([a, c]), b)).toEqual(fold([a, b, c]));
    }
  });

  it("keep a note until a later visit ticks it off", () => {
    const first = { ...inspection(1, {}), nextNote: "Bring a trap" };
    const start = { group: { id: "g" }, questions, inspections: { a: first }, answers: {}, notes: { a: [{ inspectionId: first.id, at: time(1), note: "Bring a trap" }] } } as unknown as Snapshot;
    const visit = (day: number, more: object): Submission => ({ kind: "inspection", groupId: "g", actor: {}, input: { clientId: `inspection-${day}`, colonyId: "a", startedAt: time(day), inspectedAt: time(day), answers: [], ...more } });
    const correct = (inspectionId: string, nextNote: string | null): Submission => ({ kind: "inspection.update", groupId: "g", actor: {}, input: { clientId: `correct-${inspectionId}`, inspectionId, nextNote, answers: [] } });
    const open = (s: Snapshot) => s.notes!.a.map((n) => n.note);

    const second = applySubmission(start, visit(5, { nextNote: "Check the lid" }));
    expect(open(second)).toEqual(["Bring a trap", "Check the lid"]);
    // An older inspection's note can still be corrected.
    expect(open(applySubmission(second, correct(first.id, "Bring two traps")))).toEqual(["Bring two traps", "Check the lid"]);
    expect(open(applySubmission(second, correct("inspection-5", null)))).toEqual(["Bring a trap"]);
    const third = applySubmission(second, visit(9, { doneNotes: [first.id, "inspection-5"] }));
    expect(open(third)).toEqual([]);
    expect(open(applySubmission(third, correct("inspection-9", "Feed")))).toEqual(["Feed"]);
  });

  it("forget a mite test that a correction removed", () => {
    const [before, latest] = [inspection(1, { varroa: wash(3) }), inspection(9, { varroa: wash(6) })];
    const snapshot = { group: { id: "g" }, questions, inspections: { a: latest }, answers: { a: fold([before, latest]) } } as unknown as Snapshot;
    const input = { clientId: "correction-1", inspectionId: latest.id, answers: [{ questionId: question("varroa").id, value: { seen: "no" as const }, origin: "observed" as const }] };
    const after = applySubmission(snapshot, { kind: "inspection.update", groupId: "g", actor: {}, input });
    expect(after.answers.a.find((s) => s.questionId === "varroa")).toMatchObject({ value: { seen: "no" }, lastTest: { at: time(1), count: 3 } });
  });
});
