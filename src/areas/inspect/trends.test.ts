import { describe, expect, it } from "vitest";
import { questions } from "@/test/questions";
import { trendsOf } from "./trends";

const day = (n: number) => `2026-12-0${n}T00:00:00.000Z`;
const wash = (n: number, method: string, rate: number) => ({ questionId: "varroa", at: day(n), value: { test: { method, count: 1, sampled: 100, rate } } });

describe("trends", () => {
  it("never puts drone brood on the line of bee samples", () => {
    const trends = trendsOf(questions, [wash(1, "wash", 1), wash(2, "drone", 9), wash(3, "sugar", 2), wash(4, "drone", 12)]);
    expect(trends.map((t) => [t.test, t.points.map((p) => p.y)])).toEqual([
      ["bees", [1, 2]],
      ["drone", [9, 12]],
    ]);
  });

  it("draws graded answers, but not yes and no, single points or pests never found", () => {
    const points = [1, 2].flatMap((n) => [
      { questionId: "eggs", at: day(n), value: "yes" },
      { questionId: "honey", at: day(n), value: n === 1 ? "low" : "full" },
      { questionId: "ants", at: day(n), value: "none" },
      { questionId: "wax_moth", at: day(n), value: n === 1 ? "none" : "low" },
    ]);
    const trends = trendsOf(questions, [...points, { questionId: "pollen", at: day(1), value: "low" }]);
    expect(trends.map((t) => [t.question.key, t.points.map((p) => p.y), t.max])).toEqual([
      ["honey", [0, 2], 2],
      ["wax_moth", [0, 1], 3],
    ]);
  });
});
