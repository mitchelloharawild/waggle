/**
 * Photos waiting on this phone. They have their own queue and go after the
 * records they belong to, so a photo never holds one back. Runs in pages and in
 * the service worker.
 */
import { nanoid } from "nanoid";
import { PHOTO_SIDE, sameTarget, type PhotoMeta, type PhotoTarget } from "@/lib/photos";
import { offlineDb, type PhotoItem } from "./offline-db";

const LOCK = "beekeep-photos";
const TIMEOUT_MS = 120_000;
/** JPEG qualities to try until the picture fits. */
const QUALITIES = [0.82, 0.6, 0.4];

/** Draw a chosen picture again, smaller. Its location and other details stay behind. Throws PHOTO_INVALID or PHOTO_TOO_LARGE. */
export async function shrinkPhoto(file: Blob, maxBytes: number): Promise<Blob> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("PHOTO_INVALID");
  });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  for (const quality of QUALITIES) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("PHOTO_INVALID");
    if (blob.size <= maxBytes) return blob;
  }
  throw new Error("PHOTO_TOO_LARGE");
}

/** Add photos to the queue. */
export async function enqueuePhotos(groupId: string, photos: { target: PhotoTarget; takenAt: string; blob: Blob }[]): Promise<void> {
  const tx = (await offlineDb()).transaction("photos", "readwrite", { durability: "strict" });
  for (const photo of photos) await tx.store.add({ ...photo, clientId: nanoid(), groupId, sentAt: null, refused: null });
  await tx.done;
}

/** Drop the waiting photos of records that will never be sent. */
export async function dropPhotosOf(groupId: string, recordIds: string[]): Promise<void> {
  const tx = (await offlineDb()).transaction("photos", "readwrite");
  for (const p of await tx.store.index("groupId").getAll(groupId)) {
    if (!p.sentAt && recordIds.includes(p.target.id)) await tx.store.delete(p.clientId);
  }
  await tx.done;
}

/** Delete a photo from the server. Throws unless it is gone. */
export async function deleteFromServer(groupId: string, photoId: string): Promise<void> {
  const res = await fetch(`/api/photos/${encodeURIComponent(photoId)}`, {
    method: "DELETE",
    headers: { "X-Group": groupId },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status !== 204) throw new Error(`HTTP ${res.status}`);
}

/** Fetch a stored picture. */
export async function fetchPhoto(groupId: string, photoId: string, thumb: boolean): Promise<Blob> {
  const res = await fetch(`/api/photos/${encodeURIComponent(photoId)}${thumb ? "?thumb" : ""}`, {
    headers: { "X-Group": groupId },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok || res.headers.get("content-type") !== "image/webp") throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export interface PhotoResult {
  /** False when something is still to be sent. */
  reached: boolean;
  /** Groups with a photo that was sent or refused. */
  groupIds: string[];
}

type Answer = { sentAt: string } | { refused: string } | "later" | "offline";

async function upload({ clientId, groupId, target, takenAt, blob }: PhotoItem): Promise<Answer> {
  const meta: PhotoMeta = { clientId, target, takenAt };
  try {
    const res = await fetch("/api/photos", {
      method: "POST",
      headers: { "Content-Type": blob.type, "X-Group": groupId, "X-Photo": JSON.stringify(meta) },
      body: blob,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json()) as { at?: string; error?: { code?: string } };
    if (res.ok && body.at) return { sentAt: body.at };
    const code = body.error?.code;
    // Turned off for now, too many requests, or a fault of the server: not the photo's fault.
    if (!code || code === "PHOTOS_OFF" || res.status === 429 || res.status >= 500) return "later";
    return { refused: code };
  } catch {
    return "offline";
  }
}

async function sendAll(): Promise<PhotoResult> {
  const db = await offlineDb();
  const result: PhotoResult = { reached: true, groupIds: [] };
  const groups = new Set<string>();
  const waiting = (await db.getAll("photos")).filter((p) => !p.sentAt && !p.refused);
  for (const { clientId } of waiting.sort((a, b) => a.takenAt.localeCompare(b.takenAt))) {
    // Read again for each photo: an upload takes a while.
    const photo = await db.get("photos", clientId);
    if (!photo || photo.sentAt || photo.refused) continue;
    const queue = (await db.getAllFromIndex("queue", "groupId", photo.groupId)).filter((q) => !q.sentAt);
    const drafts = await db.getAllFromIndex("drafts", "groupId", photo.groupId);
    if (queue.some((q) => q.clientId === photo.target.id)) continue;
    if (drafts.some((d) => (d.data as { inspectionId?: string }).inspectionId === photo.target.id)) continue;
    const answer = await upload(photo);
    if (answer === "later" || answer === "offline") {
      result.reached = false;
      if (answer === "offline") break;
      continue;
    }
    // The change that creates its queen or part may still be waiting.
    if ("refused" in answer && answer.refused === "RECORD_MISSING" && queue.length > 0) continue;
    const tx = db.transaction("photos", "readwrite");
    const current = await tx.store.get(clientId);
    if (current) await tx.store.put({ ...current, ...answer });
    await tx.done;
    // Deleted while it was being sent.
    if (!current && "sentAt" in answer) await deleteFromServer(photo.groupId, clientId).catch(() => {});
    groups.add(photo.groupId);
  }
  result.groupIds = [...groups];
  return result;
}

let sending: Promise<PhotoResult> | null = null;

/** Send every photo whose record has arrived. One run at a time across tabs and the service worker. */
export function sendPhotos(): Promise<PhotoResult> {
  sending ??= (async () => {
    try {
      return navigator.locks ? await navigator.locks.request(LOCK, sendAll) : await sendAll();
    } finally {
      sending = null;
    }
  })();
  return sending;
}

/** The waiting photos of one record. */
export const photosOf = (photos: PhotoItem[], target: PhotoTarget) => photos.filter((p) => sameTarget(p.target, target));
