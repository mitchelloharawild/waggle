/** Tags on assets. A token gives nothing away to a device that has not joined the group. */
import QRCode from "qrcode";
import { z } from "zod";
import type { Prisma, Tag } from "@/generated/prisma/client";
import { logActivity, type Actor } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError, notFound } from "@/lib/errors";
import { isPlausibleTagToken, newTagToken } from "@/lib/ids";
import { requireGroup } from "@/lib/services/groups";
import { groupFingerprint, tagPath } from "@/lib/tags";

/** Full public URL of a tag. */
export function tagUrl(token: string): string {
  return `${env().BASE_URL}${tagPath(token)}`;
}

/** SVG markup of a QR code. */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
}

export const tagTokenSchema = z.string().min(1).max(64);
export const tagLabelSchema = z.string().trim().max(60).nullish();

const include = { asset: { select: { id: true, code: true, kind: true } } } satisfies Prisma.TagInclude;

/** A tag as shown in group management. */
export type TagListItem = Tag & { url: string; asset: { id: string; code: string; kind: string } | null };

const toItem = (t: Prisma.TagGetPayload<{ include: typeof include }>): TagListItem => ({ ...t, url: tagUrl(t.token) });

/** Tags of a group, newest first. */
export async function listTags(groupId: string, opts: { activeOnly?: boolean } = {}): Promise<TagListItem[]> {
  const tags = await prisma.tag.findMany({
    where: { groupId, ...(opts.activeOnly ? { revokedAt: null } : {}) },
    include,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return tags.map(toItem);
}

async function requireGroupTag(groupId: string, tagId: string) {
  const tag = await prisma.tag.findFirst({ where: { id: tagId, groupId }, include });
  if (!tag) throw notFound("TAG_NOT_FOUND");
  return tag;
}

export const createTagsInput = z.object({
  /** One tag for each asset listed. */
  assetIds: z.array(z.string().min(1).max(64)).max(200).default([]),
  /** Tags to be assigned at their first scan. */
  blank: z.number().int().min(0).max(200).default(0),
  qr: z.boolean().default(true),
  nfc: z.boolean().default(false),
});

/** Create tags for assets, blank tags, or both. */
export async function createTags(groupId: string, input: z.input<typeof createTagsInput>, actor?: Actor): Promise<TagListItem[]> {
  const data = createTagsInput.parse(input);
  await requireGroup(groupId);
  const assets = await prisma.asset.findMany({ where: { groupId, id: { in: data.assetIds } }, select: { id: true } });
  if (assets.length !== new Set(data.assetIds).size) throw notFound("ASSET_NOT_FOUND");
  return prisma.$transaction(async (tx) => {
    const out: TagListItem[] = [];
    for (const assetId of [...assets.map((a) => a.id), ...Array.from({ length: data.blank }, () => null)]) {
      out.push(toItem(await tx.tag.create({ data: { token: newTagToken(), groupId, assetId, qr: data.qr, nfc: data.nfc }, include })));
    }
    if (out.length) {
      await logActivity(tx, { groupId, type: "tag.created", actor, data: { count: out.length, code: out.length === 1 ? (out[0].asset?.code ?? null) : null } });
    }
    return out;
  });
}

/** Revoke a tag. Its address stops working at once. */
export async function revokeTag(groupId: string, tagId: string, actor?: Actor): Promise<TagListItem> {
  const tag = await requireGroupTag(groupId, tagId);
  if (tag.revokedAt) return toItem(tag);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.tag.update({ where: { id: tag.id }, data: { revokedAt: new Date() }, include });
    await logActivity(tx, { groupId, type: "tag.revoked", actor, data: { tagId: tag.id, code: tag.asset?.code ?? null } });
    return toItem(updated);
  });
}

/** Revoke a tag and create a replacement for the same asset, to print or write again. */
export async function rotateTag(groupId: string, tagId: string, actor?: Actor): Promise<TagListItem> {
  const old = await requireGroupTag(groupId, tagId);
  return prisma.$transaction(async (tx) => {
    if (!old.revokedAt) await tx.tag.update({ where: { id: old.id }, data: { revokedAt: new Date() } });
    const tag = await tx.tag.create({
      data: { token: newTagToken(), groupId, assetId: old.assetId, qr: old.qr, nfc: old.nfc, label: old.label },
      include,
    });
    await logActivity(tx, { groupId, type: "tag.replaced", actor, data: { tagId: tag.id, from: old.id, code: old.asset?.code ?? null } });
    return toItem(tag);
  });
}

export const updateTagInput = z.object({ label: tagLabelSchema, qr: z.boolean().optional(), nfc: z.boolean().optional() });

/** Change a tag's label or whether it has a QR code or NFC chip. */
export async function updateTag(groupId: string, tagId: string, input: z.input<typeof updateTagInput>, actor?: Actor): Promise<TagListItem> {
  const { label, ...data } = updateTagInput.parse(input);
  await requireGroupTag(groupId, tagId);
  return prisma.$transaction(async (tx) => {
    const tag = await tx.tag.update({ where: { id: tagId }, data: { ...data, ...(label === undefined ? {} : { label: label || null }) }, include });
    await logActivity(tx, { groupId, type: "tag.updated", actor, data: { tagId, code: tag.asset?.code ?? null } });
    return toItem(tag);
  });
}

/** Tags that can be printed, with their QR codes. */
export async function printableTags(groupId: string) {
  const tags = await listTags(groupId, { activeOnly: true });
  return Promise.all(tags.filter((t) => t.qr || t.nfc).map(async (t) => ({ ...t, svg: t.qr ? await qrSvg(t.url) : null })));
}

/** What a scan tells a device that could not find the tag in its own copy. */
export interface ResolvedTag {
  /** Matches a group the device has already joined, if any (src/lib/tags.ts). */
  fingerprint: string;
  /** Only when the group allows joining from a tag. */
  groupId: string | null;
}

/** Look up a tag for any device. Never reveals the asset, the colony or the group's name. */
export async function resolveTag(token: string): Promise<ResolvedTag> {
  const tag = isPlausibleTagToken(token)
    ? await prisma.tag.findUnique({ where: { token }, include: { group: { select: { id: true, joinFromTag: true, deletedAt: true } } } })
    : null;
  if (!tag || tag.group.deletedAt) throw notFound("TAG_NOT_FOUND");
  if (tag.revokedAt) throw new DomainError("FORBIDDEN", "TAG_REVOKED");
  return { fingerprint: groupFingerprint(tag.group.id), groupId: tag.group.joinFromTag ? tag.group.id : null };
}
