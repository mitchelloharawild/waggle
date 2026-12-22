"use client";

/**
 * What every screen reads: the stored snapshot of one group with the changes
 * still waiting on this phone applied. The same with and without reception.
 */
import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { CHANGED } from "@/components/app/navigation";
import { applyPending } from "@/lib/hive/pending";
import type { Submission } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION, type Snapshot } from "@/lib/hive/types";
import type { PhotoTarget } from "@/lib/photos";
import { offlineDb, type PhotoItem, type QueueItem } from "./offline-db";
import { deleteFromServer, dropPhotosOf, enqueuePhotos, sendPhotos } from "./photos";
import { announce, enqueue, fetchSnapshot, onAnnounce, requestSync, sendDirectly, sendQueue, storeSnapshot } from "./sync";

export interface HiveView {
  /** loading: reading this phone. missing: nothing stored and the server is out of reach. gone: no such group. */
  status: "loading" | "ready" | "missing" | "gone";
  /** The snapshot with waiting changes applied. */
  data: Snapshot | null;
  /** Changes not yet sent. */
  waiting: QueueItem[];
  /** Changes the server refused. */
  refused: QueueItem[];
  /** Photos on this phone that the snapshot does not list yet, refused ones included. */
  photos: PhotoItem[];
  /** Whether the server answered last time. */
  online: boolean;
}

const LOADING: HiveView = { status: "loading", data: null, waiting: [], refused: [], photos: [], online: true };
const REFRESH_MS = 60_000;

/** One group's data, shared by every component on the page. */
export class HiveStore {
  private view = LOADING;
  private base: Snapshot | null = null;
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  /** The latest snapshot, when the browser would not store it. */
  private unstored: Snapshot | null = null;
  private outdated = false;

  constructor(readonly groupId: string) {}

  getView = () => this.view;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Read this phone's copy again. Never throws: a browser that refuses storage leaves the copy in memory. */
  async load(change: Partial<Pick<HiveView, "online" | "status">> = {}): Promise<void> {
    const [stored, queue, photos] = await offlineDb()
      .then((db) => Promise.all([db.get("snapshots", this.groupId), db.getAllFromIndex("queue", "groupId", this.groupId), db.getAllFromIndex("photos", "groupId", this.groupId)]))
      .catch((): [undefined, QueueItem[], PhotoItem[]] => [undefined, [], []]);
    if (stored && stored.version !== SNAPSHOT_VERSION && this.base) this.reloadOnMove();
    else this.base = stored?.version === SNAPSHOT_VERSION ? stored : null;
    if (this.unstored && (!this.base || this.base.generatedAt < this.unstored.generatedAt)) this.base = this.unstored;
    const { base } = this;
    const active = queue.filter((q) => !q.refused && !(base && q.sentAt && q.sentAt < base.generatedAt));
    this.view = {
      status: base ? "ready" : (change.status ?? this.view.status),
      data: base && applyPending(base, active.map((q) => q.item)),
      waiting: active.filter((q) => !q.sentAt),
      refused: queue.filter((q) => q.refused),
      photos,
      online: change.online ?? this.view.online,
    };
    if (change.status === "gone") this.view = { ...this.view, status: "gone" };
    for (const l of this.listeners) l();
  }

  /** The stored copy is for a newer version of the app: keep the one in memory, and load that version at the next screen. */
  private reloadOnMove() {
    if (this.outdated) return;
    this.outdated = true;
    for (const event of [CHANGED, "popstate"]) window.addEventListener(event, () => window.location.reload(), { once: true });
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
    const sent = await sendQueue().catch(() => null);
    if (sent?.groupIds.length) await this.load();
    const fetched = await fetchSnapshot(this.groupId);
    if (typeof fetched === "object") {
      this.unstored = await storeSnapshot(fetched).then(
        () => null,
        () => fetched,
      );
    }
    if (fetched === "outdated") void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    await this.load({
      online: fetched !== "offline" && navigator.onLine !== false,
      status: fetched === "gone" ? "gone" : typeof fetched === "string" && !this.base ? "missing" : undefined,
    });
    announce(this.groupId);
    // Not waited for: records come first, and an upload takes a while.
    void sendPhotos()
      .then((photos) => (photos.groupIds.includes(this.groupId) ? this.refresh() : undefined))
      .catch(() => {});
  }

  /** Add photos to a record. Throws when this browser will not store them. */
  async addPhotos(photos: { target: PhotoTarget; takenAt: string; blob: Blob }[]): Promise<void> {
    await enqueuePhotos(this.groupId, photos);
    await this.load();
    announce(this.groupId);
    void requestSync();
    void this.refresh().catch(() => {});
  }

  /** Delete a photo here and on the server. Throws without reception, unless it was never sent. */
  async deletePhoto(id: string): Promise<void> {
    const db = await offlineDb();
    const local = await db.get("photos", id);
    if (!local || local.sentAt) await deleteFromServer(this.groupId, id);
    await db.delete("photos", id);
    await this.load();
    announce(this.groupId);
    if (!local || local.sentAt) await this.refresh();
  }

  /** Try a refused photo again. */
  async retryPhoto(id: string): Promise<void> {
    const tx = (await offlineDb()).transaction("photos", "readwrite");
    const photo = await tx.store.get(id);
    if (photo) await tx.store.put({ ...photo, refused: null });
    await tx.done;
    await this.load();
    await this.refresh();
  }

  /** Save changes. They show at once and are sent when there is reception. Throws when they are stored nowhere. */
  async submit(items: Submission[]): Promise<void> {
    try {
      await enqueue(items);
    } catch {
      await sendQueue().catch(() => {});
      await sendDirectly(items);
      return this.refresh();
    }
    await this.load();
    announce(this.groupId);
    void requestSync();
    void this.refresh().catch(() => {});
  }

  /** Try a refused change again. */
  async retry(seq: number): Promise<void> {
    const tx = (await offlineDb()).transaction("queue", "readwrite");
    const entry = await tx.store.get(seq);
    if (entry?.refused) await tx.store.put({ ...entry, refused: null });
    await tx.done;
    await this.load();
    announce(this.groupId);
    await this.refresh();
  }

  /** Throw away a refused change. */
  async discard(seq: number): Promise<void> {
    const tx = (await offlineDb()).transaction("queue", "readwrite");
    const entry = await tx.store.get(seq);
    if (entry?.refused) await tx.store.delete(seq);
    await tx.done;
    if (entry?.refused) await dropPhotosOf(this.groupId, [entry.clientId]);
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
    void store.load().then(sync);
    const timer = setInterval(sync, REFRESH_MS);
    const stop = onAnnounce((id) => {
      if (id === groupId) void store.load();
    });
    // A run that is failing for want of reception would not try again by itself.
    const back = () => void store.refresh().catch(() => {});
    const lost = () => void store.load({ online: false });
    window.addEventListener("online", back);
    window.addEventListener("offline", lost);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      stop();
      window.removeEventListener("online", back);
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
