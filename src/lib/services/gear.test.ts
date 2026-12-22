import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/test/db";

const { createDemoGroup } = await import("../../../prisma/demo");
const { createGroup } = await import("./groups");
const { assetHistory, queenTraits } = await import("./gear");
const { recordEvent } = await import("./hive");
const { saveInspection } = await import("./inspections");

let demo: Awaited<ReturnType<typeof createDemoGroup>>;
const asset = async (code: string) => (await prisma.asset.findFirstOrThrow({ where: { groupId: demo.groupId, code } })).id;

beforeAll(async () => {
  demo = await createDemoGroup();
});

describe("asset history", () => {
  it("names disease seen while the box was in each hive, and its cleaning", async () => {
    const history = await assetHistory(demo.groupId, await asset("022"));
    expect(history.records).toMatchObject([{ type: "asset.cleaned", method: "Scorched" }]);
    const inBanksia = await prisma.placement.findFirstOrThrow({ where: { assetId: await asset("022"), colonyId: demo.colonies.banksia } });
    expect(history.found).toMatchObject([{ placementId: inBanksia.id, label: "Chalkbrood", answer: "Low" }]);
  });

  it("leaves out what was found before the box arrived", async () => {
    const history = await assetHistory(demo.groupId, await asset("027"));
    expect(history.found.map((f) => f.label).sort()).toEqual(["Ants", "Small hive beetle"]);
    // The latest answer, not the first.
    expect(history.found.find((f) => f.label === "Small hive beetle")?.answer).toBe("Medium");
  });

  it("belongs to one group", async () => {
    const other = await createGroup({ name: "Other", timezone: "UTC", members: [] });
    await expect(assetHistory(other.id, await asset("022"))).rejects.toMatchObject({ reason: "ASSET_NOT_FOUND" });
    await expect(queenTraits(other.id, demo.colonies.q2)).rejects.toMatchObject({ reason: "QUEEN_NOT_FOUND" });
  });
});

describe("queen traits", () => {
  it("counts observed answers after her first weeks only", async () => {
    const calm = async () => (await queenTraits(demo.groupId, demo.colonies.q3)).find((s) => s.question.key === "temperament");
    // She arrived 60 days ago, so inspections 45 and 24 days ago are both in her first 42 days.
    const early = await prisma.inspection.count({ where: { colonyId: demo.colonies.grevillea } });
    expect(early).toBe(2);
    expect(await calm()).toBeUndefined();
    const temperament = await prisma.question.findFirstOrThrow({ where: { groupId: demo.groupId, key: "temperament" } });
    const now = new Date();
    await saveInspection(
      { clientId: nanoid(), colonyId: demo.colonies.grevillea, startedAt: now.toISOString(), inspectedAt: now.toISOString(), answers: [{ questionId: temperament.id, value: "edgy", origin: "observed" }] },
      { groupId: demo.groupId },
    );
    expect(await calm()).toMatchObject({ inspections: 1, counts: [{ value: "edgy", count: 1 }] });
  });

  it("includes chalkbrood only when it was found", async () => {
    const traits = await queenTraits(demo.groupId, demo.colonies.q2);
    expect(traits.find((s) => s.question.key === "chalkbrood")).toMatchObject({ counts: [{ value: "low", count: 1 }] });
  });

  it("follows her to another colony", async () => {
    const id = nanoid();
    const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId: demo.groupId, key: "nuc" } });
    await recordEvent(
      { clientId: nanoid(), type: "colony.split", at: new Date().toISOString(), colonyId: demo.colonies.banksia, data: { colony: { id, name: "Hakea", typeId: type.id }, parts: [], queen: "moves" } },
      { groupId: demo.groupId },
    );
    const temperament = (await queenTraits(demo.groupId, demo.colonies.q2)).find((s) => s.question.key === "temperament");
    expect(temperament).toMatchObject({ inspections: 2 });
  });
});
