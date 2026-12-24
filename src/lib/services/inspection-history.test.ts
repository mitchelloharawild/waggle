import { describe, expect, it } from "vitest";
import { prisma } from "@/test/db";
import type { EventData, HiveEventInput, HiveEventType } from "@/lib/hive/events";
import type { HistoryCursor } from "./inspection-history";

const { createGroup } = await import("./groups");
const { recordEvent } = await import("./hive");
const { saveInspection, updateInspection } = await import("./inspections");
const { buildSnapshot } = await import("./snapshot");
const { createCaller } = await import("@/trpc/routers/_app");
const { createTRPCContext } = await import("@/trpc/init");

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
let n = 0;
const cid = () => `history-id-${++n}`;

async function setup() {
  const { id: groupId } = await createGroup({ name: "Test", timezone: "UTC", members: [{ name: "Ash" }] });
  const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId, key: "langstroth" } });
  const questions = Object.fromEntries((await prisma.question.findMany({ where: { groupId } })).map((q) => [q.key, q.id]));
  const colonyId = `${groupId}-a`;
  const event = <T extends HiveEventType>(days: number, name: T, data: EventData<T>) =>
    recordEvent({ clientId: cid(), type: name, at: ago(days), colonyId, data } as unknown as HiveEventInput, { groupId });
  await event(200, "colony.started", { colony: { id: colonyId, name: "Banksia", typeId: type.id }, parts: [] });
  const inspect = async (at: string, answers: Record<string, string>, origin: "observed" | "carried" = "observed") => {
    const input = Object.entries(answers).map(([key, value]) => ({ questionId: questions[key], value, origin }));
    return (await saveInspection({ clientId: cid(), colonyId, startedAt: at, inspectedAt: at, answers: input }, { groupId })).inspection;
  };
  return { groupId, colonyId, questions, event, inspect, api: createCaller(await createTRPCContext()).inspections };
}

describe("notes", () => {
  it("stay open until a visit to the same colony ticks them off", async () => {
    const { groupId, colonyId } = await setup();
    const save = async (days: number, more: object) =>
      (await saveInspection({ clientId: cid(), colonyId, startedAt: ago(days), inspectedAt: ago(days), answers: [], ...more }, { groupId })).inspection.id;
    const open = async () => ((await buildSnapshot(groupId)).notes?.[colonyId] ?? []).map((n) => n.note);
    const first = await save(20, { nextNote: "Bring a trap" });
    await save(10, { nextNote: "Check the lid" });
    expect(await open()).toEqual(["Bring a trap", "Check the lid"]);
    const other = await setup();
    await saveInspection({ clientId: cid(), colonyId: other.colonyId, startedAt: ago(5), inspectedAt: ago(5), answers: [], doneNotes: [first] }, { groupId: other.groupId });
    expect(await open()).toHaveLength(2);
    await save(3, { doneNotes: [first, "never-heard-of-it"] });
    expect(await open()).toEqual(["Check the lid"]);
  });
});

describe("history", () => {
  it("returns every inspection and change once, newest first, also when many share a time", async () => {
    const { groupId, colonyId, event, inspect, api } = await setup();
    const same = ago(30);
    for (let i = 0; i < 5; i++) await inspect(same, { honey: "low" });
    await event(10, "fed", { what: "Syrup", amount: "1 L" });
    await inspect(ago(5), { honey: "full" });
    const seen: string[] = [];
    let cursor: HistoryCursor | null = null;
    do {
      const page: Awaited<ReturnType<typeof api.history>> = await api.history({ groupId, colonyId, limit: 2, cursor });
      seen.push(...page.items.map((e) => e.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(8);
    expect(new Set(seen).size).toBe(8);
    const all = await api.history({ groupId, colonyId, limit: 50 });
    expect(all.nextCursor).toBeNull();
    expect(all.items.map((e) => (e.kind === "event" ? e.type : e.kind))).toEqual(["inspection", "fed", ...Array(5).fill("inspection"), "colony.started"]);
  });

  it("gives trends from observed answers only", async () => {
    const { groupId, colonyId, questions, inspect, api } = await setup();
    await inspect(ago(20), { honey: "low" });
    await inspect(ago(10), { honey: "low" }, "carried");
    await inspect(ago(5), { honey: "full" });
    expect((await api.trends({ groupId, colonyId })).map((p) => [p.questionId, p.value])).toEqual([
      [questions.honey, "low"],
      [questions.honey, "full"],
    ]);
  });

  it("shows nothing of another group", async () => {
    const [one, two] = [await setup(), await setup()];
    const inspection = await one.inspect(ago(5), { honey: "low" });
    await expect(two.api.get({ groupId: two.groupId, inspectionId: inspection.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(two.api.history({ groupId: two.groupId, colonyId: one.colonyId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await two.api.trends({ groupId: two.groupId, colonyId: one.colonyId })).toEqual([]);
  });

  it("gives an edited inspection the wording and answers it was asked with", async () => {
    const { groupId, questions, inspect, api } = await setup();
    const { id } = await inspect(ago(5), { honey: "low" });
    await prisma.question.update({ where: { id: questions.honey }, data: { label: "Stores", options: [{ value: "low", label: "Hungry" }] } });
    await updateInspection({ clientId: cid(), inspectionId: id, answers: [{ questionId: questions.honey, value: "medium", origin: "observed" }] }, { groupId });
    const { answers } = await api.get({ groupId, inspectionId: id });
    expect(answers).toMatchObject([{ label: "Honey", value: "medium", options: [{ label: "Low" }, { label: "Medium" }, { label: "Full" }] }]);
  });
});
