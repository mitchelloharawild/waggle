/** Reading saved inspections and hive changes, older than a phone holds. */
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import type { QuestionOption } from "@/lib/hive/types";
import { toWire } from "@/lib/services/hive";

/** Observed answers read for the trends of one colony. */
const MAX_TREND_ANSWERS = 3000;

const answerSelect = { questionId: true, value: true, origin: true, observedAt: true, label: true, options: true } as const;

export interface SavedAnswer {
  questionId: string;
  value: unknown;
  origin: string;
  observedAt: string | null;
  /** The wording it was asked with. */
  label: string;
  options: QuestionOption[] | null;
}

export interface SavedEvent {
  id: string;
  type: string;
  at: string;
  data: unknown;
}

export interface SavedInspection {
  id: string;
  colonyId: string;
  memberId: string | null;
  inspectedAt: string;
  nextNote: string | null;
  answers: SavedAnswer[];
}

/** One inspection with the wording of its time, and what was changed during it. */
export async function getInspection(groupId: string, inspectionId: string): Promise<SavedInspection & { events: SavedEvent[] }> {
  const found = await prisma.inspection.findFirst({
    where: { id: inspectionId, deletedAt: null, colony: { groupId } },
    select: {
      id: true,
      colonyId: true,
      memberId: true,
      inspectedAt: true,
      nextNote: true,
      answers: { select: answerSelect, orderBy: { question: { sortOrder: "asc" } } },
      events: { where: { undoneAt: null }, select: { id: true, type: true, at: true, data: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!found) throw notFound("INSPECTION_NOT_FOUND");
  return toWire(found) as unknown as SavedInspection & { events: SavedEvent[] };
}

export type HistoryEntry = ({ kind: "inspection" } & SavedInspection) | ({ kind: "event"; inspectionId: string | null; memberId: string | null } & SavedEvent);

export interface HistoryCursor {
  at: string;
  /** Entries at exactly that time already returned. */
  seen: string[];
}

const timeOf = (e: HistoryEntry) => (e.kind === "inspection" ? e.inspectedAt : e.at);

/** Inspections and changes of one colony, newest first. Inspections hold their observed answers. */
export async function colonyHistory(
  groupId: string,
  input: { colonyId: string; limit: number; cursor?: HistoryCursor | null },
): Promise<{ items: HistoryEntry[]; nextCursor: HistoryCursor | null }> {
  const { colonyId, limit, cursor } = input;
  const colony = await prisma.colony.findFirst({ where: { id: colonyId, groupId }, select: { id: true } });
  if (!colony) throw notFound("COLONY_NOT_FOUND");
  const until = cursor && { lte: new Date(cursor.at) };
  const rest = cursor ? { id: { notIn: cursor.seen } } : {};
  const [inspections, events] = await Promise.all([
    prisma.inspection.findMany({
      where: {
        colonyId,
        deletedAt: null,
        ...(until ? { inspectedAt: until } : {}),
        ...rest,
      },
      orderBy: { inspectedAt: "desc" },
      take: limit + 1,
      select: {
        id: true,
        colonyId: true,
        memberId: true,
        inspectedAt: true,
        nextNote: true,
        answers: { where: { origin: "observed" }, select: answerSelect, orderBy: { question: { sortOrder: "asc" } } },
      },
    }),
    prisma.hiveEvent.findMany({
      where: {
        groupId,
        colonyId,
        undoneAt: null,
        ...(until ? { at: until } : {}),
        ...rest,
      },
      orderBy: [{ at: "desc" }, { createdAt: "desc" }],
      take: limit + 1,
      select: { id: true, type: true, at: true, data: true, inspectionId: true, memberId: true },
    }),
  ]);
  const all = [
    ...inspections.map((i) => ({ kind: "inspection" as const, ...toWire(i) })),
    ...events.map((e) => ({ kind: "event" as const, ...toWire(e) })),
  ] as unknown as HistoryEntry[];
  all.sort((a, b) => timeOf(b).localeCompare(timeOf(a)));
  const items = all.slice(0, limit);
  if (all.length <= limit) return { items, nextCursor: null };
  const at = timeOf(items[items.length - 1]);
  const seen = items.filter((e) => timeOf(e) === at).map((e) => e.id);
  return { items, nextCursor: { at, seen: cursor?.at === at ? [...cursor.seen, ...seen] : seen } };
}

/** Every observed answer of one colony, oldest first. */
export async function colonyTrends(groupId: string, colonyId: string): Promise<{ questionId: string; at: string; value: unknown }[]> {
  const rows = await prisma.answer.findMany({
    where: { origin: "observed", inspection: { colonyId, deletedAt: null, colony: { groupId } } },
    orderBy: { inspection: { inspectedAt: "desc" } },
    take: MAX_TREND_ANSWERS,
    select: { questionId: true, value: true, inspection: { select: { inspectedAt: true } } },
  });
  return rows
    .filter((r) => r.value !== null)
    .map((r) => ({ questionId: r.questionId, at: r.inspection.inspectedAt.toISOString(), value: r.value as unknown }))
    .reverse();
}
