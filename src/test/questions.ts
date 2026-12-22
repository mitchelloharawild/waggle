/** The default questions as snapshot rows, for tests without a database. */
import { DEFAULT_HIVE_TYPES, DEFAULT_QUESTIONS } from "@/lib/hive/defaults";
import type { QuestionRow } from "@/lib/hive/types";

export const questions: QuestionRow[] = DEFAULT_QUESTIONS.map((q, sortOrder) => ({
  id: q.key,
  sectionId: q.section,
  key: q.key,
  label: q.label,
  kind: q.kind,
  options: q.options ?? null,
  prefill: q.prefill,
  defaultValue: q.defaultValue ?? null,
  flag: q.flag ?? null,
  sortOrder,
  archivedAt: null,
  typeIds: q.appliesTo === "all" ? [] : DEFAULT_HIVE_TYPES.filter((t) => Boolean(t.stingless) === (q.appliesTo === "stingless")).map((t) => t.key),
}));

export const question = (key: string) => questions.find((q) => q.key === key)!;
