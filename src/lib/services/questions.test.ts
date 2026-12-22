import { describe, expect, it } from "vitest";
import { prisma } from "@/test/db";
import { questionsFor } from "@/lib/hive/answers";

const { createGroup } = await import("./groups");
const { createHiveType, createQuestion, reorderQuestions, setQuestionArchived, updateQuestion } = await import("./questions");
const { buildSnapshot } = await import("./snapshot");

async function setup() {
  const { id: groupId } = await createGroup({ name: "Test", timezone: "Australia/Hobart", members: [{ name: "Ash" }] });
  const type = async (key: string) => (await prisma.hiveType.findFirstOrThrow({ where: { groupId, key } })).id;
  const section = async (key: string) => (await prisma.section.findFirstOrThrow({ where: { groupId, key } })).id;
  return { groupId, type, section };
}
const base = { kind: "choice" as const, options: [{ label: "Yes" }, { label: "No" }], prefill: "ask" as const, defaultOption: null, flag: { options: [1] } };

describe("question editor", () => {
  it("asks a question limited to one hive type only there", async () => {
    const { groupId, type } = await setup();
    const sectionId = (await prisma.section.findFirstOrThrow({ where: { groupId } })).id;
    const flow = await type("flow");
    const question = await createQuestion(groupId, { ...base, label: "Flow frames working", sectionId, typeIds: [flow] });
    const { questions, types } = await buildSnapshot(groupId);
    const askedOf = types.filter((t) => questionsFor(questions, t.id).some((q) => q.id === question.id)).map((t) => t.id);
    expect(askedOf).toEqual([flow]);
    expect(question.flag).toEqual({ in: [(question.options as { value: string }[])[1].value] });
  });

  it("keeps the new order of pests", async () => {
    const { groupId, section, type } = await setup();
    const pests = await section("pests");
    const before = (await prisma.question.findMany({ where: { sectionId: pests }, orderBy: { sortOrder: "asc" } })).map((q) => q.id);
    const others = async () => (await prisma.question.findMany({ where: { groupId, sectionId: { not: pests } }, orderBy: { sortOrder: "asc" } })).map((q) => q.id);
    const [untouched, reversed] = [await others(), [...before].reverse()];
    await reorderQuestions(groupId, pests, reversed);
    const { questions } = await buildSnapshot(groupId);
    const shown = questionsFor(questions, await type("langstroth")).filter((q) => q.sectionId === pests).map((q) => q.id);
    expect(shown).toEqual(reversed.filter((id) => shown.includes(id)));
    expect(shown.length).toBeGreaterThan(2);
    expect(await others()).toEqual(untouched);
    await expect(reorderQuestions(groupId, pests, reversed.slice(1))).rejects.toMatchObject({ reason: "ORDER_OUTDATED" });
  });

  it("rewords an answer without changing its value, and never drops one", async () => {
    const { groupId } = await setup();
    const honey = await prisma.question.findFirstOrThrow({ where: { groupId, key: "honey" } });
    const options = honey.options as { value: string; label: string }[];
    const renamed = options.map((o, i) => ({ value: o.value, label: i ? o.label : "Empty" }));
    const after = await updateQuestion(groupId, honey.id, { options: [...renamed, { label: "Overflowing" }] });
    expect((after.options as typeof options).slice(0, options.length).map((o) => o.value)).toEqual(options.map((o) => o.value));
    await expect(updateQuestion(groupId, honey.id, { options: renamed.slice(1) })).rejects.toMatchObject({ reason: "OPTION_IN_USE" });
  });

  it("stops asking an archived question and brings it back", async () => {
    const { groupId, type } = await setup();
    const honey = await prisma.question.findFirstOrThrow({ where: { groupId, key: "honey" } });
    const asked = async () => questionsFor((await buildSnapshot(groupId)).questions, await type("langstroth")).some((q) => q.id === honey.id);
    await setQuestionArchived(groupId, honey.id, true);
    expect(await asked()).toBe(false);
    await setQuestionArchived(groupId, honey.id, false);
    expect(await asked()).toBe(true);
  });

  it("asks a new hive type what the type it is like is asked", async () => {
    const { groupId, type } = await setup();
    const top = await type("stingless").catch(() => type("langstroth"));
    const created = await createHiveType(groupId, { name: "Mine", likeTypeId: top });
    const { questions } = await buildSnapshot(groupId);
    expect(questionsFor(questions, created.id).map((q) => q.id)).toEqual(questionsFor(questions, top).map((q) => q.id));
  });

  it("refuses another group's question and hive type", async () => {
    const [one, two] = [await setup(), await setup()];
    const honey = await prisma.question.findFirstOrThrow({ where: { groupId: one.groupId, key: "honey" } });
    await expect(updateQuestion(two.groupId, honey.id, { label: "X" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const own = await prisma.question.findFirstOrThrow({ where: { groupId: two.groupId, key: "honey" } });
    await expect(updateQuestion(two.groupId, own.id, { typeIds: [await one.type("flow")] })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
