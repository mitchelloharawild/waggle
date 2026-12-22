import { describe, expect, it } from "vitest";
import { foldAnswer, openIssues, type AnswerState } from "@/lib/hive/answers";
import { foldInspection } from "@/lib/hive/pending";
import { inspectionSchema } from "@/lib/hive/submission";
import { question, questions } from "@/test/questions";
import { setAnswer, shownInNew, toInspection, toPatchAnswers, type InspectionDraft } from "./form-model";

const EARLIER = "2026-12-01T00:00:00.000Z";
const VISIT = "2026-12-22T00:00:00.000Z";
const observe = (key: string, value: unknown): AnswerState => foldAnswer(undefined, question(key), { value, origin: "observed" }, EARLIER)!;
const draft = (over: Partial<InspectionDraft> = {}): InspectionDraft => ({
  colonyId: "banksia",
  inspectionId: "inspection-1",
  startedAt: VISIT,
  tagId: null,
  touched: {},
  marked: [],
  note: " ",
  events: [],
  ...over,
});
const answer = (saved: ReturnType<typeof toInspection>, key: string) => saved.answers.find((a) => a.questionId === key);

describe("saving a draft", () => {
  it("stores an untouched flagged pest as carried, which leaves its issue open", () => {
    const states = [observe("small_hive_beetle", "medium")];
    const saved = toInspection(draft(), questions, states, questions);
    expect(answer(saved, "small_hive_beetle")).toMatchObject({ value: "medium", origin: "carried", observedAt: EARLIER });
    const after = foldInspection(questions, states, { inspectedAt: VISIT, answers: saved.answers.map((a) => ({ ...a, label: "" })) });
    expect(openIssues(questions, after)).toMatchObject([{ question: { key: "small_hive_beetle" }, state: { observedAt: EARLIER } }]);
  });

  it("is accepted by the server's schema and dated at the visit", () => {
    const saved = toInspection(draft({ touched: { honey: "low", brood_frames: 0, varroa: { seen: "no" } } }), questions, [], questions);
    expect(inspectionSchema.safeParse(saved).success).toBe(true);
    expect(saved).toMatchObject({ inspectedAt: VISIT, nextNote: null });
    expect(answer(saved, "brood_frames")).toMatchObject({ value: 0, origin: "observed" });
  });

  it("keeps an answer already given to a question archived meanwhile", () => {
    const asked = questions.filter((q) => q.key !== "honey");
    const saved = toInspection(draft({ touched: { honey: "low", eggs: "yes" } }), asked, [], questions);
    expect(answer(saved, "honey")).toMatchObject({ value: "low", origin: "observed" });
    expect(answer(saved, "eggs")).toMatchObject({ value: "yes" });
  });

  it("saves a mite test only once its count is entered", () => {
    const save = (count: number | null) => answer(toInspection(draft({ touched: { varroa: { test: { method: "wash", count, sampled: 300 } } } }), questions, [], questions), "varroa");
    expect(save(null)).toMatchObject({ value: null, origin: "unchecked" });
    expect(save(6)).toMatchObject({ value: { test: { method: "wash", count: 6, sampled: 300, rate: 2 } }, origin: "observed" });
  });
});

describe("changing answers", () => {
  it("goes back to the pre-fill when an answer is taken back", () => {
    const states = [observe("honey", "medium")];
    const tapped = setAnswer({ touched: {}, marked: [] }, "honey", "medium");
    expect(shownInNew(question("honey"), states, tapped.touched)).toEqual({ value: "medium", checked: true });
    expect(shownInNew(question("honey"), states, setAnswer(tapped, "honey", null).touched)).toEqual({ value: "medium", checked: false });
  });

  it("sends only what a correction changed", () => {
    expect(toPatchAnswers(questions, { honey: "full", eggs: null, varroa: {} })).toEqual([
      { questionId: "eggs", value: null, origin: "unchecked" },
      { questionId: "honey", value: "full", origin: "observed" },
      { questionId: "varroa", value: null, origin: "unchecked" },
    ]);
  });
});
