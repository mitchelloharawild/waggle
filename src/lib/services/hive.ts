/** Hive events on the server: load what is known, apply the event, write the row changes. */
import type { HiveEvent, Prisma } from "@/generated/prisma/client";
import { logActivity, type Actor } from "@/lib/activity";
import type { Db } from "@/lib/db";
import { DomainError, notFound } from "@/lib/errors";
import { emitEvent } from "@/lib/events";
import { applyEvent, EMPTY_HIVE, hiveEventSchema, mainAsset, type HiveEventInput, type KnownIds, type Op } from "@/lib/hive/events";
import { acceptableTime } from "@/lib/hive/submission";
import type { HiveState } from "@/lib/hive/types";
import { requireGroup } from "@/lib/services/groups";
import { serializable } from "@/lib/transaction";

type Wire<T> = T extends Date ? string : T extends (infer U)[] ? Wire<U>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;

/** Turn every Date into an ISO string, as phones store them. */
export function toWire<T>(value: T): Wire<T> {
  if (value instanceof Date) return value.toISOString() as Wire<T>;
  if (Array.isArray(value)) return value.map(toWire) as Wire<T>;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toWire(v)])) as Wire<T>;
  }
  return value as Wire<T>;
}

/** Everything the event rules can read, for one group. */
export async function loadHive(db: Db, groupId: string): Promise<HiveState> {
  const [colonies, assets, placements, excluders, queens, reigns, treatments, tags] = await Promise.all([
    db.colony.findMany({ where: { groupId }, omit: { groupId: true, createdAt: true, updatedAt: true }, orderBy: { createdAt: "asc" } }),
    db.asset.findMany({ where: { groupId }, omit: { groupId: true, createdAt: true, updatedAt: true }, orderBy: { code: "asc" } }),
    db.placement.findMany({ where: { colony: { groupId } }, omit: { openKey: true }, orderBy: { fromAt: "asc" } }),
    db.excluderPlacement.findMany({ where: { colony: { groupId } }, orderBy: { fromAt: "asc" } }),
    db.queen.findMany({ where: { groupId }, omit: { groupId: true, updatedAt: true }, orderBy: { createdAt: "asc" } }),
    db.queenReign.findMany({ where: { colony: { groupId } }, omit: { openQueenKey: true, openColonyKey: true }, orderBy: { fromAt: "asc" } }),
    db.treatment.findMany({ where: { colony: { groupId } }, orderBy: { startedAt: "asc" } }),
    db.tag.findMany({ where: { groupId }, omit: { groupId: true, createdAt: true, lastUsedAt: true }, orderBy: { createdAt: "asc" } }),
  ]);
  return { ...EMPTY_HIVE, ...toWire({ colonies, assets, placements, excluders, queens, reigns, treatments, tags }) } as HiveState;
}

/** The site and hive type ids an event may refer to. */
export async function loadKnownIds(db: Db, groupId: string): Promise<KnownIds> {
  const [sites, types] = await Promise.all([
    db.site.findMany({ where: { groupId }, select: { id: true } }),
    db.hiveType.findMany({ where: { groupId }, select: { id: true } }),
  ]);
  return { siteIds: new Set(sites.map((s) => s.id)), typeIds: new Set(types.map((t) => t.id)) };
}

/** Write one row change. The open keys let the database refuse a second open placement or reign. */
export async function writeOp(db: Db, groupId: string, op: Op): Promise<void> {
  if (op.op === "create") {
    switch (op.table) {
      case "colonies":
        await db.colony.create({ data: { ...op.row, groupId } });
        return;
      case "assets":
        await db.asset.create({ data: { ...op.row, groupId } });
        return;
      case "placements":
        await db.placement.create({ data: { ...op.row, openKey: op.row.toAt ? null : op.row.assetId } });
        return;
      case "excluders":
        await db.excluderPlacement.create({ data: op.row });
        return;
      case "queens":
        await db.queen.create({ data: { ...op.row, groupId } });
        return;
      case "reigns": {
        const { row } = op;
        await db.queenReign.create({
          data: { ...row, openQueenKey: row.toAt ? null : row.queenId, openColonyKey: row.toAt ? null : row.colonyId },
        });
        return;
      }
      case "treatments":
        await db.treatment.create({ data: op.row });
        return;
      case "tags":
        throw new Error("Hive events never create tags");
    }
  }
  const where = { id: op.id };
  switch (op.table) {
    case "colonies":
      await db.colony.update({ where, data: op.patch });
      return;
    case "assets":
      await db.asset.update({ where, data: op.patch });
      return;
    case "placements":
      await db.placement.update({ where, data: { ...op.patch, ...(op.patch.toAt ? { openKey: null } : {}) } });
      return;
    case "excluders":
      await db.excluderPlacement.update({ where, data: op.patch });
      return;
    case "queens":
      await db.queen.update({ where, data: op.patch });
      return;
    case "reigns":
      await db.queenReign.update({ where, data: { ...op.patch, ...(op.patch.toAt ? { openQueenKey: null, openColonyKey: null } : {}) } });
      return;
    case "treatments":
      await db.treatment.update({ where, data: op.patch });
      return;
    case "tags":
      await db.tag.update({ where, data: op.patch });
  }
}

export interface RecordOptions {
  groupId: string;
  actor?: Actor;
  now?: Date;
}

/** Check that the acting member belongs to the group. Returns null for an unknown one. */
export async function knownMember(db: Db, groupId: string, memberId: string | null | undefined): Promise<string | null> {
  if (!memberId) return null;
  const member = await db.member.findFirst({ where: { id: memberId, groupId }, select: { id: true } });
  return member?.id ?? null;
}

/** Move the "colony started" record along with a corrected start, unless something was recorded before the new one. */
async function moveStartRecord(tx: Db, colonyId: string, to: string, from: string): Promise<void> {
  if (Date.parse(to) > Date.parse(from)) {
    const [inspection, event] = await Promise.all([
      tx.inspection.findFirst({ where: { colonyId, deletedAt: null, inspectedAt: { lt: to } }, select: { id: true } }),
      tx.hiveEvent.findFirst({ where: { colonyId, undoneAt: null, at: { lt: to }, type: { notIn: ["colony.started", "colony.updated"] } }, select: { id: true } }),
    ]);
    if (inspection || event) throw new DomainError("CONFLICT", "START_TOO_LATE");
  }
  await tx.hiveEvent.updateMany({ where: { colonyId, type: "colony.started" }, data: { at: to } });
}

/** Record one hive event. Sending the same clientId again changes nothing. */
export async function recordEvent(raw: HiveEventInput, opts: RecordOptions): Promise<{ event: HiveEvent; duplicate: boolean }> {
  const input = hiveEventSchema.parse(raw) as HiveEventInput;
  if (!acceptableTime(input.at, opts.now ?? new Date(), input.type)) throw new DomainError("BAD_REQUEST", "TIME_OUT_OF_RANGE");
  const group = await requireGroup(opts.groupId);

  const result = await serializable(async (tx) => {
    const existing = await tx.hiveEvent.findUnique({ where: { clientId: input.clientId } });
    if (existing) {
      if (existing.groupId !== group.id) throw new DomainError("CONFLICT", "ID_TAKEN");
      return { event: existing, colony: null, duplicate: true };
    }
    const [hive, known, memberId] = await Promise.all([
      loadHive(tx, group.id),
      loadKnownIds(tx, group.id),
      knownMember(tx, group.id, opts.actor?.memberId),
    ]);
    if (input.inspectionId) {
      const inspection = await tx.inspection.findFirst({ where: { id: input.inspectionId, colony: { groupId: group.id } } });
      if (!inspection) throw notFound("INSPECTION_NOT_FOUND");
    }
    const { ops, conflicts } = applyEvent(hive, input, known);
    const started = ops.flatMap((op) => (op.table === "colonies" && op.op === "update" && op.patch.startedAt ? [{ id: op.id, at: op.patch.startedAt }] : []))[0];
    if (started) await moveStartRecord(tx, started.id, started.at, hive.colonies.find((c) => c.id === started.id)!.startedAt);

    // The event refers to rows it creates, and treatments refer to the event.
    for (const op of ops) if (op.table !== "treatments") await writeOp(tx, group.id, op);
    const event = await tx.hiveEvent.create({
      data: {
        id: input.clientId,
        clientId: input.clientId,
        groupId: group.id,
        colonyId: input.type === "colony.started" ? input.data.colony.id : (input.colonyId ?? null),
        assetId: mainAsset(input),
        inspectionId: input.inspectionId ?? null,
        memberId,
        deviceId: opts.actor?.deviceId ?? null,
        type: input.type,
        at: input.at,
        data: input.data as Prisma.InputJsonValue,
      },
    });
    for (const op of ops) if (op.table === "treatments") await writeOp(tx, group.id, op);

    const actor = { memberId, deviceId: opts.actor?.deviceId };
    await logActivity(tx, { groupId: group.id, type: "hive.changed", actor, colonyId: event.colonyId, data: { event: input.type, eventId: event.id } });
    for (const c of conflicts) {
      await logActivity(tx, { groupId: group.id, type: "placement.conflict", actor, colonyId: c.keptColonyId, data: { ...c } });
    }
    const colony = event.colonyId ? await tx.colony.findUnique({ where: { id: event.colonyId }, select: { id: true, name: true } }) : null;
    return { event, colony, duplicate: false };
  });

  const { event, colony, duplicate } = result;
  if (!duplicate) {
    // A tag's token is a secret, so it stays out.
    const data = Object.fromEntries(Object.entries(input.data).filter(([key]) => key !== "token"));
    await emitEvent("hive.changed", { group, data: { colony, event: { id: event.id, type: event.type, at: event.at.toISOString(), data } } });
  }
  return { event, duplicate };
}
