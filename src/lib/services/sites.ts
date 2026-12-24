/** Sites, their seasons and timing. */
import { z } from "zod";
import type { Site } from "@/generated/prisma/client";
import { logActivity, type Actor } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { DomainError, notFound } from "@/lib/errors";
import { DEFAULT_GOOD_DAY, STAGES } from "@/lib/hive/schedule";
import { requireGroup, timezoneSchema } from "@/lib/services/groups";
import { roundCoordinate } from "@/lib/weather";

export const goodDaySchema = z.object({
  minHigh: z.number().min(0).max(40),
  maxHigh: z.number().min(5).max(55),
  maxWind: z.number().min(5).max(100),
  maxRainChance: z.number().min(0).max(100).default(DEFAULT_GOOD_DAY.maxRainChance),
}).refine((g) => g.minHigh < g.maxHigh, "The lowest high must be below the highest");

export const stagesSchema = z
  .array(
    z.object({
      stage: z.enum(STAGES),
      startMonth: z.number().int().min(1).max(12),
      everyDays: z.number().int().min(1).max(365).nullable(),
    }),
  )
  .max(STAGES.length)
  .refine((s) => new Set(s.map((x) => x.stage)).size === s.length, "Duplicate stage");

const siteFields = {
  name: z.string().trim().min(1).max(60),
  lat: z.number().min(-90).max(90).nullish(),
  lon: z.number().min(-180).max(180).nullish(),
  timezone: timezoneSchema,
};

export const createSiteInput = z.object({ ...siteFields, stages: stagesSchema.default([]) });

export const updateSiteInput = z
  .object({
    ...siteFields,
    stages: stagesSchema,
    goodDay: goodDaySchema,
    followUpDays: z.number().int().min(1).max(60),
    varroaEveryDays: z.number().int().min(7).max(730),
    remindersOn: z.boolean(),
    sortOrder: z.number().int().min(0),
    /** Ids of its colonies. Any left out come after. */
    colonyOrder: z.array(z.string().min(1).max(64)).max(1000),
  })
  .partial();

/** Round a location before it is stored. */
const rounded = (lat: number | null | undefined, lon: number | null | undefined) =>
  lat === undefined && lon === undefined
    ? {}
    : lat == null || lon == null
      ? { lat: null, lon: null }
      : { lat: roundCoordinate(lat), lon: roundCoordinate(lon) };

/** Load a site of the group or throw SITE_NOT_FOUND. */
export async function requireSite(groupId: string, siteId: string): Promise<Site> {
  const site = await prisma.site.findFirst({ where: { id: siteId, groupId } });
  if (!site) throw notFound("SITE_NOT_FOUND");
  return site;
}

/** Create a site. Exact locations are rounded here and never stored. */
export async function createSite(groupId: string, input: z.input<typeof createSiteInput>, actor?: Actor) {
  const data = createSiteInput.parse(input);
  await requireGroup(groupId);
  return prisma.$transaction(async (tx) => {
    const site = await tx.site.create({
      data: {
        groupId,
        name: data.name,
        timezone: data.timezone,
        ...rounded(data.lat, data.lon),
        goodDay: { ...DEFAULT_GOOD_DAY },
        sortOrder: await tx.site.count({ where: { groupId } }),
        stages: { create: data.stages },
      },
      include: { stages: true },
    });
    await logActivity(tx, { groupId, type: "site.created", actor, data: { siteId: site.id, name: site.name } });
    return site;
  });
}

/** Change a site's details, seasons or timing. */
export async function updateSite(groupId: string, siteId: string, patch: z.input<typeof updateSiteInput>, actor?: Actor) {
  const { stages, lat, lon, ...data } = updateSiteInput.parse(patch);
  await requireSite(groupId, siteId);
  return prisma.$transaction(async (tx) => {
    if (data.colonyOrder) {
      // One that was moved or removed meanwhile is left out.
      const here = new Set((await tx.colony.findMany({ where: { groupId, siteId }, select: { id: true } })).map((c) => c.id));
      data.colonyOrder = [...new Set(data.colonyOrder)].filter((id) => here.has(id));
    }
    if (stages) {
      await tx.siteStage.deleteMany({ where: { siteId } });
      await tx.siteStage.createMany({ data: stages.map((s) => ({ ...s, siteId })) });
    }
    const site = await tx.site.update({ where: { id: siteId }, data: { ...data, ...rounded(lat, lon) }, include: { stages: true } });
    await logActivity(tx, { groupId, type: "site.updated", actor, data: { siteId, name: site.name } });
    return site;
  });
}

/** Archive or restore a site. One with living colonies cannot be archived. */
export async function setSiteArchived(groupId: string, siteId: string, archived: boolean, actor?: Actor) {
  await requireSite(groupId, siteId);
  return prisma.$transaction(async (tx) => {
    if (archived && (await tx.colony.count({ where: { siteId, endedAt: null } }))) throw new DomainError("CONFLICT", "SITE_IN_USE");
    const site = await tx.site.update({ where: { id: siteId }, data: { archivedAt: archived ? new Date() : null } });
    await logActivity(tx, { groupId, type: "site.updated", actor, data: { siteId, name: site.name, archived } });
    return site;
  });
}
