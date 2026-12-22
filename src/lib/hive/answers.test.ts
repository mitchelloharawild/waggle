import { describe, expect, it } from "vitest";
import { question, questions } from "@/test/questions";
import { finishAnswers, foldAnswer, markNothingElse, miteRate, openIssues, pestsList, prefill, questionsFor, type AnswerState } from "./answers";

const T1 = "2026-11-10T00:00:00.000Z";
const T2 = "2026-12-01T00:00:00.000Z";
const T3 = "2026-12-22T00:00:00.000Z";

const observe = (key: string, value: unknown, at = T1, before?: AnswerState) =>
  foldAnswer(before, question(key), { value, origin: "observed" }, at)!;
const pests = questions.filter((q) => q.sectionId === "pests");

describe("pre-filling", () => {
  it("carry starts at the last observed answer", () => {
    expect(prefill(question("honey"), observe("honey", "medium"))).toEqual({
      questionId: "honey",
      value: "medium",
      origin: "carried",
      observedAt: T1,
    });
  });

  it("ask always starts empty", () => {
    expect(prefill(question("eggs"), observe("eggs", "yes"))).toMatchObject({ value: null, origin: "unchecked" });
    expect(prefill(question("varroa"), observe("varroa", { seen: "yes" }))).toMatchObject({ value: null, origin: "unchecked" });
  });

  it("default starts at the fixed answer, unless a problem was found last time", () => {
    const shb = question("small_hive_beetle");
    expect(prefill(shb, undefined)).toMatchObject({ value: "none", origin: "default" });
    expect(prefill(shb, observe("small_hive_beetle", "none"))).toMatchObject({ value: "none", origin: "default" });
    expect(prefill(shb, observe("small_hive_beetle", "medium"))).toMatchObject({ value: "medium", origin: "carried", observedAt: T1 });
    expect(prefill(question("ants"), observe("ants", "low"))).toMatchObject({ value: "low", origin: "carried" });
  });

  it("starts a first inspection with carry questions empty and pests at none", () => {
    const answers = finishAnswers(questions, [], {});
    for (const a of answers) {
      const q = question(a.questionId);
      if (q.prefill === "default") expect(a).toMatchObject({ value: q.defaultValue, origin: "default" });
      else expect(a).toMatchObject({ value: null, origin: "unchecked" });
    }
  });

  it("saves a tapped answer as observed, even when it equals the pre-fill", () => {
    const [a] = finishAnswers([question("honey")], [observe("honey", "medium")], { honey: "medium" });
    expect(a).toEqual({ questionId: "honey", value: "medium", origin: "observed", observedAt: null });
  });

  it("marks untouched pests as looked for, but not varroa or tropilaelaps", () => {
    const touched = markNothingElse(pests, { ants: "low" });
    expect(touched).toMatchObject({ ants: "low", wax_moth: "none", american_foulbrood: "no" });
    expect(touched).not.toHaveProperty("varroa");
    expect(touched).not.toHaveProperty("tropilaelaps");
  });
});

describe("issues", () => {
  it("a carried or default answer neither opens nor clears an issue", () => {
    const flagged = observe("small_hive_beetle", "medium");
    const shb = question("small_hive_beetle");
    expect(foldAnswer(flagged, shb, { value: "medium", origin: "carried" }, T2)).toBe(flagged);
    expect(foldAnswer(flagged, shb, { value: "none", origin: "default" }, T2)).toBe(flagged);
    expect(foldAnswer(undefined, shb, { value: "high", origin: "carried" }, T2)).toBeUndefined();
    expect(openIssues(questions, [flagged])).toHaveLength(1);
  });

  it("clears when a lower answer is observed, and remembers when it was first seen", () => {
    const low = observe("small_hive_beetle", "low", T1);
    const medium = observe("small_hive_beetle", "medium", T2, low);
    expect(medium).toMatchObject({ foundSince: T1, flaggedSince: T2, previous: { value: "low" } });
    const none = observe("small_hive_beetle", "none", T3, medium);
    expect(none).toMatchObject({ foundSince: null, flaggedSince: null });
    expect(openIssues(questions, [none])).toEqual([]);
  });

  it("keeps the latest answer when an older inspection arrives late, as if both came in order", () => {
    const late = observe("honey", "low", T1, observe("honey", "full", T3));
    expect(late).toMatchObject({ value: "full", observedAt: T3, flaggedSince: null });
    expect(late).toEqual(observe("honey", "full", T3, observe("honey", "low", T1)));
  });

  it("flags any mites and any suspicion of foulbrood", () => {
    expect(openIssues(questions, [observe("varroa", { test: { method: "wash", count: 1, sampled: 300, rate: 0.3 } })])).toHaveLength(1);
    expect(openIssues(questions, [observe("varroa", { seen: "no", test: { method: "wash", count: 0, sampled: 300, rate: 0 } })])).toEqual([]);
    expect(openIssues(questions, [observe("american_foulbrood", "suspect")])).toHaveLength(1);
  });

  it("keeps the last test when a later visit only looks for mites", () => {
    const tested = observe("varroa", { test: { method: "wash", count: 0, sampled: 300, rate: 0 } }, T1);
    expect(observe("varroa", { seen: "no" }, T2, tested).lastTest?.at).toBe(T1);
  });

  it("works out mites per 100", () => {
    expect(miteRate(6, 300)).toBe(2);
    expect(miteRate(1, 300)).toBe(0.3);
  });
});

describe("the pests list", () => {
  it("lists what was found last time, then varroa when due, then the rest behind the button", () => {
    const list = pestsList(pests, [observe("small_hive_beetle", "medium"), observe("ants", "low")], true);
    expect(list.foundLastTime.map((q) => q.key)).toEqual(["small_hive_beetle", "ants"]);
    expect(list.varroa?.key).toBe("varroa");
    expect(list.others).toHaveLength(10);
    expect(list.showAll).toBe(false);
  });

  it("shows everything straight away when nothing was found and no test is due", () => {
    const list = pestsList(pests, [observe("ants", "none")], false);
    expect(list).toMatchObject({ foundLastTime: [], varroa: null, showAll: true });
    expect(list.others).toHaveLength(13);
  });

  it("asks a stingless colony only what applies", () => {
    const keys = questionsFor(questions, "sugarbag").map((q) => q.key);
    expect(keys).toContain("entrance");
    expect(keys).not.toContain("varroa");
    expect(keys).not.toContain("eggs");
    expect(questionsFor(questions, "topbar").map((q) => q.key)).toContain("eggs");
  });
});
