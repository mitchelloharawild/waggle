import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/test/db";
import { resetEnvCache } from "@/lib/env";
import type { PhotoTarget } from "@/lib/photos";

const { createDemoGroup } = await import("../../../prisma/demo");
const { purgeDeletedGroups } = await import("@/lib/integrations/cron");
const { addPhoto, deletePhoto, readPhoto } = await import("./photos");
const { exportGroup, importGroup } = await import("./portability");
const { buildSnapshot } = await import("./snapshot");
const { POST } = await import("@/app/api/photos/route");
const { GET } = await import("@/app/api/photos/[photoId]/route");

const dir = path.join(os.tmpdir(), `beekeep-photos-${process.pid}-${Date.now()}`);
let demo: Awaited<ReturnType<typeof createDemoGroup>>;
let inspection: string;
let located: Buffer;
let n = 0;
const meta = (target: PhotoTarget) => ({ clientId: `photo-id-${++n}`, target, takenAt: "2026-12-20T00:00:00.000Z" });
const set = (over: Record<string, string>) => {
  Object.assign(process.env, { PHOTOS_ENABLED: "true", PHOTOS_DIR: dir, PHOTOS_PER_RECORD: "6", PHOTO_MAX_MB: "2", PHOTOS_GROUP_MB: "500", ...over });
  resetEnvCache();
};
const files = (groupId: string) => (existsSync(path.join(dir, groupId)) ? readdirSync(path.join(dir, groupId)) : []);

beforeAll(async () => {
  set({});
  demo = await createDemoGroup();
  inspection = Object.values((await buildSnapshot(demo.groupId)).inspections)[0].id;
  located = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: "#c80" } })
    .withExif({ IFD0: { Copyright: "SECRETNAME" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "42/1 52/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "147/1 19/1 0/1" } })
    .jpeg()
    .toBuffer();
}, 60_000);
beforeEach(() => set({}));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("photos on the server", () => {
  it("keeps no location in the stored file or the download", async () => {
    expect((await sharp(located).metadata()).exif?.length).toBeGreaterThan(50);
    const { photo } = await addPhoto(demo.groupId, meta({ kind: "inspection", id: inspection }), located);
    expect(photo).toMatchObject({ width: 1600, height: 1200, inspectionId: inspection });
    for (const bytes of [readFileSync(path.join(dir, photo.file)), await readPhoto(demo.groupId, photo.id, false), await readPhoto(demo.groupId, photo.id, true)]) {
      const { exif, xmp, iptc, format } = await sharp(bytes).metadata();
      expect({ exif, xmp, iptc, format }).toEqual({ exif: undefined, xmp: undefined, iptc: undefined, format: "webp" });
      expect(bytes.includes("SECRETNAME")).toBe(false);
    }
  });

  it("belongs to an answer, a change, a queen or an asset, and shows in the snapshot", async () => {
    const { hive } = await buildSnapshot(demo.groupId);
    const answer = await prisma.answer.findFirstOrThrow({ where: { inspectionId: inspection } });
    const event = await prisma.hiveEvent.findFirstOrThrow({ where: { groupId: demo.groupId } });
    const targets: PhotoTarget[] = [
      { kind: "answer", id: inspection, questionId: answer.questionId },
      { kind: "event", id: event.id },
      { kind: "queen", id: hive.queens[0].id },
      { kind: "asset", id: hive.assets[0].id },
    ];
    for (const target of targets) await addPhoto(demo.groupId, meta(target), located);
    const { photos } = await buildSnapshot(demo.groupId);
    expect(photos!.rows.map((r) => r.target)).toEqual(expect.arrayContaining(targets));
    // Small copies only for the latest inspections.
    expect(photos!.rows.filter((r) => r.thumb).every((r) => r.target.id === inspection)).toBe(true);
    expect(photos!.rows.find((r) => r.target.kind === "answer")?.thumb).toMatch(/^data:image\/webp/);
  });

  it("creates one photo when it is sent twice, also at once", async () => {
    const one = meta({ kind: "asset", id: (await buildSnapshot(demo.groupId)).hive.assets[1].id });
    await Promise.all([addPhoto(demo.groupId, one, located), addPhoto(demo.groupId, one, located)]);
    expect(await addPhoto(demo.groupId, one, located)).toMatchObject({ duplicate: true });
    expect(await prisma.photo.count({ where: { clientId: one.clientId } })).toBe(1);
    expect(files(demo.groupId)).toHaveLength((await prisma.photo.count({ where: { groupId: demo.groupId } })) * 2);
  });

  it("is out of reach of another group, by its address and as a target", async () => {
    const other = await createDemoGroup();
    const { photo } = await addPhoto(demo.groupId, meta({ kind: "queen", id: (await buildSnapshot(demo.groupId)).hive.queens[1].id }), located);
    const ask = (headers: Record<string, string>) => GET(new Request(`http://x/api/photos/${photo.id}`, { headers }), { params: Promise.resolve({ photoId: photo.id }) });
    expect((await ask({})).status).toBe(404);
    expect((await ask({ "x-group": other.groupId })).status).toBe(404);
    expect((await ask({ "x-group": demo.groupId })).status).toBe(200);
    await expect(addPhoto(other.groupId, meta({ kind: "inspection", id: inspection }), located)).rejects.toMatchObject({ reason: "RECORD_MISSING" });
    await deletePhoto(other.groupId, photo.id);
    expect((await ask({ "x-group": demo.groupId })).status).toBe(200);
  }, 30_000);

  it("refuses what is not a picture or is over a limit, and leaves no file behind", async () => {
    const target: PhotoTarget = { kind: "asset", id: (await buildSnapshot(demo.groupId)).hive.assets[2].id };
    const before = files(demo.groupId).length;
    const send = (bytes: Buffer) => addPhoto(demo.groupId, meta(target), bytes);
    for (const bytes of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), Buffer.from("hello"), located.subarray(0, 200)]) {
      await expect(send(bytes)).rejects.toMatchObject({ reason: "PHOTO_INVALID" });
    }
    await expect(send(Buffer.concat([located, Buffer.alloc(2 * 1024 * 1024)]))).rejects.toMatchObject({ reason: "PHOTO_TOO_LARGE" });
    set({ PHOTOS_GROUP_MB: "0.0001" });
    await expect(send(located)).rejects.toMatchObject({ reason: "GROUP_PHOTOS_FULL" });
    set({ PHOTOS_PER_RECORD: "1" });
    await send(located);
    await expect(send(located)).rejects.toMatchObject({ reason: "PHOTOS_FULL" });
    expect(files(demo.groupId)).toHaveLength(before + 2);
  });

  it("answers an upload with a reason, before reading one that is too large", async () => {
    const post = (headers: Record<string, string>) => POST(new Request("http://x/api/photos", { method: "POST", headers: { "x-group": demo.groupId, ...headers }, body: "hello" }));
    expect((await post({ "content-length": "99000000" })).status).toBe(413);
    const answer = await post({ "content-length": "5", "x-photo": JSON.stringify(meta({ kind: "inspection", id: inspection })) });
    expect([answer.status, (await answer.json()).error.code]).toEqual([400, "PHOTO_INVALID"]);
  });

  it("keeps the files when the row was stored but the answer was lost", async () => {
    const one = meta({ kind: "asset", id: (await buildSnapshot(demo.groupId)).hive.assets[3].id });
    const { $transaction } = prisma;
    const lost = vi.spyOn(prisma, "$transaction").mockImplementationOnce(async (...args) => {
      await ($transaction as (...a: unknown[]) => Promise<unknown>).apply(prisma, args);
      throw new Error("connection lost");
    });
    expect(await addPhoto(demo.groupId, one, located)).toMatchObject({ duplicate: true });
    lost.mockRestore();
    expect((await readPhoto(demo.groupId, one.clientId, false)).length).toBeGreaterThan(0);
  });

  it("stays with its inspection when its answer was taken back", async () => {
    const { photo } = await addPhoto(demo.groupId, meta({ kind: "answer", id: inspection, questionId: "gone" }), located);
    expect(photo).toMatchObject({ inspectionId: inspection, answerId: null });
  });

  it("shows nothing and takes nothing when turned off", async () => {
    set({ PHOTOS_ENABLED: "false" });
    expect((await buildSnapshot(demo.groupId)).photos).toBeUndefined();
    await expect(addPhoto(demo.groupId, meta({ kind: "inspection", id: inspection }), located)).rejects.toMatchObject({ reason: "PHOTOS_OFF" });
    expect(await exportGroup(demo.groupId, { photos: true })).not.toHaveProperty("photos");
    const refused = await POST(new Request("http://x/api/photos", { method: "POST", headers: { "content-length": "5" }, body: "hello" }));
    expect((await refused.json()).error.code).toBe("PHOTOS_OFF");
  });

  it("travels in an export when asked, and goes with its group", async () => {
    expect(await exportGroup(demo.groupId)).not.toHaveProperty("photos");
    const count = await prisma.photo.count({ where: { groupId: demo.groupId } });
    const doc = JSON.parse(JSON.stringify(await exportGroup(demo.groupId, { photos: true })));
    const { id, photoTargets } = await importGroup(doc, {}, "test");
    for (const [i, photo] of doc.photos.entries()) await addPhoto(id, { ...meta(photoTargets[i]!), takenAt: photo.takenAt }, Buffer.from(photo.data, "base64"));
    const kinds = async (groupId: string) => (await buildSnapshot(groupId)).photos!.rows.map((r) => r.target.kind).sort();
    expect(await kinds(id)).toEqual(await kinds(demo.groupId));
    expect((await buildSnapshot(id)).photos!.rows).toHaveLength(count);
    expect(files(id)).toHaveLength(count * 2);

    const [photo] = await prisma.photo.findMany({ where: { groupId: id } });
    await deletePhoto(id, photo.id);
    expect(files(id)).toHaveLength(count * 2 - 2);
    await prisma.group.update({ where: { id }, data: { deletedAt: new Date("2026-01-01") } });
    await purgeDeletedGroups();
    expect(existsSync(path.join(dir, id))).toBe(false);
    expect(files(demo.groupId)).toHaveLength(count * 2);
  }, 30_000);
});
