/**
 * Photos waiting on this phone. They have their own queue and go after the
 * records they belong to, so a photo never holds one back. Runs in pages and in
 * the service worker.
 */
import { nanoid } from "nanoid";
import { PHOTO_SIDE, sameTarget, type PhotoMeta, type PhotoTarget } from "@/lib/photos";
import { offlineDb, type Draft, type PhotoItem } from "./offline-db";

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

/** Take a photo away here, and on the server at the next chance. It may have arrived there without this phone hearing of it. */
export async function removePhoto(groupId: string, id: string): Promise<void> {
  const tx = (await offlineDb()).transaction("photos", "readwrite");
  const none: PhotoTarget = { kind: "inspection", id: "" };
  const before = (await tx.store.get(id)) ?? { clientId: id, groupId, target: none, takenAt: new Date().toISOString() };
  await tx.store.put({ ...before, blob: new Blob(), sentAt: null, refused: null, removed: true });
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

type Answer = { sentAt: string } | { refused: string } | "later" | "off" | "offline";

async function ask(url: string, init: RequestInit): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    // Too slow for this one. A smaller one may still get through.
    return (e as Error).name === "TimeoutError" ? "later" : "offline";
  }
  const body = (await res.json().catch(() => null)) as { at?: string; error?: { code?: string } } | null;
  if (res.ok) return body?.at ? { sentAt: body.at } : "offline";
  // A proxy in front of the server may have a lower limit, and its own page to say so.
  if (res.status === 413) return { refused: "PHOTO_TOO_LARGE" };
  const code = body?.error?.code;
  if (code === "PHOTOS_OFF") return "off";
  return !code || res.status === 429 || res.status >= 500 ? "later" : { refused: code };
}

async function sendAll(): Promise<PhotoResult> {
  const db = await offlineDb();
  const result: PhotoResult = { reached: true, groupIds: [] };
  const groups = new Set<string>();
  /** Groups on a server that takes no photos now. Theirs wait without being sent. */
  const off = new Set((await db.getAll("snapshots")).filter((s) => !s.photos).map((s) => s.group.id));
  const settle = async (clientId: string, answer: { sentAt: string } | { refused: string }, removed: boolean) => {
    const tx = db.transaction("photos", "readwrite");
    const current = await tx.store.get(clientId);
    // Deleted while it was being sent: the deletion is still to go.
    if (current && Boolean(current.removed) === removed) await tx.store.put({ ...current, ...answer });
    await tx.done;
  };
  const waiting = async (removed: boolean) =>
    (await db.getAll("photos")).filter((p) => Boolean(p.removed) === removed && !p.sentAt && !p.refused).sort((a, b) => a.takenAt.localeCompare(b.takenAt));

  /** Failures in a row to reach the server. One may be the fault of a photo, two are not. */
  let unreached = 0;
  const failed = (answer: "later" | "off" | "offline") => {
    result.reached = false;
    unreached = answer === "offline" ? unreached + 1 : 0;
  };

  const sendRemovals = async () => {
    for (const { clientId, groupId } of await waiting(true)) {
      if (unreached >= 2) return;
      const answer = await ask(`/api/photos/${encodeURIComponent(clientId)}`, { method: "DELETE", headers: { "X-Group": groupId } });
      if (typeof answer === "string") {
        failed(answer);
        continue;
      }
      unreached = 0;
      // A refusal means the whole group is gone.
      if ("refused" in answer) await db.delete("photos", clientId);
      else await settle(clientId, answer, true);
      groups.add(groupId);
    }
  };

  // Before the uploads, to make room for them, and after, for those deleted meanwhile.
  await sendRemovals();
  for (const { clientId } of await waiting(false)) {
    if (unreached >= 2) break;
    // Read again for each photo: an upload takes a while.
    const photo = await db.get("photos", clientId);
    if (!photo || photo.removed || photo.sentAt || photo.refused || off.has(photo.groupId)) continue;
    const { groupId, target, takenAt, blob } = photo;
    // Drafts first: a saved one is in the queue before it stops being a draft.
    const drafts = await db.getAllFromIndex("drafts", "groupId", groupId);
    const queue = (await db.getAllFromIndex("queue", "groupId", groupId)).filter((q) => !q.sentAt);
    if (drafts.some((d) => draftOf(d) === target.id) || queue.some((q) => q.clientId === target.id)) continue;
    const meta: PhotoMeta = { clientId, target, takenAt };
    const answer = await ask("/api/photos", {
      method: "POST",
      headers: { "Content-Type": blob.type, "X-Group": groupId, "X-Photo": JSON.stringify(meta) },
      body: blob,
    });
    if (answer === "off") {
      off.add(groupId);
      continue;
    }
    if (typeof answer === "string") {
      failed(answer);
      continue;
    }
    unreached = 0;
    // The change that creates its queen or part may still be waiting.
    if ("refused" in answer && answer.refused === "RECORD_MISSING" && queue.length > 0) continue;
    await settle(clientId, answer, false);
    groups.add(groupId);
  }

  await sendRemovals();
  result.groupIds = [...groups];
  return result;
}

/** The inspection a draft will become. */
export const draftOf = (draft: Draft) => (draft.data as { inspectionId?: string }).inspectionId;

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
