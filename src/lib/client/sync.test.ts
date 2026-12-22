import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Submission, SubmissionResult } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION } from "@/lib/hive/types";
import { offlineDb } from "./offline-db";
import { enqueue, refreshSnapshot, sendQueue } from "./sync";

const GROUP = "group-one";
const event = (clientId: string): Submission =>
  ({ kind: "event", groupId: GROUP, actor: {}, input: { clientId, type: "fed", at: "2026-12-01T00:00:00.000Z", colonyId: "c", data: {} } }) as Submission;

/** A server that answers the queue with `results` and snapshots with `generatedAt`. */
function serve(results: (ids: string[]) => SubmissionResult[], generatedAt = "2026-12-22T00:00:10.000Z") {
  const batches: string[][] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/snapshot")) return Response.json({ version: SNAPSHOT_VERSION, generatedAt, group: { id: GROUP } });
    const ids = (JSON.parse(String(init.body)).items as Submission[]).map((i) => i.input.clientId);
    batches.push(ids);
    return Response.json({ at: "2026-12-22T00:00:00.000Z", results: results(ids) });
  });
  return batches;
}
const queue = async () => (await (await offlineDb()).getAll("queue")).map((q) => [q.clientId, Boolean(q.sentAt), q.refused]);

beforeEach(async () => {
  const db = await offlineDb();
  await Promise.all([db.clear("queue"), db.clear("snapshots")]);
});

describe("the queue on the phone", () => {
  it("sends in the order recorded and drops items only once a newer snapshot is stored", async () => {
    await enqueue([event("item-one"), event("item-two")]);
    const batches = serve((ids) => ids.map((clientId) => ({ clientId, status: "created" })) as SubmissionResult[]);
    expect(await sendQueue()).toMatchObject({ reached: true, sent: 2, groupIds: [GROUP] });
    expect(batches).toEqual([["item-one", "item-two"]]);
    expect(await queue()).toEqual([["item-one", true, null], ["item-two", true, null]]);
    expect(await refreshSnapshot(GROUP)).toBe("ok");
    expect(await queue()).toEqual([]);
  });

  it("keeps items when the snapshot was built before they arrived", async () => {
    await enqueue([event("item-one")]);
    serve((ids) => ids.map((clientId) => ({ clientId, status: "created" })) as SubmissionResult[], "2026-12-21T23:59:59.000Z");
    await sendQueue();
    await refreshSnapshot(GROUP);
    expect(await queue()).toEqual([["item-one", true, null]]);
  });

  it("keeps a refused item with its reason and carries on", async () => {
    await enqueue([event("item-one"), event("item-two")]);
    serve((ids) => [{ clientId: ids[0], status: "refused", reason: "COLONY_ENDED" }, { clientId: ids[1], status: "created" }] as SubmissionResult[]);
    expect(await sendQueue()).toMatchObject({ sent: 1, refused: 1 });
    await refreshSnapshot(GROUP);
    expect(await queue()).toEqual([["item-one", false, "COLONY_ENDED"]]);
  });

  it("stops at an item the server cannot take yet, so later ones stay behind it", async () => {
    await enqueue([event("item-one"), event("item-two"), event("item-three")]);
    serve((ids) => ids.map((clientId, i) => ({ clientId, status: i === 1 ? "retry" : "created" })) as SubmissionResult[]);
    expect(await sendQueue()).toMatchObject({ reached: false, sent: 1 });
    expect((await queue()).map(([, sent]) => sent)).toEqual([true, false, false]);
  });

  it("loses nothing when the server is out of reach", async () => {
    await enqueue([event("item-one")]);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    expect(await sendQueue()).toMatchObject({ reached: false, sent: 0 });
    expect(await refreshSnapshot(GROUP)).toBe("offline");
    expect(await queue()).toEqual([["item-one", false, null]]);
  });
});
