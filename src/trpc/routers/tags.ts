/** Tags. Creating, replacing and revoking need the settings PIN when one is set. */
import { z } from "zod";
import {
  createTags,
  createTagsInput,
  listTags,
  printableTags,
  resolveTag,
  revokeTag,
  rotateTag,
  tagTokenSchema,
  updateTag,
  updateTagInput,
} from "@/lib/services/tags";
import { baseProcedure, createTRPCRouter, groupPinProcedure, groupProcedure } from "@/trpc/init";

const tagId = z.string().min(1).max(64);

export const tagsRouter = createTRPCRouter({
  list: groupProcedure.query(({ ctx }) => listTags(ctx.group.id)),
  printable: groupProcedure.query(({ ctx }) => printableTags(ctx.group.id)),
  create: groupPinProcedure
    .input(z.object({ tags: createTagsInput }))
    .mutation(({ ctx, input }) => createTags(ctx.group.id, input.tags, ctx.actor)),
  revoke: groupPinProcedure.input(z.object({ tagId })).mutation(({ ctx, input }) => revokeTag(ctx.group.id, input.tagId, ctx.actor)),
  rotate: groupPinProcedure.input(z.object({ tagId })).mutation(({ ctx, input }) => rotateTag(ctx.group.id, input.tagId, ctx.actor)),
  update: groupProcedure
    .input(z.object({ tagId, patch: updateTagInput }))
    .mutation(({ ctx, input }) => updateTag(ctx.group.id, input.tagId, input.patch, ctx.actor)),
  /** Public: tells a device whether it knows the tag's group, and nothing else. */
  resolve: baseProcedure.input(z.object({ token: tagTokenSchema })).query(({ input }) => resolveTag(input.token)),
});
