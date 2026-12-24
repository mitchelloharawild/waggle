import { describe, expect, it } from "vitest";
import { prisma } from "@/test/db";
import type { HiveEventInput } from "@/lib/hive/events";

const { createGroup } = await import("./groups");
const { recordEvent } = await import("./hive");
const { saveInspection, updateInspection } = await import("./inspections");
const { replaySubmission } = await import("./replay");
const { buildSnapshot } = await import("./snapshot");
const { createSite } = await import("./sites");

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
let n = 0;
const cid = () => `client-id-${++n}`;

/** A group with one site and two colonies, each with one box. */
async function setup() {
  const group = await createGroup({ name: "Test", timezone: "Australia/Hobart", members: [{ name: "Ash" }] });
  const groupId = group.id;
  const site = await createSite(groupId, { name: "Home", timezone: "Australia/Hobart", lat: -42.8821, lon: 147.3272 });
  const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId, key: "langstroth" } });
  const ids = { a: `${groupId}-a`, b: `${groupId}-b`, boxA: `${groupId}-box-a`, boxB: `${groupId}-box-b`, spare: `${groupId}-spare` };
  const start = (id: string, box: string, code: string): HiveEventInput => ({
    clientId: cid(),
    type: "colony.started",
    at: ago(200),
    colonyId: id,
    data: {
      colony: { id, name: code, typeId: type.id, siteId: site.id },
      parts: [{ assetId: box, asset: { id: box, code, kind: "box", typeId: type.id, frames: 8, depth: "deep" } }],
      queen: { id: `${id}-q`, name: "Queen", origin: "bought", year: 2025 },
    },
  }) as HiveEventInput;
  await recordEvent(start(ids.a, ids.boxA, "001"), { groupId });
  await recordEvent(start(ids.b, ids.boxB, "002"), { groupId });
  await recordEvent(
    {
      clientId: cid(),
      type: "asset.registered",
      at: ago(100),
      data: { asset: { id: ids.spare, code: "003", kind: "box", typeId: type.id, frames: 8, depth: "deep" } },
    } as HiveEventInput,
    { groupId },
  );
  const question = async (key: string) => (await prisma.question.findFirstOrThrow({ where: { groupId, key } })).id;
  return { groupId, site, ids, question };
}

const add = (colonyId: string, assetId: string, days = 1): HiveEventInput =>
  ({ clientId: cid(), type: "box.added", at: ago(days), colonyId, data: { part: { assetId } } }) as HiveEventInput;

describe("placements in the database", () => {
  it("never leaves an asset with two open placements under simultaneous requests", async () => {
    const { groupId, ids } = await setup();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => recordEvent(add(i % 2 ? ids.a : ids.b, ids.spare, 6 - i), { groupId })),
    );
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    const open = await prisma.placement.findMany({ where: { assetId: ids.spare, toAt: null } });
    expect(open).toHaveLength(1);
    expect(open[0].openKey).toBe(ids.spare);
  });

  it("refuses a second open placement at the database itself", async () => {
    const { ids } = await setup();
    const row = { colonyId: ids.b, assetId: ids.boxA, role: "brood", position: 5, fromAt: new Date(), openKey: ids.boxA };
    await expect(prisma.placement.create({ data: row })).rejects.toMatchObject({ code: "P2002" });
  });

  it("creates nothing for a repeated clientId, even at the same moment", async () => {
    const { groupId, ids } = await setup();
    const event = add(ids.a, ids.spare);
    const results = await Promise.all([1, 2, 3].map(() => recordEvent(event, { groupId })));
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await prisma.hiveEvent.count({ where: { clientId: event.clientId } })).toBe(1);
    expect(await prisma.placement.count({ where: { assetId: ids.spare } })).toBe(1);
  });

  it("does not name another group's colony in an event that is not about one", async () => {
    const [mine, theirs] = [await setup(), await setup()];
    const event = { clientId: cid(), type: "asset.status", at: ago(1), colonyId: theirs.ids.a, data: { assetId: mine.ids.spare, status: "cleaning" } } as HiveEventInput;
    await expect(recordEvent(event, { groupId: mine.groupId })).rejects.toMatchObject({ reason: "COLONY_NOT_FOUND" });
  });

  it("stores a late swarm without touching the newer queen", async () => {
    const { groupId, ids } = await setup();
    await recordEvent({ clientId: cid(), type: "queen.changed", at: ago(5), colonyId: ids.a, data: { queen: { id: `${ids.a}-new`, name: "New", origin: "bought" } } } as HiveEventInput, { groupId });
    await recordEvent({ clientId: cid(), type: "colony.swarmed", at: ago(8), colonyId: ids.a, data: {} } as HiveEventInput, { groupId });
    const open = await prisma.queenReign.findMany({ where: { colonyId: ids.a, toAt: null } });
    expect(open).toMatchObject([{ queenId: `${ids.a}-new`, openColonyKey: ids.a }]);
  });

  it("refuses another group's colony", async () => {
    const [one, two] = [await setup(), await setup()];
    await expect(recordEvent(add(one.ids.a, two.ids.spare), { groupId: two.groupId })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("starting a colony long ago", () => {
  it("accepts a start years back, but not ahead, and keeps other events to a year", async () => {
    const { groupId, ids } = await setup();
    const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId, key: "langstroth" } });
    const start = (id: string, at: string) =>
      recordEvent({ clientId: cid(), type: "colony.started", at, colonyId: id, data: { colony: { id, name: id.slice(-3), typeId: type.id }, parts: [] } } as HiveEventInput, { groupId });
    const at = ago(10 * 365);
    await start(`${groupId}-old`, at);
    const old = await prisma.colony.findUniqueOrThrow({ where: { id: `${groupId}-old` } });
    expect(old.startedAt.toISOString()).toBe(at);
    await expect(start(`${groupId}-new`, ago(-1))).rejects.toMatchObject({ reason: "TIME_OUT_OF_RANGE" });
    await expect(start(`${groupId}-typo`, "0202-05-01T02:00:00.000Z")).rejects.toMatchObject({ reason: "TIME_OUT_OF_RANGE" });
    await expect(recordEvent({ ...add(ids.a, ids.spare), at: ago(400) } as HiveEventInput, { groupId })).rejects.toMatchObject({ reason: "TIME_OUT_OF_RANGE" });
  });
});

describe("correcting when a colony started", () => {
  it("moves the record in its history, and stops at the first inspection", async () => {
    const { groupId, ids, question } = await setup();
    const honey = await question("honey");
    for (const days of [150, 20]) {
      await saveInspection({ clientId: cid(), colonyId: ids.a, startedAt: ago(days), inspectedAt: ago(days), answers: [{ questionId: honey, value: "low", origin: "observed" }] }, { groupId });
    }
    const move = (startedAt: string) => recordEvent({ clientId: cid(), type: "colony.updated", at: ago(0), colonyId: ids.a, data: { startedAt } } as HiveEventInput, { groupId });
    const dates = async () => {
      const [colony, record, box, reign] = await Promise.all([
        prisma.colony.findUniqueOrThrow({ where: { id: ids.a } }),
        prisma.hiveEvent.findFirstOrThrow({ where: { colonyId: ids.a, type: "colony.started" } }),
        prisma.placement.findFirstOrThrow({ where: { assetId: ids.boxA } }),
        prisma.queenReign.findFirstOrThrow({ where: { colonyId: ids.a } }),
      ]);
      return [colony.startedAt, record.at, box.fromAt, reign.fromAt].map((d) => d.toISOString());
    };
    const early = ago(3 * 365);
    await move(early);
    expect(await dates()).toEqual([early, early, early, early]);
    await expect(move(ago(100))).rejects.toMatchObject({ reason: "START_TOO_LATE" });
    expect(await dates()).toEqual([early, early, early, early]);
    const later = ago(160);
    await move(later);
    expect(await dates()).toEqual([later, later, later, later]);
  });
});

describe("inspections in the database", () => {
  it("accepts one dated 60 days ago and refuses one over a year old or in the future", async () => {
    const { groupId, ids, question } = await setup();
    const honey = await question("honey");
    const send = (days: number) => {
      const at = ago(days);
      return saveInspection(
        { clientId: cid(), colonyId: ids.a, startedAt: at, inspectedAt: at, answers: [{ questionId: honey, value: "low", origin: "observed" }] },
        { groupId },
      );
    };
    const { inspection } = await send(60);
    expect(Date.now() - inspection.inspectedAt.getTime()).toBeGreaterThan(59 * DAY);
    await expect(send(400)).rejects.toMatchObject({ reason: "TIME_OUT_OF_RANGE" });
    await expect(send(-1)).rejects.toMatchObject({ reason: "TIME_OUT_OF_RANGE" });
  });

  it("creates nothing new for a repeated clientId", async () => {
    const { groupId, ids, question } = await setup();
    const at = ago(1);
    const item = {
      kind: "inspection",
      groupId,
      actor: {},
      input: { clientId: cid(), colonyId: ids.a, startedAt: at, inspectedAt: at, answers: [{ questionId: await question("honey"), value: "low", origin: "observed" }] },
    };
    expect((await replaySubmission(item)).status).toBe("created");
    expect((await replaySubmission(item)).status).toBe("duplicate");
    expect(await prisma.inspection.count({ where: { colonyId: ids.a } })).toBe(1);
    expect(await prisma.answer.count({ where: { inspection: { colonyId: ids.a } } })).toBe(1);
  });

  it("keeps a flagged pest open when it is carried, and clears it when observed lower", async () => {
    const { groupId, ids, question } = await setup();
    const beetle = await question("small_hive_beetle");
    const save = (days: number, value: string, origin: "observed" | "carried") =>
      saveInspection(
        { clientId: cid(), colonyId: ids.a, startedAt: ago(days), inspectedAt: ago(days), answers: [{ questionId: beetle, value, origin }] },
        { groupId },
      );
    const state = async () => (await buildSnapshot(groupId)).answers[ids.a].find((s) => s.questionId === beetle);
    await save(30, "medium", "observed");
    await save(20, "medium", "carried");
    expect((await state())?.flaggedSince).not.toBeNull();
    expect((await state())?.observedAt).toBe((await state())?.flaggedSince);
    await save(10, "low", "observed");
    expect((await state())?.flaggedSince).toBeNull();
  });

  it("applies a correction once, also when it is sent again after a newer one", async () => {
    const { groupId, ids, question } = await setup();
    const honey = await question("honey");
    const { inspection } = await saveInspection(
      { clientId: cid(), colonyId: ids.a, startedAt: ago(2), inspectedAt: ago(2), answers: [{ questionId: honey, value: "low", origin: "observed" }] },
      { groupId },
    );
    const correct = (value: string) => ({ clientId: cid(), inspectionId: inspection.id, answers: [{ questionId: honey, value, origin: "observed" as const }] });
    const [first, second] = [correct("medium"), correct("full")];
    for (const patch of [first, second, first]) await updateInspection(patch, { groupId });
    expect(await prisma.answer.findFirst({ where: { inspectionId: inspection.id } })).toMatchObject({ value: "full" });
  });

  it("keeps the wording of old answers when the question changes or the inspection is edited", async () => {
    const { groupId, ids, question } = await setup();
    const honey = await question("honey");
    const { inspection } = await saveInspection(
      { clientId: cid(), colonyId: ids.a, startedAt: ago(2), inspectedAt: ago(2), answers: [{ questionId: honey, value: "low", origin: "observed" }] },
      { groupId },
    );
    const before = await prisma.answer.findFirstOrThrow({ where: { inspectionId: inspection.id } });
    await prisma.question.update({ where: { id: honey }, data: { label: "New wording" } });
    await updateInspection(
      { clientId: cid(), inspectionId: inspection.id, answers: [{ questionId: honey, value: "medium", origin: "observed" }] },
      { groupId },
    );
    expect(await prisma.answer.findFirstOrThrow({ where: { inspectionId: inspection.id } })).toMatchObject({ label: before.label, value: "medium" });
  });
});

describe("snapshot", () => {
  it("holds the group's hives and only a rounded location", async () => {
    const { groupId, ids } = await setup();
    const snapshot = await buildSnapshot(groupId);
    expect(snapshot.hive.colonies.map((c) => c.id).sort()).toEqual([ids.a, ids.b]);
    expect(snapshot.sites[0]).toMatchObject({ lat: -42.9, lon: 147.3, forecast: null });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });
});
