/** What the phone's copy leaves out: a part's cleaning and disease history, and a queen's traits. */
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { isFound, PESTS_SECTION_KEY, type VarroaValue } from "@/lib/hive/answers";
import { summariseTraits, type TraitInspection, type TraitSummary } from "@/lib/hive/lineage";
import type { QuestionOption, QuestionRow, ReignRow } from "@/lib/hive/types";
import { toWire } from "@/lib/services/hive";

export interface AssetHistory {
  /** Cleaning and changes of status, newest first. */
  records: { id: string; at: string; type: "asset.cleaned" | "asset.status"; method: string | null; status: string | null; note: string | null }[];
  /** Pests and diseases seen in a colony while the part was in its hive: the latest answer of each. */
  found: { placementId: string; questionId: string; label: string; answer: string | null; at: string }[];
}

/** A part's cleaning, and what was found in the hives it was in. */
export async function assetHistory(groupId: string, assetId: string): Promise<AssetHistory> {
  const asset = await prisma.asset.findFirst({ where: { id: assetId, groupId }, include: { placements: true } });
  if (!asset) throw notFound("ASSET_NOT_FOUND");
  const [events, answers] = await Promise.all([
    prisma.hiveEvent.findMany({ where: { groupId, assetId, undoneAt: null, type: { in: ["asset.cleaned", "asset.status"] } }, orderBy: { at: "desc" } }),
    prisma.answer.findMany({
      where: {
        origin: "observed",
        question: { section: { key: PESTS_SECTION_KEY } },
        inspection: { deletedAt: null, colonyId: { in: asset.placements.map((p) => p.colonyId) } },
      },
      include: { question: true, inspection: { select: { colonyId: true, inspectedAt: true } } },
      orderBy: { inspection: { inspectedAt: "desc" } },
    }),
  ]);
  const found = asset.placements.flatMap((p) => {
    const seen = new Set<string>();
    return answers.flatMap(({ question, inspection, value, options, questionId, label }) => {
      const during = inspection.colonyId === p.colonyId && inspection.inspectedAt >= p.fromAt && (!p.toAt || inspection.inspectedAt <= p.toAt);
      if (!during || seen.has(questionId) || !isFound(question as unknown as QuestionRow, value)) return [];
      seen.add(questionId);
      const rate = question.kind === "varroa" ? (value as unknown as VarroaValue).test?.rate : undefined;
      const answer = question.kind === "varroa" ? (rate === undefined ? null : String(rate)) : ((options as QuestionOption[] | null)?.find((o) => o.value === value)?.label ?? String(value));
      return [{ placementId: p.id, questionId, label, answer, at: inspection.inspectedAt.toISOString() }];
    });
  });
  return {
    records: events.map((e) => {
      const data = e.data as { method?: string | null; status?: string; note?: string | null };
      return { id: e.id, at: e.at.toISOString(), type: e.type as "asset.cleaned" | "asset.status", method: data.method ?? null, status: data.status ?? null, note: data.note ?? null };
    }),
    found,
  };
}

/** What was observed of a queen's colony while she led it. */
export async function queenTraits(groupId: string, queenId: string): Promise<TraitSummary[]> {
  const queen = await prisma.queen.findFirst({ where: { id: queenId, groupId }, include: { reigns: true } });
  if (!queen) throw notFound("QUEEN_NOT_FOUND");
  const questions = await prisma.question.findMany({
    where: { groupId, OR: [{ section: { key: "queen" } }, { key: "chalkbrood" }] },
    orderBy: [{ section: { sortOrder: "desc" } }, { sortOrder: "asc" }],
  });
  const inspections = await prisma.inspection.findMany({
    where: { deletedAt: null, colonyId: { in: queen.reigns.map((r) => r.colonyId) } },
    select: { colonyId: true, inspectedAt: true, answers: { where: { questionId: { in: questions.map((q) => q.id) } }, select: { questionId: true, value: true, origin: true } } },
  });
  return summariseTraits(
    toWire(queen.reigns) as ReignRow[],
    toWire(questions) as unknown as QuestionRow[],
    toWire(inspections) as unknown as TraitInspection[],
  );
}
