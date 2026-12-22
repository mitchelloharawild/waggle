"use client";

/**
 * What every screen reads: the stored snapshot of one group with the changes
 * still waiting on this phone applied. The same with and without reception.
 */
import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { applyPending } from "@/lib/hive/pending";
import type { Submission } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION, type Snapshot } from "@/lib/hive/types";
import { offlineDb, type QueueItem } from "./offline-db";
import { announce, enqueue, onAnnounce, refreshSnapshot, requestSync, sendQueue } from "./sync";

export interface HiveView {
  /** loading: reading this phone. missing: nothing stored and the server is out of reach. gone: no such group. */
  status: "loading" | "ready" | "missing" | "gone";
  /** The snapshot with waiting changes applied. */
  data: Snapshot | null;
  /** Changes not yet sent. */
  waiting: QueueItem[];
  /** Changes the server refused. */
  refused: QueueItem[];
  /** Whether the server answered last time. */
  online: boolean;
}

const LOADING: HiveView = { status: "loading", data: null, waiting: [], refused: [], online: true };
const REFRESH_MS = 60_000;

/** One group's data, shared by every component on the page. */
export class HiveStore {
  private view = LOADING;
  private base: Snapshot | null = null;
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;

  constructor(readonly groupId: string) {}

  getView = () => this.view;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Read this phone's copy again. */
  async load(change: Partial<Pick<HiveView, "online" | "status">> = {}): Promise<void> {
    const db = await offlineDb();
    const [stored, queue] = await Promise.all([db.get("snapshots", this.groupId), db.getAllFromIndex("queue", "groupId", this.groupId)]);
    this.base = stored?.version === SNAPSHOT_VERSION ? stored : null;
    const active = queue.filter((q) => !q.refused);
    this.view = {
      status: this.base ? "ready" : (change.status ?? this.view.status),
      data: this.base && applyPending(this.base, active.map((q) => q.item)),
      waiting: active.filter((q) => !q.sentAt),
      refused: queue.filter((q) => q.refused),
      online: change.online ?? this.view.online,
    };
    if (change.status === "gone") this.view = { ...this.view, status: "gone" };
    for (const l of this.listeners) l();
  }

  /** Send what is waiting, then fetch the latest snapshot. */
  sync(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Fetch a snapshot that surely holds a change just made on the server. A run already going may be older. */
  async refresh(): Promise<void> {
    await this.running?.catch(() => {});
    await this.sync();
  }

  private async run() {
    const sent = await sendQueue();
    if (sent.groupIds.length) await this.load();
    const result = await refreshSnapshot(this.groupId);
    await this.load({
      online: result !== "offline" && navigator.onLine !== false,
      status: result === "gone" ? "gone" : result === "offline" && !this.base ? "missing" : undefined,
    });
    announce(this.groupId);
  }

  /** Save changes. They show at once and are sent when there is reception. */
  async submit(items: Submission[]): Promise<void> {
    await enqueue(items);
    await this.load();
    announce(this.groupId);
    void requestSync();
    // A run that is already going may have read the queue before these were added.
    void (this.running ?? Promise.resolve()).then(() => this.sync()).catch(() => {});
  }

  /** Try a refused change again, optionally corrected. */
  async retry(seq: number, item?: Submission): Promise<void> {
    const db = await offlineDb();
    const entry = await db.get("queue", seq);
    if (!entry) return;
    await db.put("queue", { ...entry, item: item ?? entry.item, refused: null });
    await this.load();
    await this.sync();
  }

  /** Throw away a refused change. */
  async discard(seq: number): Promise<void> {
    await (await offlineDb()).delete("queue", seq);
    await this.load();
    announce(this.groupId);
  }
}

const stores = new Map<string, HiveStore>();

/** The store of a group, created on first use. Browser only. */
export function hiveStore(groupId: string): HiveStore {
  let store = stores.get(groupId);
  if (!store) stores.set(groupId, (store = new HiveStore(groupId)));
  return store;
}

/** Keep a group's store fresh while a page shows it. */
export function useHiveStore(groupId: string): HiveView {
  const store = hiveStore(groupId);
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === "visible") store.sync().catch(() => {});
    };
    void store
      .load()
      .catch(() => {})
      .then(sync);
    const timer = setInterval(sync, REFRESH_MS);
    const stop = onAnnounce((id) => {
      if (id === groupId) void store.load().catch(() => {});
    });
    const lost = () => void store.load({ online: false }).catch(() => {});
    window.addEventListener("online", sync);
    window.addEventListener("offline", lost);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      stop();
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", lost);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [store, groupId]);
  return useSyncExternalStore(store.subscribe, store.getView, () => LOADING);
}

export interface HiveContextValue extends HiveView {
  data: Snapshot;
  store: HiveStore;
}

export const HiveContext = createContext<HiveContextValue | null>(null);

/** The current group's data and its store. Inside a group screen only. */
export function useHive(): HiveContextValue {
  const value = useContext(HiveContext);
  if (!value) throw new Error("useHive() needs a group screen around it");
  return value;
}
