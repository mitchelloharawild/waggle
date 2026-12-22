/** Photos: files in PHOTOS_DIR, one folder per group, and their rows. */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import sharp from "sharp";
import type { Photo } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError, notFound } from "@/lib/errors";
import { isPlausibleGroupId } from "@/lib/ids";
import { PHOTO_SIDE, photoMetaSchema, type PhotoMeta, type PhotoRow, type PhotoTarget } from "@/lib/photos";
import { requireGroup } from "@/lib/services/groups";
import { serializable } from "@/lib/transaction";

const THUMB_SIDE = 240;
/** Refuses a small file that unpacks into a huge picture. */
const MAX_PIXELS = 50_000_000;
const MB = 1024 * 1024;

/** The limits set by the operator, in bytes and photos. */
export function photoLimits() {
  const { PHOTOS_PER_RECORD, PHOTO_MAX_MB, PHOTOS_GROUP_MB } = env();
  return { perRecord: PHOTOS_PER_RECORD, maxBytes: PHOTO_MAX_MB * MB, groupBytes: PHOTOS_GROUP_MB * MB };
}

const absolute = (file: string) => path.resolve(/* turbopackIgnore: true */ env().PHOTOS_DIR, file);
const thumbOf = (file: string) => file.replace(/\.webp$/, ".thumb.webp");

/** Whether the first bytes are those of a JPEG, PNG or WebP. Nothing else reaches the decoder. */
function isPicture(bytes: Buffer): boolean {
  return (
    bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")
  );
}

/** Draw a picture again at the right size. What is not part of the picture, such as its location, is left behind. */
async function redraw(bytes: Buffer) {
  if (!isPicture(bytes)) throw new DomainError("BAD_REQUEST", "PHOTO_INVALID");
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ width: PHOTO_SIDE, height: PHOTO_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    const thumb = await sharp(data).resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: "cover" }).webp({ quality: 60 }).toBuffer();
    return { data, thumb, width: info.width, height: info.height };
  } catch {
    throw new DomainError("BAD_REQUEST", "PHOTO_INVALID");
  }
}

type Links = Pick<Photo, "inspectionId" | "answerId" | "eventId" | "queenId" | "assetId">;
const NO_LINKS: Links = { inspectionId: null, answerId: null, eventId: null, queenId: null, assetId: null };

/** Find the record in this group. Throws RECORD_MISSING until it has arrived. */
async function linksOf(db: Db, groupId: string, target: PhotoTarget): Promise<Links> {
  const { id } = target;
  const select = { select: { id: true } } as const;
  switch (target.kind) {
    case "inspection":
      if (await db.inspection.findFirst({ where: { id, deletedAt: null, colony: { groupId } }, ...select })) return { ...NO_LINKS, inspectionId: id };
      break;
    case "answer": {
      const where = { inspectionId: id, questionId: target.questionId, inspection: { deletedAt: null, colony: { groupId } } };
      const answer = await db.answer.findFirst({ where, ...select });
      if (answer) return { ...NO_LINKS, answerId: answer.id };
      // The answer was taken back: the photo stays with its inspection.
      return linksOf(db, groupId, { kind: "inspection", id });
    }
    case "event":
      if (await db.hiveEvent.findFirst({ where: { id, groupId }, ...select })) return { ...NO_LINKS, eventId: id };
      break;
    case "queen":
      if (await db.queen.findFirst({ where: { id, groupId }, ...select })) return { ...NO_LINKS, queenId: id };
      break;
    case "asset":
      if (await db.asset.findFirst({ where: { id, groupId }, ...select })) return { ...NO_LINKS, assetId: id };
  }
  throw notFound("RECORD_MISSING");
}

/** Write a picture and its row, within the limits. */
async function store(groupId: string, bytes: Buffer, { target, ...row }: PhotoMeta): Promise<Photo> {
  const limits = photoLimits();
  const { data, thumb, width, height } = await redraw(bytes);
  if (data.length > limits.maxBytes) throw new DomainError("BAD_REQUEST", "PHOTO_TOO_LARGE");
  const file = `${groupId}/${nanoid()}.webp`;
  const size = data.length + thumb.length;
  try {
    await mkdir(path.dirname(absolute(file)), { recursive: true });
    await writeFile(absolute(file), data);
    await writeFile(absolute(thumbOf(file)), thumb);
    return await serializable(async (tx) => {
      const links = await linksOf(tx, groupId, target);
      if ((await tx.photo.count({ where: { groupId, ...links } })) >= limits.perRecord) throw new DomainError("CONFLICT", "PHOTOS_FULL");
      const used = (await tx.photo.aggregate({ where: { groupId }, _sum: { bytes: true } }))._sum.bytes ?? 0;
      if (used + size > limits.groupBytes) throw new DomainError("CONFLICT", "GROUP_PHOTOS_FULL");
      return tx.photo.create({ data: { ...links, ...row, id: row.clientId, groupId, file, width, height, bytes: size } });
    });
  } catch (e) {
    // The row may be there although its answer was lost. If that cannot be known, the files stay.
    if ((await prisma.photo.count({ where: { file } }).catch(() => 1)) === 0) await removeFiles(file);
    throw e;
  }
}

const removeFiles = (file: string) => Promise.all([file, thumbOf(file)].map((f) => rm(absolute(f), { force: true })));

/** Save a photo of a record. Sending the same clientId again changes nothing. */
export async function addPhoto(groupId: string, raw: PhotoMeta, bytes: Buffer): Promise<{ photo: Photo; duplicate: boolean }> {
  if (!env().PHOTOS_ENABLED) throw new DomainError("FORBIDDEN", "PHOTOS_OFF");
  const meta = photoMetaSchema.parse(raw);
  await requireGroup(groupId);
  const known = async () => {
    const photo = await prisma.photo.findUnique({ where: { clientId: meta.clientId } });
    if (photo && photo.groupId !== groupId) throw new DomainError("CONFLICT", "ID_TAKEN");
    return photo && { photo, duplicate: true };
  };
  const before = await known();
  if (before) return before;
  if (bytes.length > photoLimits().maxBytes) throw new DomainError("BAD_REQUEST", "PHOTO_TOO_LARGE");
  try {
    return { photo: await store(groupId, bytes, meta), duplicate: false };
  } catch (e) {
    // The same photo may have arrived twice at once.
    const meanwhile = await known();
    if (meanwhile) return meanwhile;
    throw e;
  }
}

/** The bytes of a photo of this group. */
export async function readPhoto(groupId: string, photoId: string, thumb: boolean): Promise<Buffer> {
  if (!env().PHOTOS_ENABLED) throw notFound("PHOTO_NOT_FOUND");
  await requireGroup(groupId);
  const photo = await prisma.photo.findFirst({ where: { id: photoId, groupId } });
  if (!photo) throw notFound("PHOTO_NOT_FOUND");
  return readFile(absolute(thumb ? thumbOf(photo.file) : photo.file)).catch(() => {
    throw notFound("PHOTO_NOT_FOUND");
  });
}

/** Delete a photo and its files. One already gone is fine. */
export async function deletePhoto(groupId: string, photoId: string): Promise<void> {
  await requireGroup(groupId);
  const photo = await prisma.photo.findFirst({ where: { id: photoId, groupId } });
  if (!photo) return;
  // Files first: a failure leaves the row, so it can be tried again.
  await removeFiles(photo.file);
  await prisma.photo.deleteMany({ where: { id: photo.id } });
}

/** Remove every file of a purged group. */
export async function removeGroupPhotos(groupId: string): Promise<void> {
  if (isPlausibleGroupId(groupId)) await rm(absolute(groupId), { recursive: true, force: true });
}

/** The group's photos for a snapshot, with small copies of those in the given inspections. Undefined when photos are off. */
export async function snapshotPhotos(groupId: string, latest: ReadonlySet<string>) {
  if (!env().PHOTOS_ENABLED) return undefined;
  const photos = await prisma.photo.findMany({
    where: { groupId },
    orderBy: [{ takenAt: "asc" }, { id: "asc" }],
    include: { answer: { select: { inspectionId: true, questionId: true } } },
  });
  const rows = await Promise.all(
    photos.map(async ({ answer, ...p }): Promise<PhotoRow | null> => {
      const target: PhotoTarget | null = answer
        ? { kind: "answer", id: answer.inspectionId, questionId: answer.questionId }
        : p.inspectionId
          ? { kind: "inspection", id: p.inspectionId }
          : p.eventId
            ? { kind: "event", id: p.eventId }
            : p.queenId
              ? { kind: "queen", id: p.queenId }
              : p.assetId
                ? { kind: "asset", id: p.assetId }
                : null;
      if (!target) return null;
      const small = latest.has(target.id) ? await readFile(absolute(thumbOf(p.file))).catch(() => null) : null;
      return {
        id: p.id,
        target,
        width: p.width,
        height: p.height,
        takenAt: p.takenAt.toISOString(),
        ...(small ? { thumb: `data:image/webp;base64,${small.toString("base64")}` } : {}),
      };
    }),
  );
  const { perRecord, maxBytes } = photoLimits();
  return { perRecord, maxBytes, rows: rows.filter((r) => r !== null) };
}

/** Photos in one export file, at most. Larger groups copy the folder. */
const MAX_EXPORT_BYTES = 100 * MB;

/** A group's photos with their pictures, for its export file. */
export async function exportPhotos(groupId: string) {
  const photos = await prisma.photo.findMany({ where: { groupId }, orderBy: { id: "asc" } });
  if (photos.reduce((sum, p) => sum + p.bytes, 0) > MAX_EXPORT_BYTES) throw new DomainError("BAD_REQUEST", "PHOTOS_EXPORT_LIMIT");
  const rows = await Promise.all(
    photos.map(async ({ inspectionId, answerId, eventId, queenId, assetId, takenAt, file }) => {
      const data = await readFile(absolute(file)).catch(() => null);
      return data && { inspectionId, answerId, eventId, queenId, assetId, takenAt: takenAt.toISOString(), data: data.toString("base64") };
    }),
  );
  return rows.filter((r) => r !== null);
}
