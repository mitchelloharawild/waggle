/** The phone's IndexedDB, shared by the pages and the service worker. */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Submission } from "@/lib/hive/submission";
import type { PhotoTarget } from "@/lib/photos";
import type { Snapshot } from "@/lib/hive/types";

/** One change waiting to be sent, or refused by the server. */
export interface QueueItem {
  /** Order of recording, and the key. */
  seq: number;
  groupId: string;
  clientId: string;
  item: Submission;
  queuedAt: string;
  /** Server time it was accepted. Kept until a newer snapshot includes it. */
  sentAt: string | null;
  /** Why the server refused it. Kept until someone retries or discards it. */
  refused: string | null;
}

export interface Draft<T = unknown> {
  key: string;
  groupId: string;
  updatedAt: string;
  data: T;
}

/** One photo waiting to be sent, or refused by the server. */
export interface PhotoItem {
  clientId: string;
  groupId: string;
  target: PhotoTarget;
  takenAt: string;
  blob: Blob;
  /** Server time it was stored. Kept until a newer snapshot lists it. */
  sentAt: string | null;
  refused: string | null;
  /** Deleted here, and still to be deleted on the server. `sentAt` is then when that was done. */
  removed?: true;
}

interface OfflineDB extends DBSchema {
  snapshots: { key: string; value: Snapshot };
  queue: { key: number; value: QueueItem; indexes: { groupId: string } };
  drafts: { key: string; value: Draft; indexes: { groupId: string } };
  photos: { key: string; value: PhotoItem; indexes: { groupId: string } };
}

let opened: Promise<IDBPDatabase<OfflineDB>> | null = null;

const callbacks = {
  // A newer version of the app needs the database: let go of it.
  blocking() {
    void opened?.then((db) => db.close());
    opened = null;
  },
  terminated() {
    opened = null;
  },
};

/** Open the database, once per page. Later versions only add stores, so this one can go on using a newer database. */
export function offlineDb(): Promise<IDBPDatabase<OfflineDB>> {
  opened ??= openDB<OfflineDB>("beekeep", 2, {
    upgrade(db, before) {
      if (before < 1) {
        db.createObjectStore("snapshots", { keyPath: "group.id" });
        db.createObjectStore("queue", { keyPath: "seq", autoIncrement: true }).createIndex("groupId", "groupId");
        db.createObjectStore("drafts", { keyPath: "key" }).createIndex("groupId", "groupId");
      }
      if (before < 2) db.createObjectStore("photos", { keyPath: "clientId" }).createIndex("groupId", "groupId");
    },
    ...callbacks,
  })
    .catch((e) => {
      if ((e as DOMException).name !== "VersionError") throw e;
      return openDB<OfflineDB>("beekeep", undefined, callbacks);
    })
    .catch((e) => {
      opened = null;
      throw e;
    });
  return opened;
}
