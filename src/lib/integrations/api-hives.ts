/** Colonies and inspections as the REST API sends and takes them. Shapes are in docs/API.md. */
import { nanoid } from "nanoid";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { DomainError, notFound } from "@/lib/errors";
import { openIssues, questionsFor } from "@/lib/hive/answers";
import { nestsOf, roleOf } from "@/lib/hive/brood";
import { stackOf } from "@/lib/hive/events";
import { miteTestSchema, type InspectionInput } from "@/lib/hive/submission";
import type { ColonyRow, Snapshot } from "@/lib/hive/types";
import { siteVisits, type ColonyVisit } from "@/lib/hive/visits";
import { resolveApiMember } from "@/lib/integrations/api-members";
import { saveInspection } from "@/lib/services/inspections";
import { localDay, localHour } from "@/lib/time";

/** The visits of every living colony, by colony id. */
function visitsById(data: Snapshot, now: Date): Map<string, ColonyVisit> {
  const visits = [null, ...data.sites].flatMap((site) => {
    const timezone = site?.timezone ?? data.group.timezone;
    return siteVisits(data, site, localDay(now, timezone), localHour(now, timezone));
  });
  return new Map(visits.map((v) => [v.colony.id, v]));
}

function presentColony(data: Snapshot, colony: ColonyRow, visit: ColonyVisit | undefined) {
  const type = data.types.find((t) => t.id === colony.typeId);
  const site = data.sites.find((s) => s.id === colony.siteId);
  const reign = data.hive.reigns.find((r) => r.colonyId === colony.id && !r.toAt);
  const queen = data.hive.queens.find((q) => q.id === reign?.queenId);
  return {
    id: colony.id,
    name: colony.name,
    type: type ? { key: type.key, name: type.name } : null,
    site: site ? { id: site.id, name: site.name } : null,
    startedAt: colony.startedAt,
    endedAt: colony.endedAt,
    endReason: colony.endReason,
    newKeeperRegistration: colony.newKeeperRegistration,
    lastInspectedAt: data.inspections[colony.id]?.inspectedAt ?? null,
    due: visit?.due.date ? { date: visit.due.date, reason: visit.due.reason, overdueDays: visit.due.overdueDays } : null,
    recommendedDay: visit?.recommendation?.kind === "day" ? visit.recommendation.date : null,
    varroaTest: visit?.due.varroa ? { dueDate: visit.due.varroa.date, overdueDays: visit.due.varroa.overdueDays } : null,
    issues: openIssues(questionsFor(data.questions, colony.typeId), data.answers[colony.id] ?? []).map(({ question, state }) => ({
      key: question.key,
      question: question.label,
      value: state.value,
      since: state.flaggedSince,
    })),
    queen: queen ? { id: queen.id, name: queen.name, year: queen.year, mark: queen.mark, line: queen.line, since: reign!.fromAt } : null,
  };
}

/** Colonies by name. Ended ones only when asked for. */
export function presentColonies(data: Snapshot, opts: { ended: boolean; now: Date }) {
  const visits = visitsById(data, opts.now);
  return data.hive.colonies
    .filter((c) => opts.ended || !c.endedAt)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => presentColony(data, c, visits.get(c.id)));
}

/** One colony with its parts, latest answers, sensors and treatments still in. */
export function presentColonyDetail(data: Snapshot, colonyId: string, now: Date) {
  const colony = data.hive.colonies.find((c) => c.id === colonyId);
  if (!colony) throw notFound("COLONY_NOT_FOUND");
  const stack = stackOf(data.hive, colony.id).flatMap((placement) => {
    const asset = data.hive.assets.find((a) => a.id === placement.assetId);
    return asset ? [{ id: placement.id, placement, asset }] : [];
  });
  const excluder = data.hive.excluders.find((e) => e.colonyId === colony.id && !e.toAt);
  const nests = nestsOf(stack, excluder?.belowPlacementId ?? null);
  return {
    ...presentColony(data, colony, visitsById(data, now).get(colony.id)),
    note: data.notes?.[colony.id]?.at(-1)?.note ?? null,
    parts: stack.map(({ placement, asset }, i) => ({
      id: asset.id,
      code: asset.code,
      kind: asset.kind,
      role: roleOf(asset.kind, nests[i]),
      frames: asset.frames,
      depth: asset.depth,
      since: placement.fromAt,
    })),
    answers: (data.answers[colony.id] ?? []).flatMap((a) => {
      const question = data.questions.find((q) => q.id === a.questionId);
      return question ? [{ key: question.key, question: question.label, value: a.value, observedAt: a.observedAt }] : [];
    }),
    treatments: data.hive.treatments
      .filter((t) => t.colonyId === colony.id && !t.removedAt)
      .map((t) => ({ id: t.id, product: t.product, amount: t.amount, startedAt: t.startedAt, removeBy: t.removeBy })),
    sensors: data.sensors
      .filter((s) => s.colonyId === colony.id)
      .map((s) => ({ metric: s.metric, label: s.label, unit: s.unit, value: s.lastValue, at: s.lastAt })),
  };
}

export const listInspectionsQuery = z.object({
  colony: z.string().min(1).max(96).optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(96).optional(),
});

/** Inspections, newest first. */
export async function listInspections(groupId: string, query: z.infer<typeof listInspectionsQuery>, inspectionId?: string) {
  const { cursor, limit } = query;
  if (cursor && !(await prisma.inspection.findFirst({ where: { id: cursor, colony: { groupId } }, select: { id: true } }))) throw notFound("CURSOR_NOT_FOUND");
  if (query.colony && !(await prisma.colony.findFirst({ where: { id: query.colony, groupId }, select: { id: true } }))) throw notFound("COLONY_NOT_FOUND");
  const rows = await prisma.inspection.findMany({
    where: { id: inspectionId, colonyId: query.colony, colony: { groupId }, deletedAt: null, ...(query.since ? { inspectedAt: { gte: query.since } } : {}) },
    orderBy: [{ inspectedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      colony: { select: { id: true, name: true } },
      member: { select: { id: true, name: true } },
      answers: { where: { origin: { not: "unchecked" } }, include: { question: { select: { key: true, sortOrder: true } } } },
    },
  });
  const page = rows.slice(0, limit);
  return {
    inspections: page.map((i) => ({
      id: i.id,
      colony: i.colony,
      inspectedAt: i.inspectedAt.toISOString(),
      member: i.member,
      note: i.nextNote,
      answers: i.answers
        .sort((a, b) => a.question.sortOrder - b.question.sortOrder)
        .map((a) => ({ key: a.question.key, question: a.label, value: a.value, origin: a.origin, observedAt: (a.origin === "observed" ? i.inspectedAt : a.observedAt)?.toISOString() ?? null })),
    })),
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
  };
}

const answerValue = z.union([
  z.string().max(60),
  z.number().min(0).max(100_000),
  z.object({ seen: z.enum(["yes", "no"]).optional(), test: miteTestSchema.omit({ rate: true }).optional() }).strict(),
]);

export const createInspectionBody = z.object({
  /** Sending the same id again changes nothing. */
  id: z.string().regex(/^[0-9A-Za-z_-]{8,64}$/).optional(),
  colonyId: z.string().min(1).max(96),
  inspectedAt: z.iso.datetime({ offset: true }).optional(),
  /** A member's id or name. */
  member: z.string().min(1).max(64).optional(),
  note: z.string().trim().max(1000).optional(),
  /** By question key. */
  answers: z.record(z.string().max(64), answerValue).default({}),
});

/** Save an inspection sent by a script. Every answer counts as observed. */
export async function createApiInspection(groupId: string, data: Snapshot, body: z.infer<typeof createInspectionBody>, now: Date) {
  const colony = data.hive.colonies.find((c) => c.id === body.colonyId);
  if (!colony) throw notFound("COLONY_NOT_FOUND");
  const asked = questionsFor(data.questions, colony.typeId);
  const answers: InspectionInput["answers"] = Object.entries(body.answers).map(([key, value]) => {
    const question = asked.find((q) => q.key === key);
    if (!question) throw new DomainError("BAD_REQUEST", "QUESTION_NOT_FOUND");
    if (question.kind === "choice" && !question.options?.some((o) => o.value === value)) throw new DomainError("BAD_REQUEST", "ANSWER_INVALID");
    const complete = typeof value === "object" ? { ...value, test: value.test && { ...value.test, rate: 0 } } : value;
    return { questionId: question.id, value: complete, origin: "observed" };
  });
  const at = body.inspectedAt ?? now.toISOString();
  const memberId = body.member ? await resolveApiMember(groupId, body.member) : null;
  return saveInspection(
    { clientId: body.id ?? nanoid(), colonyId: colony.id, startedAt: at, inspectedAt: at, nextNote: body.note, answers },
    { groupId, actor: { memberId }, now },
  );
}
