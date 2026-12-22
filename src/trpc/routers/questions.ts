/** The question editor and hive types. */
import { z } from "zod";
import {
  createHiveType,
  createHiveTypeInput,
  createQuestion,
  createQuestionInput,
  reorderQuestions,
  setQuestionArchived,
  updateHiveType,
  updateHiveTypeInput,
  updateQuestion,
  updateQuestionInput,
} from "@/lib/services/questions";
import { createTRPCRouter, groupProcedure } from "@/trpc/init";

const id = z.string().min(1).max(64);

export const questionsRouter = createTRPCRouter({
  create: groupProcedure
    .input(z.object({ question: createQuestionInput }))
    .mutation(({ ctx, input }) => createQuestion(ctx.group.id, input.question, ctx.actor)),
  update: groupProcedure
    .input(z.object({ questionId: id, patch: updateQuestionInput }))
    .mutation(({ ctx, input }) => updateQuestion(ctx.group.id, input.questionId, input.patch, ctx.actor)),
  setArchived: groupProcedure
    .input(z.object({ questionId: id, archived: z.boolean() }))
    .mutation(({ ctx, input }) => setQuestionArchived(ctx.group.id, input.questionId, input.archived, ctx.actor)),
  reorder: groupProcedure
    .input(z.object({ sectionId: id, questionIds: z.array(id).max(1000) }))
    .mutation(({ ctx, input }) => reorderQuestions(ctx.group.id, input.sectionId, input.questionIds, ctx.actor)),
  createType: groupProcedure
    .input(z.object({ type: createHiveTypeInput }))
    .mutation(({ ctx, input }) => createHiveType(ctx.group.id, input.type, ctx.actor)),
  updateType: groupProcedure
    .input(z.object({ typeId: id, patch: updateHiveTypeInput }))
    .mutation(({ ctx, input }) => updateHiveType(ctx.group.id, input.typeId, input.patch, ctx.actor)),
});
