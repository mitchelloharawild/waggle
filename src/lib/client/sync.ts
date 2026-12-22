/**
 * Sending queued changes and fetching snapshots. Runs in pages and in the
 * service worker. Nothing leaves the queue until a snapshot that includes it is
 * stored, so a change never disappears from the screen in between. A refused
 * change stays until someone retries or discards it.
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

/** Add changes to the queue in one step, in order. One already waiting is not added twice; a refused one is replaced. */
export async function enqueue(items: Submission[]): Promise<void> {
  const db = await offlineDb();
  // Strict: on the disk before the form it came from is cleared.
  const tx = db.transaction("queue", "readwrite", { durability: "strict" });
  const known = new Map((await tx.store.getAll()).map((q) => [q.clientId, q]));
  for (const item of items) {
    const before = known.get(item.input.clientId);
    if (before) {
      if (before.refused) await tx.store.put({ ...before, item, refused: null });
      continue;
    }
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
  /** False when something is still waiting: no reception, or the server could not take it yet. */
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

async function replay(items: Submission[]): Promise<ReplayResponse | "unreadable"> {
  const res = await post("/api/offline/replay", { items });
  if (res.status === 413) return "unreadable";
  const body = (await res.json()) as Partial<ReplayResponse> & { error?: string };
  if (res.status === 400 && body.error === "INVALID_BODY") return "unreadable";
  // Anything else, such as a sign-in page of a public network, is not an answer.
  if (!res.ok || !Array.isArray(body.results) || !body.at) throw new Error(`HTTP ${res.status}`);
  return body as ReplayResponse;
}

async function sendAll(): Promise<SendResult> {
  const db = await offlineDb();
  const result: SendResult = { reached: true, sent: 0, refused: 0, groupIds: [] };
  const groups = new Set<string>();
  /** Groups with an item the server cannot take yet. Their later items wait behind it. */
  const held = new Set<string>();
  let size = BATCH;
  for (;;) {
    const batch = (await db.getAll("queue")).filter((q) => !q.sentAt && !q.refused && !held.has(q.groupId)).slice(0, size);
    if (batch.length === 0) break;
    let response: ReplayResponse;
    try {
      const answer = await replay(batch.map((q) => q.item));
      if (answer === "unreadable" && batch.length > 1) {
        // Send fewer at a time until the item at fault is alone.
        size = Math.ceil(batch.length / 2);
        continue;
      }
      response =
        answer === "unreadable"
          ? { at: new Date().toISOString(), results: [{ clientId: batch[0].clientId, status: "refused", reason: "INVALID_ITEM" }] }
          : answer;
    } catch {
      result.reached = false;
      break;
    }
    const tx = db.transaction("queue", "readwrite");
    let settled = 0;
    for (const [i, r] of response.results.entries()) {
      const entry = batch[i];
      if (!entry) break;
      if (r.status === "retry") {
        held.add(entry.groupId);
        result.reached = false;
        break;
      }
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
    if (settled === 0 && response.results[0]?.status !== "retry") {
      result.reached = false;
      break;
    }
  }
  result.groupIds = [...groups];
  return result;
}

/** Send changes without the queue, for a browser that refuses to store them. Throws unless the server has them all. */
export async function sendDirectly(items: Submission[]): Promise<void> {
  const answer = await replay(items);
  const stored = answer !== "unreadable" && answer.results.filter((r) => r.status === "created" || r.status === "duplicate").length;
  if (stored !== items.length) throw new Error("Not stored");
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

/** outdated: the server runs another version of the app than this page. */
export type RefreshResult = "ok" | "offline" | "gone" | "outdated";

/** Fetch a group's snapshot. */
export async function fetchSnapshot(groupId: string): Promise<Snapshot | Exclude<RefreshResult, "ok">> {
  try {
    const res = await post("/api/offline/snapshot", { groupId });
    const body = (await res.json()) as Snapshot & { error?: string };
    if (res.status === 404 && body.error === "GROUP_NOT_FOUND") return "gone";
    if (!res.ok || !body.generatedAt) return "offline";
    return body.version === SNAPSHOT_VERSION ? body : "outdated";
  } catch {
    return "offline";
  }
}

/** Store a snapshot, dropping queued changes it includes. */
export async function storeSnapshot(snapshot: Snapshot): Promise<void> {
  const groupId = snapshot.group.id;
  const db = await offlineDb();
  const tx = db.transaction(["snapshots", "queue", "photos"], "readwrite");
  const stored = await tx.objectStore("snapshots").get(groupId);
  // Two requests may finish out of order.
  if (!stored || stored.version !== SNAPSHOT_VERSION || stored.generatedAt <= snapshot.generatedAt) {
    await tx.objectStore("snapshots").put(snapshot);
    for (const q of await tx.objectStore("queue").index("groupId").getAll(groupId)) {
      if (q.sentAt && q.sentAt < snapshot.generatedAt) await tx.objectStore("queue").delete(q.seq);
    }
    for (const p of await tx.objectStore("photos").index("groupId").getAll(groupId)) {
      if (p.sentAt && p.sentAt < snapshot.generatedAt) await tx.objectStore("photos").delete(p.clientId);
    }
  }
  await tx.done;
}

/** Fetch and store a group's snapshot. */
export async function refreshSnapshot(groupId: string): Promise<RefreshResult> {
  const snapshot = await fetchSnapshot(groupId);
  if (typeof snapshot === "string") return snapshot;
  await storeSnapshot(snapshot);
  return "ok";
}

/** Fetch every stored snapshot of another version again. Throws when one cannot be had, so an update waits for reception. */
export async function renewSnapshots(): Promise<void> {
  for (const { version, group } of await (await offlineDb()).getAll("snapshots")) {
    if (version === SNAPSHOT_VERSION) continue;
    const result = await refreshSnapshot(group.id);
    if (result === "offline" || result === "outdated") throw new Error("The copy on this phone could not be renewed");
  }
}
