/** Queens and their mothers (SPEC: Queens and lineage). */
import { DomainError } from "@/lib/errors";
import { isFound } from "./answers";
import type { HiveState, QueenOrigin, QueenRow, QuestionRow, ReignRow } from "./types";

/** Her workers are still her predecessor's for this long after she arrives. */
export const SETTLING_DAYS = 42;

/** Accepts ISO strings that may differ in precision. */
const time = (iso: string) => Date.parse(iso);

/** The colony's open reign, if it has a queen. */
export function openReign(state: Pick<HiveState, "reigns">, colonyId: string): ReignRow | undefined {
  return state.reigns.find((r) => r.colonyId === colonyId && !r.toAt);
}

/** The queen leading a colony now. */
export function currentQueen(state: Pick<HiveState, "reigns" | "queens">, colonyId: string): QueenRow | undefined {
  const reign = openReign(state, colonyId);
  return reign && state.queens.find((q) => q.id === reign.queenId);
}

/** The queen leading a colony at a time, or the last one before it. */
export function queenAt(state: Pick<HiveState, "reigns" | "queens">, colonyId: string, at: string): QueenRow | undefined {
  const reign = state.reigns
    .filter((r) => r.colonyId === colonyId && time(r.fromAt) <= time(at))
    .sort((a, b) => time(b.fromAt) - time(a.fromAt))[0];
  return reign && state.queens.find((q) => q.id === reign.queenId);
}

/** Suggest a new queen's mother and line from how she arrived. A suggestion until saved. */
export function suggestMother(
  state: Pick<HiveState, "reigns" | "queens" | "colonies">,
  input: { origin: QueenOrigin; colonyId: string | null; sourceColonyId?: string | null; at: string },
): { motherId: string | null; line: string | null } {
  let mother: QueenRow | undefined;
  if (input.origin === "reared") {
    const source = input.sourceColonyId ?? input.colonyId;
    if (source) {
      mother = queenAt(state, source, input.at);
      // A split without a queen raises a daughter of the colony it came from.
      const colony = state.colonies.find((c) => c.id === source);
      if (!mother && colony?.parentId) mother = queenAt(state, colony.parentId, colony.startedAt);
    }
  }
  return { motherId: mother?.id ?? null, line: mother?.line ?? null };
}

/** Throw unless `motherId` can be the mother of `queen`. */
export function assertMother(queens: QueenRow[], queen: Pick<QueenRow, "id" | "year">, motherId: string | null): void {
  if (!motherId) return;
  const byId = new Map(queens.map((q) => [q.id, q]));
  const mother = byId.get(motherId);
  if (!mother) throw new DomainError("NOT_FOUND", "MOTHER_NOT_FOUND");
  if (queen.year && mother.year && mother.year > queen.year) throw new DomainError("BAD_REQUEST", "MOTHER_YOUNGER");
  const seen = new Set<string>();
  for (let q: QueenRow | undefined = mother; q && !seen.has(q.id); q = q.motherId ? byId.get(q.motherId) : undefined) {
    if (q.id === queen.id) throw new DomainError("BAD_REQUEST", "LINEAGE_LOOP");
    seen.add(q.id);
  }
}

/** Her mothers, nearest first. */
export function mothersOf(queens: QueenRow[], queenId: string): QueenRow[] {
  const byId = new Map(queens.map((q) => [q.id, q]));
  const out: QueenRow[] = [];
  let next = byId.get(queenId)?.motherId;
  while (next && byId.has(next) && !out.some((q) => q.id === next)) {
    out.push(byId.get(next)!);
    next = byId.get(next)!.motherId;
  }
  return out;
}

export interface Descendant {
  queen: QueenRow;
  depth: number;
}

/** Her daughters and theirs, depth first, oldest first. */
export function daughtersOf(queens: QueenRow[], queenId: string, depth = 1, seen = new Set([queenId])): Descendant[] {
  return queens
    .filter((q) => q.motherId === queenId && !seen.has(q.id))
    .sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || time(a.createdAt) - time(b.createdAt))
    .flatMap((queen) => {
      seen.add(queen.id);
      return [{ queen, depth }, ...daughtersOf(queens, queen.id, depth + 1, seen)];
    });
}

export interface TraitInspection {
  colonyId: string;
  inspectedAt: string;
  answers: { questionId: string; value: unknown; origin: string }[];
}

export interface TraitSummary {
  question: QuestionRow;
  /** How often each answer was observed, most frequent first. */
  counts: { value: string; count: number }[];
  inspections: number;
}

/** Observed answers while she led a colony, leaving out her first weeks there. */
export function summariseTraits(reigns: ReignRow[], questions: QuestionRow[], inspections: TraitInspection[]): TraitSummary[] {
  const led = inspections.filter((i) =>
    reigns.some(
      (r) =>
        r.colonyId === i.colonyId &&
        time(i.inspectedAt) >= time(r.fromAt) + SETTLING_DAYS * 86_400_000 &&
        (!r.toAt || time(i.inspectedAt) <= time(r.toAt)),
    ),
  );
  return questions.flatMap((question) => {
    const values = led.flatMap((i) =>
      i.answers
        .filter((a) => a.questionId === question.id && a.origin === "observed" && a.value !== null)
        .filter((a) => question.key !== "chalkbrood" || isFound(question, a.value))
        .map((a) => String(a.value)),
    );
    if (values.length === 0) return [];
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [
      {
        question,
        counts: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count),
        inspections: values.length,
      },
    ];
  });
}
