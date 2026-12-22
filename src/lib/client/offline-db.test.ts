import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, it } from "vitest";
import { offlineDb } from "./offline-db";

const draft = (key: string) => ({ key, groupId: "g", updatedAt: "", data: {} });

it("adds to a database of the first version, and goes on using one that a newer app has upgraded", async () => {
  const first = await openDB("beekeep", 1, {
    upgrade(db) {
      db.createObjectStore("snapshots", { keyPath: "group.id" });
      db.createObjectStore("queue", { keyPath: "seq", autoIncrement: true }).createIndex("groupId", "groupId");
      db.createObjectStore("drafts", { keyPath: "key" }).createIndex("groupId", "groupId");
    },
  });
  await first.put("drafts", draft("before"));
  first.close();
  expect(await (await offlineDb()).getAllKeys("drafts")).toEqual(["before"]);
  expect(await (await offlineDb()).getAll("photos")).toEqual([]);

  const newer = await openDB("beekeep", 9, { upgrade: (db) => void db.createObjectStore("later") });
  await (await offlineDb()).put("drafts", draft("after"));
  expect(await newer.getAllKeys("drafts")).toEqual(["after", "before"]);
  newer.close();
});
