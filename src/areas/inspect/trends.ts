/** Observed answers over time, one series for each numeric or graded question. */
import { isFound, type AnswerState, type VarroaValue } from "@/lib/hive/answers";
import type { QuestionRow } from "@/lib/hive/types";

export interface TrendPoint {
  questionId: string;
  at: string;
  value: unknown;
}

export interface Trend {
  key: string;
  question: QuestionRow;
  /** Mite tests of bees and of drone brood are never on one line. */
  test: "bees" | "drone" | null;
  points: { at: string; y: number }[];
  /** Top of the scale. */
  max: number;
}

/** An answer needs this many steps to be graded; yes and no is not. */
const MIN_STEPS = 3;

/** What this phone knows without asking: the last two observed answers. */
export function recentPoints(states: AnswerState[]): TrendPoint[] {
  return states
    .flatMap((s) => [
      ...(s.previous ? [{ questionId: s.questionId, at: s.previous.observedAt, value: s.previous.value }] : []),
      { questionId: s.questionId, at: s.observedAt, value: s.value },
    ])
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** The lines to draw: at least two points, and for pests something found. */
export function trendsOf(questions: QuestionRow[], points: TrendPoint[]): Trend[] {
  return questions.flatMap((question): Trend[] => {
    const own = points.filter((p) => p.questionId === question.id);
    const series = (key: string, test: Trend["test"], line: Trend["points"], max: number): Trend[] =>
      line.length > 1 ? [{ key, question, test, points: line, max }] : [];

    if (question.kind === "varroa") {
      const tests = own.flatMap((p) => {
        const test = (p.value as VarroaValue).test;
        return test ? [{ at: p.at, y: test.rate, drone: test.method === "drone" }] : [];
      });
      return (["bees", "drone"] as const).flatMap((kind) => {
        const line = tests.filter((x) => x.drone === (kind === "drone")).map(({ at, y }) => ({ at, y }));
        return series(`${question.id}-${kind}`, kind, line, Math.max(1, ...line.map((p) => p.y)));
      });
    }
    if (question.kind === "number") {
      const line = own.map((p) => ({ at: p.at, y: Number(p.value) }));
      return series(question.id, null, line, Math.max(1, ...line.map((p) => p.y)));
    }
    const steps = question.options ?? [];
    if (steps.length < MIN_STEPS) return [];
    if (question.defaultValue !== null && !own.some((p) => isFound(question, p.value))) return [];
    const line = own.map((p) => ({ at: p.at, y: steps.findIndex((o) => o.value === p.value) })).filter((p) => p.y >= 0);
    return series(question.id, null, line, steps.length - 1);
  });
}
