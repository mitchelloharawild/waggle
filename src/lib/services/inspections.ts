/** Saving and correcting inspections. */
import { Prisma, type Inspection, type Question } from "@/generated/prisma/client";
import { logActivity } from "@/lib/activity";
import type { Db } from "@/lib/db";
import { DomainError, notFound } from "@/lib/errors";
import { emitEvent } from "@/lib/events";
import { miteRate, type VarroaValue } from "@/lib/hive/answers";
import {
  acceptableTime,
  inspectionPatchSchema,
  inspectionSchema,
  type InspectionInput,
  type InspectionPatch,
} from "@/lib/hive/submission";
import type { QuestionOption } from "@/lib/hive/types";
import { requireGroup } from "@/lib/services/groups";
import { knownMember, type RecordOptions } from "@/lib/services/hive";
import { serializable } from "@/lib/transaction";

type AnswerInput = InspectionInput["answers"][number];

/** Check one answer against its question and return the value to store. */
function checkedValue(question: Question, value: AnswerInput["value"]): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null) return Prisma.DbNull;
  const invalid = () => new DomainError("BAD_REQUEST", "ANSWER_INVALID", `Invalid answer to ${question.key}`);
  switch (question.kind) {
    case "number":
      if (typeof value !== "number") throw invalid();
      return value;
    case "varroa": {
      if (typeof value !== "object") throw invalid();
      const v = value as VarroaValue;
      return { ...v, ...(v.test ? { test: { ...v.test, rate: miteRate(v.test.count, v.test.sampled) } } : {}) } as Prisma.InputJsonValue;
    }
    default:
      // Options may have been edited while the phone was out of reception, so only the shape is checked.
      if (typeof value !== "string") throw invalid();
      return value;
  }
}

/** The group's questions by id, archived ones included. */
async function questionMap(db: Db, groupId: string, answers: AnswerInput[]): Promise<Map<string, Question>> {
  const questions = await db.question.findMany({ where: { groupId, id: { in: answers.map((a) => a.questionId) } } });
  const byId = new Map(questions.map((q) => [q.id, q]));
  if (answers.some((a) => !byId.has(a.questionId))) throw notFound("QUESTION_NOT_FOUND");
  return byId;
}

function answerRow(question: Question, a: AnswerInput) {
  return {
    questionId: question.id,
    value: checkedValue(question, a.value),
    origin: a.value === null ? "unchecked" : a.origin,
    observedAt: a.observedAt ?? null,
    label: question.label,
    options: question.options === null ? Prisma.DbNull : (question.options as unknown as QuestionOption[] as unknown as Prisma.InputJsonValue),
  };
}

/** Save an inspection. Sending the same clientId again changes nothing. */
export async function saveInspection(raw: InspectionInput, opts: RecordOptions): Promise<{ inspection: Inspection; duplicate: boolean }> {
  const input = inspectionSchema.parse(raw);
  const now = opts.now ?? new Date();
  if (!acceptableTime(input.inspectedAt, now) || !acceptableTime(input.startedAt, now)) {
    throw new DomainError("BAD_REQUEST", "TIME_OUT_OF_RANGE");
  }
  const group = await requireGroup(opts.groupId);

  const result = await serializable(async (tx) => {
    const existing = await tx.inspection.findUnique({ where: { clientId: input.clientId }, include: { colony: true } });
    if (existing) {
      if (existing.colony.groupId !== group.id) throw new DomainError("CONFLICT", "ID_TAKEN");
      return { inspection: existing as Inspection, colony: existing.colony, questions: null, duplicate: true };
    }
    const colony = await tx.colony.findFirst({ where: { id: input.colonyId, groupId: group.id } });
    if (!colony) throw notFound("COLONY_NOT_FOUND");
    if (colony.endedAt && new Date(input.inspectedAt) > colony.endedAt) throw new DomainError("CONFLICT", "COLONY_ENDED");
    const [questions, memberId, tag] = await Promise.all([
      questionMap(tx, group.id, input.answers),
      knownMember(tx, group.id, opts.actor?.memberId),
      input.tagId ? tx.tag.findFirst({ where: { id: input.tagId, groupId: group.id }, select: { id: true } }) : null,
    ]);
    const inspection = await tx.inspection.create({
      data: {
        id: input.clientId,
        clientId: input.clientId,
        colonyId: colony.id,
        memberId,
        deviceId: opts.actor?.deviceId ?? null,
        tagId: tag?.id ?? null,
        startedAt: input.startedAt,
        inspectedAt: input.inspectedAt,
        createdAt: now,
        nextNote: input.nextNote || null,
        answers: { createMany: { data: input.answers.map((a) => answerRow(questions.get(a.questionId)!, a)) } },
      },
    });
    if (input.doneNotes?.length) {
      await tx.inspection.updateMany({
        where: { id: { in: input.doneNotes }, colonyId: colony.id, nextNote: { not: null }, noteDoneAt: null },
        data: { noteDoneAt: input.inspectedAt },
      });
    }
    if (tag) await tx.tag.update({ where: { id: tag.id }, data: { lastUsedAt: now } });
    await logActivity(tx, {
      groupId: group.id,
      type: "inspection.created",
      actor: { memberId, deviceId: opts.actor?.deviceId },
      colonyId: colony.id,
      data: { inspectionId: inspection.id, colony: colony.name },
    });
    return { inspection, colony, questions, duplicate: false };
  });

  const { questions } = result;
  if (questions) {
    await emitEvent("inspection.created", {
      group,
      data: {
        colony: { id: result.colony.id, name: result.colony.name },
        inspection: {
          id: result.inspection.id,
          inspectedAt: result.inspection.inspectedAt.toISOString(),
          nextNote: result.inspection.nextNote,
          answers: input.answers.map((a) => {
            const question = questions.get(a.questionId)!;
            return { questionId: a.questionId, key: question.key, question: question.label, value: a.value, origin: a.origin };
          }),
        },
      },
    });
  }
  return { inspection: result.inspection, duplicate: result.duplicate };
}

/** Correct a saved inspection. Sending the same clientId again changes nothing. Edited answers keep the wording they were asked with. */
export async function updateInspection(raw: InspectionPatch, opts: RecordOptions): Promise<Inspection> {
  const patch = inspectionPatchSchema.parse(raw);
  const now = opts.now ?? new Date();
  if (patch.inspectedAt && !acceptableTime(patch.inspectedAt, now)) throw new DomainError("BAD_REQUEST", "TIME_OUT_OF_RANGE");
  const group = await requireGroup(opts.groupId);
  return serializable(async (tx) => {
    const before = await tx.inspection.findFirst({
      where: { id: patch.inspectionId, deletedAt: null, colony: { groupId: group.id } },
      include: { answers: true, colony: true },
    });
    if (!before) throw notFound("INSPECTION_NOT_FOUND");
    if (await tx.inspectionEdit.findUnique({ where: { clientId: patch.clientId } })) return before;
    await tx.inspectionEdit.create({ data: { clientId: patch.clientId, inspectionId: before.id, createdAt: now } });
    const questions = await questionMap(tx, group.id, patch.answers);
    for (const a of patch.answers) {
      const question = questions.get(a.questionId)!;
      const row = answerRow(question, a);
      await tx.answer.upsert({
        where: { inspectionId_questionId: { inspectionId: before.id, questionId: question.id } },
        create: { ...row, inspectionId: before.id },
        update: { value: row.value, origin: row.origin, observedAt: row.observedAt },
      });
    }
    const inspection = await tx.inspection.update({
      where: { id: before.id },
      data: {
        ...(patch.inspectedAt ? { inspectedAt: patch.inspectedAt } : {}),
        ...(patch.nextNote !== undefined ? { nextNote: patch.nextNote || null } : {}),
      },
    });
    await logActivity(tx, {
      groupId: group.id,
      type: "inspection.updated",
      actor: { memberId: await knownMember(tx, group.id, opts.actor?.memberId), deviceId: opts.actor?.deviceId },
      colonyId: before.colonyId,
      data: { inspectionId: before.id, colony: before.colony.name },
    });
    return inspection;
  });
}
