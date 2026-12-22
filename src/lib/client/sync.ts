/**
 * Sending queued changes and fetching snapshots. Runs in pages and in the
 * service worker. Nothing leaves the queue until a snapshot that includes it is
 * stored, so a change never disappears from the screen in between.
 */
import type { ReplayResponse, Submission } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION, type Snapshot } from "@/lib/hive/types";
import { offlineDb, type QueueItem } from "./offline-db";

/** Background Sync tag, handled in src/app/sw.ts. */
export const SYNC_TAG = "beekeep-sync";
const CHANNEL = "beekeep-store";
const LOCK = "beekeep-send";
const BATCH = 25;
const TIMEOUT_MS = 30_000;

/** Tell every tab that a group's stored data changed. */
export function announce(groupId: string): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(groupId);
  channel.close();
}

/** Listen for changes made by other tabs and the service worker. */
export function onAnnounce(listener: (groupId: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<string>) => listener(e.data);
  return () => channel.close();
}

/** Add changes to the queue in one step, in order. */
export async function enqueue(items: Submission[]): Promise<void> {
  const db = await offlineDb();
  const tx = db.transaction("queue", "readwrite");
  for (const item of items) {
    const entry: Omit<QueueItem, "seq"> = {
      groupId: item.groupId,
      clientId: item.input.clientId,
      item,
      queuedAt: new Date().toISOString(),
      sentAt: null,
      refused: null,
    };
    await tx.store.add(entry as QueueItem);
  }
  await tx.done;
}

/** Ask the browser to send the queue when reception returns, where it can. */
export async function requestSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const registration = (await navigator.serviceWorker.getRegistration().catch(() => undefined)) as
    | (ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } })
    | undefined;
  await registration?.sync?.register(SYNC_TAG).catch(() => {});
}

export interface SendResult {
  /** False when the server could not be reached. */
  reached: boolean;
  sent: number;
  refused: number;
  groupIds: string[];
}

const post = (url: string, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

async function sendAll(): Promise<SendResult> {
  const db = await offlineDb();
  const result: SendResult = { reached: true, sent: 0, refused: 0, groupIds: [] };
  const groups = new Set<string>();
  for (;;) {
    const batch = (await db.getAll("queue")).filter((q) => !q.sentAt && !q.refused).slice(0, BATCH);
    if (batch.length === 0) break;
    let response: ReplayResponse;
    try {
      const res = await post("/api/offline/replay", { items: batch.map((q) => q.item) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      response = (await res.json()) as ReplayResponse;
    } catch {
      result.reached = false;
      break;
    }
    const tx = db.transaction("queue", "readwrite");
    let settled = 0;
    for (const [i, r] of response.results.entries()) {
      const entry = batch[i];
      if (!entry || r.status === "retry") break;
      // Read again: it may have been discarded while the request was running.
      const current = await tx.store.get(entry.seq);
      settled++;
      if (!current) continue;
      if (r.status === "refused") {
        await tx.store.put({ ...current, refused: r.reason ?? "UNKNOWN" });
        result.refused++;
      } else {
        await tx.store.put({ ...current, sentAt: response.at });
        result.sent++;
      }
      groups.add(entry.groupId);
    }
    await tx.done;
    if (settled < batch.length) {
      result.reached = false;
      break;
    }
  }
  result.groupIds = [...groups];
  return result;
}

let sending: Promise<SendResult> | null = null;

/** Send everything waiting, in order. One run at a time across tabs and the service worker. */
export function sendQueue(): Promise<SendResult> {
  sending ??= (async () => {
    try {
      return navigator.locks ? await navigator.locks.request(LOCK, sendAll) : await sendAll();
    } finally {
      sending = null;
    }
  })();
  return sending;
}

export type RefreshResult = "ok" | "offline" | "gone";

/** Fetch and store a group's snapshot, dropping queued changes it includes. */
export async function refreshSnapshot(groupId: string): Promise<RefreshResult> {
  let snapshot: Snapshot;
  try {
    const res = await post("/api/offline/snapshot", { groupId });
    if (res.status === 404) return "gone";
    if (!res.ok) return "offline";
    snapshot = (await res.json()) as Snapshot;
  } catch {
    return "offline";
  }
  if (snapshot.version !== SNAPSHOT_VERSION) return "offline";
  const db = await offlineDb();
  const tx = db.transaction(["snapshots", "queue"], "readwrite");
  const stored = await tx.objectStore("snapshots").get(groupId);
  // Two requests may finish out of order.
  if (!stored || stored.version !== SNAPSHOT_VERSION || stored.generatedAt <= snapshot.generatedAt) {
    await tx.objectStore("snapshots").put(snapshot);
    for (const q of await tx.objectStore("queue").index("groupId").getAll(groupId)) {
      if (q.sentAt && q.sentAt < snapshot.generatedAt) await tx.objectStore("queue").delete(q.seq);
    }
  }
  await tx.done;
  return "ok";
}
