/** The phone's IndexedDB, shared by the pages and the service worker. */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Submission } from "@/lib/hive/submission";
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

interface OfflineDB extends DBSchema {
  snapshots: { key: string; value: Snapshot };
  queue: { key: number; value: QueueItem; indexes: { groupId: string } };
  drafts: { key: string; value: Draft; indexes: { groupId: string } };
}

let opened: Promise<IDBPDatabase<OfflineDB>> | null = null;

/** Open the database, once per page. */
export function offlineDb(): Promise<IDBPDatabase<OfflineDB>> {
  opened ??= openDB<OfflineDB>("beekeep", 1, {
    upgrade(db) {
      db.createObjectStore("snapshots", { keyPath: "group.id" });
      db.createObjectStore("queue", { keyPath: "seq", autoIncrement: true }).createIndex("groupId", "groupId");
      db.createObjectStore("drafts", { keyPath: "key" }).createIndex("groupId", "groupId");
    },
    // A newer version of the app needs the database: let go of it.
    blocking() {
      void opened?.then((db) => db.close());
      opened = null;
    },
    terminated() {
      opened = null;
    },
  }).catch((e) => {
    opened = null;
    throw e;
  });
  return opened;
}
