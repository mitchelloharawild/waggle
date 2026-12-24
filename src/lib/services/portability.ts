/**
 * Group export and import: one JSON document that moves a group between servers.
 *
 * Left out: the settings PIN, API tokens, webhooks, push subscriptions, the
 * activity log and device ids, which belong to one server or device.
 *
 * An import makes a new group with new ids throughout. Tag tokens are kept when
 * they are free here, so printed labels keep working if the address moves too.
 */
import { nanoid } from "nanoid";
import { z, ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { logActivity, type Actor } from "@/lib/activity";
import { prisma } from "@/lib/db";
import type { PhotoTarget } from "@/lib/photos";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { ASSET_KINDS, ASSET_STATUSES, DEPTHS, END_REASONS, HIVE_DRAWINGS } from "@/lib/hive/types";
import { STAGES } from "@/lib/hive/schedule";
import { isPlausibleTagToken, newGroupId, newTagToken } from "@/lib/ids";
import { colourSchema, labelTextSchema, memberNameSchema, requireGroup, timezoneSchema } from "@/lib/services/groups";
import { exportPhotos } from "@/lib/services/photos";
import { toWire } from "@/lib/services/hive";
import { goodDaySchema } from "@/lib/services/sites";
import { assertLocationsAllowed } from "@/lib/services/weather";
import { roundCoordinate } from "@/lib/weather";

/** `format` field of an export document. */
export const GROUP_EXPORT_FORMAT = "beekeep.group";
/** Raise it, with an upgrade step, when the shape changes. */
export const GROUP_EXPORT_VERSION = 1;

const id = z.string().min(1).max(200);
const ref = id.nullable();
const date = z.iso.datetime({ offset: true });
const maybeDate = date.nullable();
const text = z.string().max(5000);
const maybeText = text.nullable();
const int = z.number().int();
const json = z.json();
const optionsSchema = z.array(z.looseObject({ value: text, label: text })).max(100).nullable();

/** Every exported table in the order it is written: its columns, and which ones point at other rows. */
const TABLES = {
  members: { row: z.object({ id, name: memberNameSchema, colour: colourSchema, createdAt: date, archivedAt: maybeDate }), refs: [] },
  sites: {
    row: z.object({
      id,
      name: text,
      lat: z.number().min(-90).max(90).transform(roundCoordinate).nullable(),
      lon: z.number().min(-180).max(180).transform(roundCoordinate).nullable(),
      timezone: timezoneSchema,
      goodDay: goodDaySchema,
      followUpDays: int,
      varroaEveryDays: int,
      remindersOn: z.boolean(),
      sortOrder: int,
      // Files from before there was an order do not have it.
      colonyOrder: z.array(id).nullable().default(null),
      createdAt: date,
      archivedAt: maybeDate,
    }),
    refs: [],
  },
  siteStages: {
    row: z.object({ id, siteId: id, stage: z.enum(STAGES), startMonth: int.min(1).max(12), everyDays: int.min(1).nullable() }),
    refs: ["siteId"],
  },
  hiveTypes: {
    row: z.object({ id, key: text, name: text, drawing: z.enum(HIVE_DRAWINGS), stingless: z.boolean(), sortOrder: int, archivedAt: maybeDate }),
    refs: [],
  },
  sections: { row: z.object({ id, key: text, title: text, alwaysOpen: z.boolean(), sortOrder: int }), refs: [] },
  questions: {
    row: z.object({
      id,
      sectionId: id,
      key: text,
      label: text,
      kind: z.enum(["choice", "number", "varroa"]),
      options: optionsSchema,
      prefill: z.enum(["carry", "ask", "default"]),
      defaultValue: json,
      flag: z.union([z.strictObject({ in: z.array(text) }), z.strictObject({ min: z.number().optional(), max: z.number().optional() })]).nullable(),
      everyDays: int.nullable(),
      sortOrder: int,
      createdAt: date,
      archivedAt: maybeDate,
    }),
    refs: ["sectionId"],
  },
  questionHiveTypes: { row: z.object({ questionId: id, typeId: id }), refs: ["questionId", "typeId"] },
  colonies: {
    row: z.object({
      id,
      siteId: ref,
      name: text,
      typeId: id,
      inspectEveryDays: int.nullable(),
      parentId: ref,
      startedAt: date,
      endedAt: maybeDate,
      endReason: z.enum([...END_REASONS, "combined"]).nullable(),
      // Files from before this was recorded do not have it.
      newKeeperRegistration: text.nullable().default(null),
      combinedIntoId: ref,
      createdAt: date,
    }),
    refs: ["siteId", "typeId", "parentId", "combinedIntoId"],
  },
  assets: {
    row: z.object({
      id,
      code: text,
      kind: z.enum(ASSET_KINDS),
      typeId: id,
      frames: int.nullable(),
      depth: z.enum(DEPTHS).nullable(),
      status: z.enum(ASSET_STATUSES),
      statusSince: date,
      notes: maybeText,
      createdAt: date,
    }),
    refs: ["typeId"],
  },
  tags: {
    row: z.object({
      id,
      token: z.string().min(1).max(64),
      assetId: ref,
      qr: z.boolean(),
      nfc: z.boolean(),
      label: maybeText,
      createdAt: date,
      lastUsedAt: maybeDate,
      revokedAt: maybeDate,
    }),
    refs: ["assetId"],
  },
  queens: {
    row: z.object({
      id,
      name: text,
      motherId: ref,
      rearedInColonyId: ref,
      origin: z.enum(["reared", "bought", "swarm", "unknown"]),
      year: int.nullable(),
      mark: maybeText,
      breeder: maybeText,
      line: maybeText,
      mating: z.enum(["open", "station", "instrumental"]).nullable(),
      matingNote: maybeText,
      createdAt: date,
      endedAt: maybeDate,
    }),
    refs: ["motherId", "rearedInColonyId"],
  },
  reigns: { row: z.object({ id, queenId: id, colonyId: id, fromAt: date, toAt: maybeDate }), refs: ["queenId", "colonyId"] },
  placements: {
    row: z.object({
      id,
      assetId: id,
      colonyId: id,
      position: int,
      role: z.enum(["brood", "honey"]).nullable(),
      fromAt: date,
      toAt: maybeDate,
    }),
    refs: ["assetId", "colonyId"],
  },
  excluders: {
    row: z.object({ id, colonyId: id, belowPlacementId: id, fromAt: date, toAt: maybeDate }),
    refs: ["colonyId", "belowPlacementId"],
  },
  inspections: {
    row: z.object({
      id,
      colonyId: id,
      memberId: ref,
      tagId: ref,
      startedAt: date,
      inspectedAt: date,
      createdAt: date,
      nextNote: maybeText,
      // Files from before notes were ticked off do not have it.
      noteDoneAt: maybeDate.optional(),
      deletedAt: maybeDate,
    }),
    refs: ["colonyId", "memberId", "tagId"],
  },
  answers: {
    row: z.object({
      id,
      inspectionId: id,
      questionId: id,
      value: json,
      origin: z.enum(["observed", "carried", "default", "unchecked"]),
      observedAt: maybeDate,
      label: text,
      options: optionsSchema,
    }),
    refs: ["inspectionId", "questionId"],
  },
  events: {
    row: z.object({
      id,
      colonyId: ref,
      assetId: ref,
      inspectionId: ref,
      memberId: ref,
      type: text,
      at: date,
      data: json,
      createdAt: date,
      undoneAt: maybeDate,
    }),
    refs: ["colonyId", "assetId", "inspectionId", "memberId"],
  },
  treatments: {
    row: z.object({
      id,
      eventId: id,
      colonyId: id,
      product: text,
      batch: maybeText,
      amount: maybeText,
      startedAt: date,
      removeBy: maybeDate,
      removedAt: maybeDate,
    }),
    refs: ["eventId", "colonyId"],
  },
  sensors: {
    row: z.object({ id, colonyId: id, metric: text, unit: text, label: text, lastValue: z.number().nullable(), lastAt: maybeDate }),
    refs: ["colonyId"],
  },
  readings: { row: z.object({ id, sensorId: id, at: date, value: z.number() }), refs: ["sensorId"] },
} as const;

type TableName = keyof typeof TABLES;
type Row = Record<string, unknown>;
const NAMES = Object.keys(TABLES) as TableName[];
const MAX_ROWS = 200_000;

const photoSchema = z.object({
  inspectionId: ref,
  answerId: ref,
  eventId: ref,
  queenId: ref,
  assetId: ref,
  takenAt: date,
});
const PHOTO_REFS = ["inspectionId", "answerId", "eventId", "queenId", "assetId"] as const;

export const groupExportSchema = z.object({
  format: z.literal(GROUP_EXPORT_FORMAT),
  version: z.literal(GROUP_EXPORT_VERSION),
  exportedAt: date,
  group: z.object({ name: z.string().trim().min(1).max(80), timezone: timezoneSchema, joinFromTag: z.boolean(), contactPhone: labelTextSchema, registration: labelTextSchema }),
  ...(Object.fromEntries(NAMES.map((n) => [n, z.array(TABLES[n].row).max(MAX_ROWS)])) as {
    [K in TableName]: z.ZodArray<(typeof TABLES)[K]["row"]>;
  }),
  /** Only when asked for. The phone takes the pictures out and sends them one at a time after the import. */
  photos: z.array(photoSchema).max(20_000).optional(),
});
export type GroupExport = z.output<typeof groupExportSchema>;

/** Check a document. Throws IMPORT_VERSION_UNSUPPORTED for a newer one, or IMPORT_INVALID saying where. */
export function parseGroupExport(input: unknown): GroupExport {
  if (input && typeof input === "object" && "format" in input && input.format === GROUP_EXPORT_FORMAT) {
    const version = (input as { version?: unknown }).version;
    if (typeof version === "number" && version > GROUP_EXPORT_VERSION) {
      throw new DomainError("BAD_REQUEST", "IMPORT_VERSION_UNSUPPORTED", `Export version ${version} is newer than this server supports`);
    }
  }
  let doc: GroupExport;
  try {
    doc = groupExportSchema.parse(input);
  } catch (e) {
    if (!(e instanceof ZodError)) throw e;
    const issue = e.issues[0];
    throw new DomainError("BAD_REQUEST", "IMPORT_INVALID", `${issue?.path.join(".")}: ${issue?.message ?? "invalid"}`);
  }
  const known = new Set<string>();
  for (const name of NAMES) {
    for (const row of doc[name] as Row[]) {
      if (typeof row.id !== "string") continue;
      if (known.has(row.id)) throw new DomainError("BAD_REQUEST", "IMPORT_INVALID", `${name}: duplicate id`);
      known.add(row.id);
    }
  }
  for (const name of NAMES) {
    for (const row of doc[name] as Row[]) {
      for (const key of TABLES[name].refs) {
        if (row[key] !== null && !known.has(row[key] as string)) throw new DomainError("BAD_REQUEST", "IMPORT_INVALID", `${name}.${key}: unknown row`);
      }
    }
  }
  for (const photo of doc.photos ?? []) {
    if (PHOTO_REFS.some((key) => photo[key] !== null && !known.has(photo[key]))) throw new DomainError("BAD_REQUEST", "IMPORT_INVALID", "photos: unknown row");
  }
  return doc;
}

/** Export a group, with its photos if asked. Callers check the settings PIN. */
export async function exportGroup(groupId: string, opts: { photos?: boolean } = {}) {
  const group = await requireGroup(groupId);
  const byId = { orderBy: { id: "asc" } } as const;
  const inColony = { where: { colony: { groupId } }, ...byId };
  const inGroup = { where: { groupId }, ...byId };
  const rows: Record<TableName, object[]> = {
    members: await prisma.member.findMany(inGroup),
    sites: await prisma.site.findMany(inGroup),
    siteStages: await prisma.siteStage.findMany({ where: { site: { groupId } }, ...byId }),
    hiveTypes: await prisma.hiveType.findMany(inGroup),
    sections: await prisma.section.findMany(inGroup),
    questions: await prisma.question.findMany(inGroup),
    questionHiveTypes: await prisma.questionHiveType.findMany({ where: { question: { groupId } } }),
    colonies: await prisma.colony.findMany(inGroup),
    assets: await prisma.asset.findMany(inGroup),
    tags: await prisma.tag.findMany(inGroup),
    queens: await prisma.queen.findMany(inGroup),
    reigns: await prisma.queenReign.findMany(inColony),
    placements: await prisma.placement.findMany(inColony),
    excluders: await prisma.excluderPlacement.findMany(inColony),
    inspections: await prisma.inspection.findMany(inColony),
    answers: await prisma.answer.findMany({ where: { inspection: { colony: { groupId } } }, ...byId }),
    events: await prisma.hiveEvent.findMany(inGroup),
    treatments: await prisma.treatment.findMany(inColony),
    sensors: await prisma.sensor.findMany(inColony),
    readings: await prisma.reading.findMany({ where: { sensor: { colony: { groupId } } }, ...byId }),
  };
  const tables = Object.fromEntries(
    NAMES.map((name) => {
      const columns = Object.keys(TABLES[name].row.shape);
      return [name, rows[name].map((r) => Object.fromEntries(columns.map((c) => [c, toWire((r as Row)[c])])))];
    }),
  );
  return {
    format: GROUP_EXPORT_FORMAT,
    version: GROUP_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    group: { name: group.name, timezone: group.timezone, joinFromTag: group.joinFromTag, contactPhone: group.contactPhone, registration: group.registration },
    ...tables,
    ...(opts.photos && env().PHOTOS_ENABLED ? { photos: await exportPhotos(groupId) } : {}),
  } as unknown as GroupExport;
}

/** Rows per insert, under SQLite's limit on bound values. */
const CHUNK = 500;

/** Create a new group from a document. Says how many tags got a new token because theirs was taken here, and what each photo belongs to. */
export async function importGroup(input: unknown, actor: Actor, client: string) {
  const doc = parseGroupExport(input);
  await assertLocationsAllowed(client, doc.sites.flatMap(({ lat, lon }) => (lat !== null && lon !== null ? [{ lat, lon }] : [])));
  const groupId = newGroupId();
  const ids = new Map<string, string>();
  for (const name of NAMES) for (const row of doc[name] as Row[]) if (typeof row.id === "string") ids.set(row.id, nanoid());

  const remap = (value: unknown): unknown => {
    if (typeof value === "string") return ids.get(value) ?? value;
    if (Array.isArray(value)) return value.map(remap);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v)]));
    return value;
  };
  /** A table's rows with new ids, and JSON nulls written as database nulls. */
  const rowsOf = (name: TableName, jsonColumns: string[] = []): Row[] =>
    (doc[name] as Row[]).map((row) => {
      const out: Row = { ...row };
      for (const key of ["id", ...TABLES[name].refs]) if (typeof out[key] === "string") out[key] = ids.get(out[key] as string);
      for (const key of jsonColumns) if (out[key] === null) out[key] = Prisma.DbNull;
      return out;
    });
  const inGroup = (rows: Row[]) => rows.map((r) => ({ ...r, groupId }));

  const imported = await prisma.$transaction(
    async (tx) => {
      const group = await tx.group.create({
        // Joining by scanning a tag has to be allowed again here.
        data: { id: groupId, ...doc.group, joinFromTag: false },
      });
      const insert = async (model: { createMany: (args: { data: never[] }) => Promise<unknown> }, rows: Row[]) => {
        for (let i = 0; i < rows.length; i += CHUNK) await model.createMany({ data: rows.slice(i, i + CHUNK) as never[] });
      };

      await insert(tx.member, inGroup(rowsOf("members")));
      await insert(tx.site, inGroup(rowsOf("sites", ["colonyOrder"]).map((s) => ({ ...s, colonyOrder: Array.isArray(s.colonyOrder) ? remap(s.colonyOrder) : s.colonyOrder }))));
      await insert(tx.siteStage, rowsOf("siteStages"));
      await insert(tx.hiveType, inGroup(rowsOf("hiveTypes")));
      await insert(tx.section, inGroup(rowsOf("sections")));
      await insert(tx.question, inGroup(rowsOf("questions", ["options", "defaultValue", "flag"])));
      await insert(tx.questionHiveType, rowsOf("questionHiveTypes"));

      // Rows of these tables point at each other, so the links are added once all exist.
      const colonies = rowsOf("colonies");
      await insert(tx.colony, inGroup(colonies.map((c) => ({ ...c, parentId: null, combinedIntoId: null }))));
      for (const c of colonies) {
        if (c.parentId || c.combinedIntoId) {
          await tx.colony.update({ where: { id: c.id as string }, data: { parentId: c.parentId as string | null, combinedIntoId: c.combinedIntoId as string | null } });
        }
      }
      await insert(tx.asset, inGroup(rowsOf("assets")));

      const taken = new Set((await tx.tag.findMany({ where: { token: { in: doc.tags.map((t) => t.token) } }, select: { token: true } })).map((t) => t.token));
      let reissuedTags = 0;
      const tags = rowsOf("tags").map((t) => {
        if (isPlausibleTagToken(t.token as string) && !taken.has(t.token as string)) return t;
        reissuedTags++;
        return { ...t, token: newTagToken() };
      });
      await insert(tx.tag, inGroup(tags));

      const queens = rowsOf("queens");
      await insert(tx.queen, inGroup(queens.map((q) => ({ ...q, motherId: null }))));
      for (const q of queens) if (q.motherId) await tx.queen.update({ where: { id: q.id as string }, data: { motherId: q.motherId as string } });
      await insert(tx.queenReign, rowsOf("reigns").map((r) => ({ ...r, openQueenKey: r.toAt ? null : r.queenId, openColonyKey: r.toAt ? null : r.colonyId })));
      await insert(tx.placement, rowsOf("placements").map((p) => ({ ...p, openKey: p.toAt ? null : p.assetId })));
      await insert(tx.excluderPlacement, rowsOf("excluders"));
      const inspections = rowsOf("inspections").map((i) => ({ ...i, clientId: i.id })) as Row[];
      // Without word on whether a note was done, only the latest inspection's is still open.
      const latest = new Map<unknown, number>();
      for (const i of inspections) if (!i.deletedAt) latest.set(i.colonyId, Math.max(latest.get(i.colonyId) ?? 0, Date.parse(i.inspectedAt as string)));
      for (const i of inspections) {
        if (i.noteDoneAt === undefined) i.noteDoneAt = i.nextNote && Date.parse(i.inspectedAt as string) < (latest.get(i.colonyId) ?? 0) ? i.inspectedAt : null;
      }
      await insert(tx.inspection, inspections);
      await insert(tx.answer, rowsOf("answers", ["value", "options"]));
      await insert(tx.hiveEvent, inGroup(rowsOf("events").map((e) => ({ ...e, clientId: e.id, data: remap(e.data) }))));
      await insert(tx.treatment, rowsOf("treatments"));
      await insert(tx.sensor, rowsOf("sensors"));
      await insert(tx.reading, rowsOf("readings"));

      await logActivity(tx, { groupId, type: "group.imported", actor, data: { name: group.name, exportedAt: doc.exportedAt } });
      const members = await tx.member.findMany({ where: { groupId }, orderBy: { createdAt: "asc" } });
      return { id: groupId, name: group.name, members, reissuedTags };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  /** What each photo of the file belongs to here, in the same order. Empty when photos are off. */
  const answers = new Map(doc.answers.map((a) => [a.id, a]));
  const photoTargets = (env().PHOTOS_ENABLED ? (doc.photos ?? []) : []).map((p): PhotoTarget | null => {
    const answer = p.answerId ? answers.get(p.answerId) : undefined;
    if (answer) return { kind: "answer", id: ids.get(answer.inspectionId)!, questionId: ids.get(answer.questionId)! };
    if (p.inspectionId) return { kind: "inspection", id: ids.get(p.inspectionId)! };
    if (p.eventId) return { kind: "event", id: ids.get(p.eventId)! };
    if (p.queenId) return { kind: "queen", id: ids.get(p.queenId)! };
    return p.assetId ? { kind: "asset", id: ids.get(p.assetId)! } : null;
  });
  return { ...imported, photoTargets };
}
