import { beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { prisma } from "@/test/db";

const { createDemoGroup } = await import("../../../prisma/demo");
const { exportGroup, importGroup, parseGroupExport } = await import("./portability");
const { buildSnapshot } = await import("./snapshot");

/** A snapshot with every id replaced by the order it first appears in, and rows in a fixed order. */
function comparable(snapshot: Awaited<ReturnType<typeof buildSnapshot>>) {
  const { hive, sites } = snapshot;
  const colony = new Map(hive.colonies.map((c) => [c.id, c.name]));
  const asset = new Map(hive.assets.map((a) => [a.id, a.code]));
  const queen = new Map(hive.queens.map((q) => [q.id, q.name]));
  const site = new Map(sites.map((s) => [s.id, s.name]));
  const name = (map: Map<string, string>, id: string | null) => (id ? (map.get(id) ?? "?") : null);
  const sorted = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).sort();
  return {
    colonies: sorted(hive.colonies.map((c) => [c.name, name(site, c.siteId), name(colony, c.parentId), c.endedAt])),
    assets: sorted(hive.assets.map((a) => [a.code, a.kind, a.frames, a.depth, a.status])),
    placements: sorted(hive.placements.map((p) => [name(asset, p.assetId), name(colony, p.colonyId), p.role, p.position, p.fromAt, p.toAt])),
    queens: sorted(hive.queens.map((q) => [q.name, name(queen, q.motherId), name(colony, q.rearedInColonyId), q.year, q.mark, q.endedAt])),
    reigns: sorted(hive.reigns.map((r) => [name(queen, r.queenId), name(colony, r.colonyId), r.fromAt, r.toAt])),
  };
}

const inspections = async (groupId: string) =>
  (
    await prisma.inspection.findMany({
      where: { colony: { groupId } },
      include: { colony: true, answers: { orderBy: [{ label: "asc" }] } },
      orderBy: [{ inspectedAt: "asc" }, { colony: { name: "asc" } }],
    })
  ).map((i) => [i.colony.name, i.inspectedAt, i.nextNote, i.answers.map((a) => [a.label, a.value, a.origin])]);

describe("group export and import", () => {
  let demo: Awaited<ReturnType<typeof createDemoGroup>>;
  beforeAll(async () => {
    demo = await createDemoGroup();
  }, 60_000);

  it("brings back the same colonies, queens and mothers, assets, placements and inspections", async () => {
    const doc = JSON.parse(JSON.stringify(await exportGroup(demo.groupId)));
    const imported = await importGroup(doc, {}, "test");
    expect(imported.id).not.toBe(demo.groupId);
    const [before, after] = [comparable(await buildSnapshot(demo.groupId)), comparable(await buildSnapshot(imported.id))];
    expect(before.placements.length).toBeGreaterThan(10);
    expect(before.placements.join()).not.toContain('"?"');
    expect(after).toEqual(before);
    expect(await inspections(imported.id)).toEqual(await inspections(demo.groupId));
    // The first group still holds its tag tokens, so the copy needs new ones.
    expect(imported.reissuedTags).toBe(demo.tags.length);
  });

  it("brings back the order of a site's hives", async () => {
    const named = async (groupId: string) => {
      const { sites, hive } = await buildSnapshot(groupId);
      return sites.map((s) => [s.name, s.colonyOrder?.map((id) => hive.colonies.find((c) => c.id === id)?.name) ?? null]);
    };
    const { siteId } = await prisma.colony.findFirstOrThrow({ where: { groupId: demo.groupId, siteId: { not: null } } });
    const there = await prisma.colony.findMany({ where: { siteId }, orderBy: { name: "desc" } });
    expect(there.length).toBeGreaterThan(1);
    await prisma.site.update({ where: { id: siteId! }, data: { colonyOrder: there.map((c) => c.id) } });
    const doc = JSON.parse(JSON.stringify(await exportGroup(demo.groupId)));
    const before = await named(demo.groupId);
    expect(before.map(([, order]) => order)).toContainEqual(there.map((c) => c.name));
    expect(await named((await importGroup(doc, {}, "order")).id)).toEqual(before);
    // A file from before there was an order.
    for (const site of doc.sites) delete site.colonyOrder;
    expect((await named((await importGroup(doc, {}, "older")).id)).every(([, order]) => order === null)).toBe(true);
  });

  it("keeps which notes are done, and opens only the latest from an older file", async () => {
    const notes = async (groupId: string) => {
      const { hive, notes = {} } = await buildSnapshot(groupId);
      return hive.colonies.flatMap((c) => (notes[c.id] ?? []).map((n) => `${c.name}: ${n.note}`)).sort();
    };
    const { colonyId } = await prisma.inspection.findFirstOrThrow({ where: { colony: { groupId: demo.groupId, name: "Banksia" } } });
    const [oldest, second] = await prisma.inspection.findMany({ where: { colonyId }, orderBy: { inspectedAt: "asc" }, take: 2 });
    await prisma.inspection.update({ where: { id: oldest.id }, data: { nextNote: "Old and open" } });
    await prisma.inspection.update({ where: { id: second.id }, data: { nextNote: "Old and done", noteDoneAt: new Date() } });
    const doc = JSON.parse(JSON.stringify(await exportGroup(demo.groupId)));
    const before = await notes(demo.groupId);
    expect(before).toContain("Banksia: Old and open");
    expect(before.join()).not.toContain("Old and done");
    expect(await notes((await importGroup(doc, {}, "notes")).id)).toEqual(before);
    for (const i of doc.inspections) delete i.noteDoneAt;
    expect(await notes((await importGroup(doc, {}, "older notes")).id)).toEqual(before.filter((n) => !n.includes("Old and open")));
  });

  it("refuses a file with more unknown places than one client may add, and never opens joining by tag", async () => {
    process.env.WEATHER_ENABLED = "true";
    resetEnvCache();
    const doc = JSON.parse(JSON.stringify(await exportGroup(demo.groupId)));
    doc.group.joinFromTag = true;
    doc.group.contactPhone = " 0400 000 000 ";
    // A file from before there was one.
    delete doc.group.registration;
    const { id } = await importGroup(doc, {}, "one");
    expect(await prisma.group.findUniqueOrThrow({ where: { id } })).toMatchObject({ joinFromTag: false, contactPhone: "0400 000 000", registration: null });
    doc.sites.push(...Array.from({ length: 30 }, (_, i) => ({ ...doc.sites[0], id: `far-${i}`, lat: -30 - i / 5, lon: 120 })));
    await expect(importGroup(doc, {}, "two")).rejects.toMatchObject({ reason: "TOO_MANY_PLACES" });
  });

  it("refuses a question whose warning level cannot be read", async () => {
    const doc = JSON.parse(JSON.stringify(await exportGroup(demo.groupId)));
    doc.questions[0].flag = { in: 5 };
    await expect(importGroup(doc, {}, "three")).rejects.toMatchObject({ reason: "IMPORT_INVALID" });
  });

  it("holds no secret", async () => {
    const { groupId } = demo;
    await prisma.group.update({ where: { id: groupId }, data: { settingsPin: "hash-of-pin" } });
    const text = JSON.stringify(await exportGroup(groupId));
    expect(text).not.toContain(groupId);
    expect(text).not.toContain("hash-of-pin");
  });

  it("refuses a file that points at rows it does not have, or from a newer version", async () => {
    const { groupId } = demo;
    const doc = JSON.parse(JSON.stringify(await exportGroup(groupId)));
    expect(() => parseGroupExport({ ...doc, version: 99 })).toThrow(expect.objectContaining({ reason: "IMPORT_VERSION_UNSUPPORTED" }));
    doc.placements[0].assetId = "somewhere-else";
    expect(() => parseGroupExport(doc)).toThrow(expect.objectContaining({ reason: "IMPORT_INVALID" }));
  });
});
