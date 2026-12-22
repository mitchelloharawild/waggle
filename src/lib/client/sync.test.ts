import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Submission, SubmissionResult } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION } from "@/lib/hive/types";
import { offlineDb } from "./offline-db";
import { enqueue, refreshSnapshot, renewSnapshots, sendQueue } from "./sync";

const GROUP = "group-one";
const event = (clientId: string, groupId = GROUP): Submission =>
  ({ kind: "event", groupId, actor: {}, input: { clientId, type: "fed", at: "2026-12-01T00:00:00.000Z", colonyId: "c", data: {} } }) as Submission;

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

  it("adds a change once, and sends a refused one again when it is saved again", async () => {
    await enqueue([event("item-one")]);
    await enqueue([event("item-one"), event("item-two")]);
    expect(await queue()).toEqual([["item-one", false, null], ["item-two", false, null]]);
    serve((ids) => ids.map((clientId) => ({ clientId, status: "refused", reason: "COLONY_ENDED" })) as SubmissionResult[]);
    await sendQueue();
    await enqueue([event("item-one")]);
    expect(await queue()).toEqual([["item-one", false, null], ["item-two", false, "COLONY_ENDED"]]);
  });

  it("holds up only the group whose item the server cannot take", async () => {
    await enqueue([event("item-one"), event("item-two", "group-two"), event("item-three")]);
    const batches: string[][] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const ids = (JSON.parse(String(init.body)).items as Submission[]).map((i) => i.input.clientId);
      batches.push(ids);
      // As the server does, nothing after a failure is tried.
      const results = ids[0] === "item-one" ? [{ clientId: ids[0], status: "retry" }] : ids.map((clientId) => ({ clientId, status: "created" }));
      return Response.json({ at: "2026-12-22T00:00:00.000Z", results });
    });
    expect(await sendQueue()).toMatchObject({ reached: false, sent: 1, groupIds: ["group-two"] });
    expect(batches).toEqual([["item-one", "item-two", "item-three"], ["item-two"]]);
    expect((await queue()).map(([, sent]) => sent)).toEqual([false, true, false]);
  });

  it.each([
    ["an error", () => new Response("Internal Server Error", { status: 500 })],
    ["too many requests", () => Response.json({ error: "RATE_LIMITED" }, { status: 429 })],
    ["the sign-in page of a public network", () => new Response("<html>Sign in</html>", { status: 200 })],
    ["another service's answer", () => Response.json({ ok: true })],
  ])("keeps everything when it gets %s", async (_, answer) => {
    await enqueue([event("item-one"), event("item-two")]);
    vi.stubGlobal("fetch", async () => answer());
    expect(await sendQueue()).toMatchObject({ reached: false, sent: 0, refused: 0 });
    expect(await refreshSnapshot(GROUP)).toBe("offline");
    expect(await queue()).toEqual([["item-one", false, null], ["item-two", false, null]]);
  });

  it("finds the one item that makes a request unreadable, and sends the others", async () => {
    await enqueue(["item-one", "item-two", "item-bad", "item-four"].map((id) => event(id)));
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const ids = (JSON.parse(String(init.body)).items as Submission[]).map((i) => i.input.clientId);
      if (ids.includes("item-bad")) return new Response("", { status: 413 });
      return Response.json({ at: "2026-12-22T00:00:00.000Z", results: ids.map((clientId) => ({ clientId, status: "created" })) });
    });
    expect(await sendQueue()).toMatchObject({ reached: true, sent: 3, refused: 1 });
    expect(await queue()).toEqual([
      ["item-one", true, null],
      ["item-two", true, null],
      ["item-bad", false, "INVALID_ITEM"],
      ["item-four", true, null],
    ]);
  });

  it("does not take a missing address for a deleted group", async () => {
    vi.stubGlobal("fetch", async () => new Response("Not here", { status: 404 }));
    expect(await refreshSnapshot(GROUP)).toBe("offline");
    vi.stubGlobal("fetch", async () => Response.json({ error: "GROUP_NOT_FOUND" }, { status: 404 }));
    expect(await refreshSnapshot(GROUP)).toBe("gone");
  });
});

describe("an update that changes the snapshot", () => {
  const old = { version: SNAPSHOT_VERSION - 1, generatedAt: "2026-12-01T00:00:00.000Z", group: { id: GROUP } };
  const stored = async () => (await (await offlineDb()).get("snapshots", GROUP))?.version;

  it("waits for reception, and keeps what is waiting to be sent", async () => {
    await (await offlineDb()).put("snapshots", old as never);
    await enqueue([event("item-one")]);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    await expect(renewSnapshots()).rejects.toThrow();
    expect(await stored()).toBe(SNAPSHOT_VERSION - 1);
    serve(() => []);
    await renewSnapshots();
    expect(await stored()).toBe(SNAPSHOT_VERSION);
    expect(await queue()).toEqual([["item-one", false, null]]);
  });

  it("leaves the stored copy alone when the server runs another version", async () => {
    serve(() => []);
    await refreshSnapshot(GROUP);
    vi.stubGlobal("fetch", async () => Response.json({ ...old, version: SNAPSHOT_VERSION + 1 }));
    expect(await refreshSnapshot(GROUP)).toBe("outdated");
    expect(await stored()).toBe(SNAPSHOT_VERSION);
  });
});
