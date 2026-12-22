import { describe, expect, it } from "vitest";
import type { QueueItem } from "@/lib/client/offline-db";
import type { Snapshot } from "@/lib/hive/types";
import { question, questions } from "@/test/questions";
import { mergeInspection, patched, questionsAsAsked, type InspectionView } from "./saved";

const inspection = (label: string, value: string, optionLabel: string): InspectionView => ({
  id: "i",
  colonyId: "c",
  memberId: null,
  inspectedAt: "2026-12-01T00:00:00.000Z",
  nextNote: null,
  events: [],
  answers: [{ questionId: "honey", value, origin: "observed", observedAt: null, label, options: [{ value: "low", label: optionLabel }] }],
});

describe("a saved inspection", () => {
  it("takes answers from the phone and the original wording from the server", () => {
    const merged = mergeInspection(inspection("Honey", "full", "New"), inspection("Honey", "low", "Hungry"))!;
    expect(merged.answers[0]).toMatchObject({ value: "full", options: [{ label: "Hungry" }] });
  });

  it("asks its questions with the wording of the time, also after a waiting correction", () => {
    const renamed = questions.map((q) => (q.key === "honey" ? { ...q, label: "Stores" } : q));
    const waiting = [
      {
        item: {
          kind: "inspection.update",
          groupId: "g",
          actor: {},
          input: { clientId: "patch-id-1", inspectionId: "i", nextNote: "Lid", answers: [{ questionId: "honey", value: "full", origin: "observed" }, { questionId: "room", value: "plenty", origin: "observed" }] },
        },
      },
    ] as QueueItem[];
    const after = patched({ data: { questions: renamed } as Snapshot, waiting }, inspection("Honey", "low", "Hungry"));
    expect(after).toMatchObject({ nextNote: "Lid", answers: [{ label: "Honey", value: "full" }, { label: "Room to grow", value: "plenty" }] });
    expect(questionsAsAsked(renamed, after).find((q) => q.id === "honey")).toMatchObject({ label: "Honey", options: [{ label: "Hungry" }] });
    expect(questionsAsAsked(renamed, after)).toContainEqual(question("eggs"));
  });
});
