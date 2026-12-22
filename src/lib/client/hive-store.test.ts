import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { SNAPSHOT_VERSION } from "@/lib/hive/types";
import { hiveStore } from "./hive-store";

it("fetches again after a run that began before a change", async () => {
  let name = "Before";
  let release = () => {};
  const started = new Promise<void>((resolve) => (release = resolve));
  let calls = 0;
  vi.stubGlobal("fetch", async () => {
    const body = { version: SNAPSHOT_VERSION, generatedAt: `2026-12-22T00:00:0${++calls}.000Z`, group: { id: "g", name }, hive: {}, inspections: {}, answers: {} };
    if (calls === 1) await started;
    return Response.json(body);
  });
  const store = hiveStore("g");
  const running = store.sync();
  await vi.waitFor(() => expect(calls).toBe(1));
  name = "After";
  const refreshed = store.refresh();
  release();
  await Promise.all([running, refreshed]);
  expect(store.getView().data?.group.name).toBe("After");
});
