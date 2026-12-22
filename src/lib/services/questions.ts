/** The question editor: what is asked, in which order and of which hives. */
import { nanoid } from "nanoid";
import { z } from "zod";
import { Prisma, type Question } from "@/generated/prisma/client";
import { logActivity, type Actor } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { DomainError, notFound } from "@/lib/errors";
import type { Flag, QuestionOption } from "@/lib/hive/types";

const idSchema = z.string().min(1).max(64);
const label = z.string().trim().min(1).max(60);
/** `value` is left out for a new answer. */
const optionSchema = z.object({ value: z.string().min(1).max(60).optional(), label: z.string().trim().min(1).max(30) });
const options = z.array(optionSchema).min(2).max(6);

/** An index into the options for choices, so new answers can be named before they have a value. */
const flagSchema = z.union([
  z.object({ options: z.array(z.number().int().min(0)).max(6) }),
  z.object({ min: z.number().min(0).optional(), max: z.number().min(0).optional() }).refine((f) => f.min !== undefined || f.max !== undefined),
]);

const editable = {
  label,
  prefill: z.enum(["carry", "ask", "default"]),
  /** Index of the fixed first answer, for prefill "default". */
  defaultOption: z.number().int().min(0).nullable(),
  options,
  flag: flagSchema.nullable(),
  /** Empty = every type. */
  typeIds: z.array(idSchema).max(100),
};

export const createQuestionInput = z.object({
  ...editable,
  sectionId: idSchema,
  kind: z.enum(["choice", "number"]),
  options: options.nullable(),
});
export const updateQuestionInput = z.object(editable).partial();
export type QuestionFields = z.infer<typeof createQuestionInput>;

/** Answers left out of an inspection count too, and an inspection holds 200. */
const MAX_ASKED = 150;
const invalid = () => new DomainError("BAD_REQUEST", "QUESTION_INVALID");

const json = (value: unknown) => (value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue));

/** Give new answers a value. Values never change, so old records keep their meaning. */
function storedOptions(input: z.infer<typeof options>, before: QuestionOption[]): QuestionOption[] {
  const next = input.map((o) => {
    if (o.value === undefined) return { value: `o_${nanoid(8)}`, label: o.label };
    const known = before.find((b) => b.value === o.value);
    if (!known) throw invalid();
    return known.label === o.label ? known : { value: known.value, label: o.label };
  });
  if (before.some((b) => !next.some((o) => o.value === b.value))) throw new DomainError("BAD_REQUEST", "OPTION_IN_USE");
  if (new Set(next.map((o) => o.label.toLowerCase())).size !== next.length || new Set(next.map((o) => o.value)).size !== next.length) throw invalid();
  return next;
}

/** Check a warning level against the kind of question and store it by value. */
function storedFlag(input: z.infer<typeof flagSchema> | null, kind: string, opts: QuestionOption[] | null): Flag | null {
  if (!input) return null;
  if (kind === "varroa") return { in: ["yes"] };
  if (kind === "number") {
    if ("options" in input) throw invalid();
    return input;
  }
  if (!("options" in input) || input.options.some((i) => !opts?.[i])) throw invalid();
  return input.options.length ? { in: input.options.map((i) => opts![i].value) } : null;
}

async function assertTypes(tx: Prisma.TransactionClient, groupId: string, typeIds: string[]) {
  const unique = [...new Set(typeIds)];
  if ((await tx.hiveType.count({ where: { groupId, id: { in: unique } } })) !== unique.length) throw notFound("TYPE_NOT_FOUND");
  return unique;
}

async function requireQuestion(tx: Prisma.TransactionClient, groupId: string, questionId: string): Promise<Question> {
  const question = await tx.question.findFirst({ where: { id: questionId, groupId } });
  if (!question) throw notFound("QUESTION_NOT_FOUND");
  return question;
}

async function assertRoom(tx: Prisma.TransactionClient, groupId: string) {
  if ((await tx.question.count({ where: { groupId, archivedAt: null } })) >= MAX_ASKED) throw new DomainError("CONFLICT", "QUESTION_LIMIT");
}

/** Add a question at the end of its section. */
export async function createQuestion(groupId: string, input: z.input<typeof createQuestionInput>, actor?: Actor): Promise<Question> {
  const data = createQuestionInput.parse(input);
  return prisma.$transaction(async (tx) => {
    if (!(await tx.section.findFirst({ where: { id: data.sectionId, groupId } }))) throw notFound("SECTION_NOT_FOUND");
    await assertRoom(tx, groupId);
    const typeIds = await assertTypes(tx, groupId, data.typeIds);
    if ((data.kind === "choice") !== Boolean(data.options)) throw invalid();
    const opts = data.options && storedOptions(data.options, []);
    const first = data.prefill === "default" ? opts?.[data.defaultOption ?? -1] : undefined;
    if (data.prefill === "default" && !first) throw invalid();
    const last = await tx.question.aggregate({ where: { groupId }, _max: { sortOrder: true } });
    const question = await tx.question.create({
      data: {
        groupId,
        sectionId: data.sectionId,
        key: `custom_${nanoid(10)}`,
        label: data.label,
        kind: data.kind,
        options: json(opts),
        prefill: data.prefill,
        defaultValue: json(first?.value),
        flag: json(storedFlag(data.flag, data.kind, opts)),
        sortOrder: (last._max.sortOrder ?? -1) + 1,
        hiveTypes: { create: typeIds.map((typeId) => ({ typeId })) },
      },
    });
    await logActivity(tx, { groupId, type: "questions.updated", actor, data: { change: "added", label: question.label } });
    return question;
  });
}

/** Change a question. Saved inspections keep the wording they were asked with. */
export async function updateQuestion(groupId: string, questionId: string, patch: z.input<typeof updateQuestionInput>, actor?: Actor): Promise<Question> {
  const data = updateQuestionInput.parse(patch);
  return prisma.$transaction(async (tx) => {
    const before = await requireQuestion(tx, groupId, questionId);
    const known = (before.options as unknown as QuestionOption[] | null) ?? null;
    if (data.options && !known) throw invalid();
    const opts = data.options ? storedOptions(data.options, known!) : known;
    const change: Prisma.QuestionUpdateInput = { label: data.label };
    if (data.options) change.options = json(opts);
    if (data.prefill && before.kind !== "varroa") {
      const first = data.prefill === "default" ? opts?.[data.defaultOption ?? -1] : undefined;
      if (data.prefill === "default" && !first) throw invalid();
      change.prefill = data.prefill;
      // Pests keep theirs, which says what "not found" is.
      if (first) change.defaultValue = first.value;
    }
    if (data.flag !== undefined) change.flag = json(storedFlag(data.flag, before.kind, opts));
    if (data.typeIds) {
      const typeIds = await assertTypes(tx, groupId, data.typeIds);
      await tx.questionHiveType.deleteMany({ where: { questionId } });
      await tx.questionHiveType.createMany({ data: typeIds.map((typeId) => ({ questionId, typeId })) });
    }
    const question = await tx.question.update({ where: { id: questionId }, data: change });
    await logActivity(tx, { groupId, type: "questions.updated", actor, data: { change: "changed", label: question.label } });
    return question;
  });
}

/** Stop asking a question, or ask it again. */
export async function setQuestionArchived(groupId: string, questionId: string, archived: boolean, actor?: Actor): Promise<Question> {
  return prisma.$transaction(async (tx) => {
    const before = await requireQuestion(tx, groupId, questionId);
    if (Boolean(before.archivedAt) === archived) return before;
    if (!archived) await assertRoom(tx, groupId);
    const question = await tx.question.update({ where: { id: questionId }, data: { archivedAt: archived ? new Date() : null } });
    await logActivity(tx, { groupId, type: "questions.updated", actor, data: { change: archived ? "archived" : "restored", label: question.label } });
    return question;
  });
}

/** Put a section's questions in a new order. `questionIds` lists all of them, archived ones included. */
export async function reorderQuestions(groupId: string, sectionId: string, questionIds: string[], actor?: Actor): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const all = await tx.question.findMany({ where: { groupId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sectionId: true, sortOrder: true } });
    const members = new Set(all.filter((q) => q.sectionId === sectionId).map((q) => q.id));
    if (members.size === 0) throw notFound("SECTION_NOT_FOUND");
    // Someone else added or removed one meanwhile.
    if (new Set(questionIds).size !== questionIds.length || questionIds.length !== members.size || questionIds.some((id) => !members.has(id))) {
      throw new DomainError("CONFLICT", "ORDER_OUTDATED");
    }
    const next = [...questionIds];
    const before = new Map(all.map((q) => [q.id, q.sortOrder]));
    for (const [sortOrder, q] of all.entries()) {
      const id = members.has(q.id) ? next.shift()! : q.id;
      if (before.get(id) !== sortOrder) await tx.question.update({ where: { id }, data: { sortOrder } });
    }
    await logActivity(tx, { groupId, type: "questions.updated", actor, data: { change: "reordered" } });
  });
}

export const createHiveTypeInput = z.object({ name: label, likeTypeId: idSchema });

/** Add a hive type that is drawn like another and asked the same questions. */
export async function createHiveType(groupId: string, input: z.input<typeof createHiveTypeInput>, actor?: Actor) {
  const data = createHiveTypeInput.parse(input);
  return prisma.$transaction(async (tx) => {
    const like = await tx.hiveType.findFirst({ where: { id: data.likeTypeId, groupId }, include: { questions: true } });
    if (!like) throw notFound("TYPE_NOT_FOUND");
    const count = await tx.hiveType.count({ where: { groupId } });
    if (count >= 60) throw new DomainError("CONFLICT", "TYPE_LIMIT");
    const type = await tx.hiveType.create({
      data: {
        groupId,
        key: `custom_${nanoid(10)}`,
        name: data.name,
        drawing: like.drawing,
        stingless: like.stingless,
        sortOrder: count,
        questions: { create: like.questions.map((q) => ({ questionId: q.questionId })) },
      },
    });
    await logActivity(tx, { groupId, type: "group.updated", actor, data: { changed: ["hiveTypes"] } });
    return type;
  });
}

export const updateHiveTypeInput = z.object({ name: label, archived: z.boolean() }).partial();

/** Rename a hive type, or stop offering it. Hives that use it keep it. */
export async function updateHiveType(groupId: string, typeId: string, patch: z.input<typeof updateHiveTypeInput>, actor?: Actor) {
  const data = updateHiveTypeInput.parse(patch);
  return prisma.$transaction(async (tx) => {
    if (!(await tx.hiveType.findFirst({ where: { id: typeId, groupId } }))) throw notFound("TYPE_NOT_FOUND");
    const type = await tx.hiveType.update({
      where: { id: typeId },
      data: { name: data.name, ...(data.archived === undefined ? {} : { archivedAt: data.archived ? new Date() : null }) },
    });
    await logActivity(tx, { groupId, type: "group.updated", actor, data: { changed: ["hiveTypes"] } });
    return type;
  });
}
