import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Submission } from "@/lib/hive/submission";
import { SNAPSHOT_VERSION, type Snapshot } from "@/lib/hive/types";
import type { PhotoTarget } from "@/lib/photos";
import { offlineDb } from "./offline-db";
import { enqueuePhotos, removePhoto, sendPhotos } from "./photos";
import { enqueue, storeSnapshot } from "./sync";

const GROUP = "group-one";
const of = (id: string): PhotoTarget => ({ kind: "inspection", id });
const add = (...ids: string[]) => enqueuePhotos(GROUP, ids.map((id, i) => ({ target: of(id), takenAt: `2026-12-01T00:00:0${i}.000Z`, blob: new Blob(["x"], { type: "image/jpeg" }) })));
const photos = async () => (await (await offlineDb()).getAll("photos")).map((p) => [p.target.id, p.removed ? "removed" : p.sentAt ? "sent" : (p.refused ?? "waiting")]).sort();
const inspection = (clientId: string) => ({ kind: "inspection", groupId: GROUP, actor: {}, input: { clientId } }) as Submission;

/** A server that answers each upload by the record it belongs to. */
function serve(answer: (recordId: string) => Response | Error = () => Response.json({ at: "2026-12-22T00:00:00.000Z" }, { status: 201 })) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    const record = init.method === "DELETE" ? `delete ${url}` : (JSON.parse(headers["X-Photo"]).target.id as string);
    calls.push(record);
    const result = init.method === "DELETE" ? Response.json({ at: "2026-12-22T00:00:00.000Z" }) : answer(record);
    if (result instanceof Error) throw result;
    return result;
  });
  return calls;
}
const refuse = (status: number, code: string) => Response.json({ error: { code } }, { status });

beforeEach(async () => {
  const db = await offlineDb();
  await Promise.all([db.clear("queue"), db.clear("snapshots"), db.clear("drafts"), db.clear("photos")]);
});

describe("photos waiting on the phone", () => {
  it("wait for their record, in the queue or in a draft, and hold back no other", async () => {
    await enqueue([inspection("queued")]);
    await (await offlineDb()).put("drafts", { key: "d", groupId: GROUP, updatedAt: "", data: { inspectionId: "drafted" } });
    await add("queued", "drafted", "stored");
    const calls = serve();
    expect(await sendPhotos()).toEqual({ reached: true, groupIds: [GROUP] });
    expect(calls).toEqual(["stored"]);
    expect(await photos()).toEqual([["drafted", "waiting"], ["queued", "waiting"], ["stored", "sent"]]);
  });

  it("go on past one that is refused or that the server fails on", async () => {
    await add("bad", "broken", "good");
    serve((id) => (id === "bad" ? refuse(400, "PHOTO_INVALID") : id === "broken" ? refuse(500, "INTERNAL_ERROR") : Response.json({ at: "2026-12-22T00:00:00.000Z" })));
    expect((await sendPhotos()).reached).toBe(false);
    expect(await photos()).toEqual([["bad", "PHOTO_INVALID"], ["broken", "waiting"], ["good", "sent"]]);
  });

  it("stay without reception, behind a sign-in page, or while photos are turned off", async () => {
    await add("one");
    for (const answer of [new TypeError("offline"), new Response("<html>", { status: 200 }), refuse(429, "RATE_LIMITED")]) {
      serve(() => answer);
      expect((await sendPhotos()).reached).toBe(false);
      expect(await photos()).toEqual([["one", "waiting"]]);
    }
  });

  it("wait while the change that makes their record may still be in the queue", async () => {
    await enqueue([inspection("another")]);
    await add("queen");
    serve(() => refuse(404, "RECORD_MISSING"));
    await sendPhotos();
    expect(await photos()).toEqual([["queen", "waiting"]]);
    await (await offlineDb()).clear("queue");
    await sendPhotos();
    expect(await photos()).toEqual([["queen", "RECORD_MISSING"]]);
  });

  it("leave the phone only once a newer snapshot is stored", async () => {
    await add("one", "two");
    serve((id) => (id === "one" ? Response.json({ at: "2026-12-22T00:00:00.000Z" }) : new TypeError("offline") as never));
    await sendPhotos();
    const snapshot = (generatedAt: string) => ({ version: SNAPSHOT_VERSION, generatedAt, group: { id: GROUP } }) as Snapshot;
    await storeSnapshot(snapshot("2026-12-21T00:00:00.000Z"));
    expect(await photos()).toHaveLength(2);
    await storeSnapshot(snapshot("2026-12-23T00:00:00.000Z"));
    expect(await photos()).toEqual([["two", "waiting"]]);
  });

  it("are deleted from the server when they were deleted here while on their way", async () => {
    await add("one");
    const calls = serve();
    const { fetch } = globalThis;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") await removePhoto(GROUP, (await (await offlineDb()).getAll("photos"))[0].clientId);
      return fetch(url, init);
    });
    await sendPhotos();
    expect(calls).toEqual(["one", expect.stringMatching(/^delete \/api\/photos\//)]);
  });

  it("are refused by a proxy with a lower limit, and one that is too slow does not stop the rest", async () => {
    await add("large", "slow", "good");
    serve((id) => (id === "large" ? new Response("<html>", { status: 413 }) : id === "slow" ? new DOMException("", "TimeoutError") : Response.json({ at: "2026-12-22T00:00:00.000Z" })));
    expect((await sendPhotos()).reached).toBe(false);
    expect(await photos()).toEqual([["good", "sent"], ["large", "PHOTO_TOO_LARGE"], ["slow", "waiting"]]);
  });

  it("are kept, and not uploaded over and over, while the server has photos turned off", async () => {
    await add("one", "two");
    const calls = serve(() => refuse(403, "PHOTOS_OFF"));
    expect((await sendPhotos()).reached).toBe(true);
    expect(calls).toEqual(["one"]);
    await storeSnapshot({ version: SNAPSHOT_VERSION, generatedAt: "2026-12-21T00:00:00.000Z", group: { id: GROUP } } as Snapshot);
    await sendPhotos();
    expect(calls).toEqual(["one"]);
    expect(await photos()).toEqual([["one", "waiting"], ["two", "waiting"]]);
  });

  it("that were deleted without reception are deleted on the server later, once", async () => {
    serve(() => new TypeError("offline"));
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("offline")));
    await removePhoto(GROUP, "stored-photo");
    expect((await sendPhotos()).reached).toBe(false);
    const calls = serve();
    expect(await sendPhotos()).toEqual({ reached: true, groupIds: [GROUP] });
    await sendPhotos();
    expect(calls).toEqual(["delete /api/photos/stored-photo"]);
    await storeSnapshot({ version: SNAPSHOT_VERSION, generatedAt: "2026-12-23T00:00:00.000Z", group: { id: GROUP } } as Snapshot);
    expect(await photos()).toEqual([]);
  });

  it("make room first: a deletion goes before a new photo", async () => {
    await add("new");
    await removePhoto(GROUP, "old-photo");
    const calls = serve();
    await sendPhotos();
    expect(calls).toEqual(["delete /api/photos/old-photo", "new"]);
  });

  it("go on past one whose connection breaks, and stop when two do", async () => {
    await add("breaks", "good", "third");
    serve((id) => (id === "breaks" ? new TypeError("reset") : Response.json({ at: "2026-12-22T00:00:00.000Z" })));
    expect((await sendPhotos()).reached).toBe(false);
    expect(await photos()).toEqual([["breaks", "waiting"], ["good", "sent"], ["third", "sent"]]);
    await add("fourth", "fifth");
    const calls = serve(() => new TypeError("offline"));
    await sendPhotos();
    expect(calls).toHaveLength(2);
  });
});
