import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import type { Submission } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION } from "@/lib/hive/types";
import { hiveStore } from "./hive-store";
import { offlineDb } from "./offline-db";

afterEach(() => vi.unstubAllGlobals());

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

it("stays offline when reception is lost while a sync is finishing", async () => {
  const phone = { onLine: true };
  vi.stubGlobal("navigator", phone);
  vi.stubGlobal("fetch", async () => {
    phone.onLine = false;
    return Response.json({ version: SNAPSHOT_VERSION, generatedAt: "2026-12-22T00:00:00.000Z", group: { id: "h" }, hive: {}, inspections: {}, answers: {} });
  });
  const store = hiveStore("h");
  await store.sync();
  expect(store.getView()).toMatchObject({ status: "ready", online: false });
});

const EMPTY = { hive: {}, inspections: {}, answers: {}, sites: [], types: [], questions: [] };
const fed = (groupId: string, clientId: string) =>
  ({ kind: "event", groupId, actor: {}, input: { clientId, type: "fed", at: "2026-12-01T00:00:00.000Z", colonyId: "c", data: {} } }) as Submission;

it("works online and says so when a change is stored nowhere, in a browser that refuses storage", async () => {
  const db = await offlineDb();
  const refuse = () => {
    throw new DOMException("No room", "QuotaExceededError");
  };
  const spies = [vi.spyOn(db, "transaction").mockImplementation(refuse), vi.spyOn(db, "get").mockImplementation(refuse), vi.spyOn(db, "getAll").mockImplementation(refuse)];
  const sent: string[] = [];
  let reception = true;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!reception) throw new TypeError("offline");
    if (url.endsWith("/snapshot")) return Response.json({ version: SNAPSHOT_VERSION, generatedAt: "2026-12-22T00:00:00.000Z", group: { id: "full" }, ...EMPTY });
    const ids = (JSON.parse(String(init.body)).items as Submission[]).map((i) => i.input.clientId);
    sent.push(...ids);
    return Response.json({ at: "2026-12-22T00:00:00.000Z", results: ids.map((clientId) => ({ clientId, status: "created" })) });
  });
  const store = hiveStore("full");
  await store.sync();
  expect(store.getView().status).toBe("ready");
  await store.submit([fed("full", "item-direct")]);
  expect(sent).toEqual(["item-direct"]);
  reception = false;
  await expect(store.submit([fed("full", "item-lost")])).rejects.toThrow();
  spies.forEach((s) => s.mockRestore());
});

it("keeps a refused change until it is discarded, and does not discard one that is waiting", async () => {
  vi.stubGlobal("fetch", async (url: string) =>
    url.endsWith("/snapshot")
      ? Response.json({ version: SNAPSHOT_VERSION, generatedAt: "2026-12-22T00:00:00.000Z", group: { id: "kept" }, ...EMPTY })
      : Response.json({ at: "2026-12-22T00:00:00.000Z", results: [{ clientId: "item-kept", status: "refused", reason: "COLONY_ENDED" }] }),
  );
  const store = hiveStore("kept");
  await store.submit([fed("kept", "item-kept")]);
  await vi.waitFor(() => expect(store.getView().refused).toHaveLength(1));
  await store.sync();
  const [{ seq }] = store.getView().refused;
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("offline");
  });
  await store.retry(seq);
  expect(store.getView()).toMatchObject({ refused: [], waiting: [{ clientId: "item-kept" }] });
  await store.discard(seq);
  expect(store.getView().waiting).toHaveLength(1);
});
