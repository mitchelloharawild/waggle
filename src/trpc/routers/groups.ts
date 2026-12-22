/** Groups, members and activity. */
import { z } from "zod";
import { listActivity } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import {
  assertSettingsPin,
  createGroup,
  createGroupInput,
  getGroupWithMembers,
  setSettingsPin,
  softDeleteGroup,
  toPublicGroup,
  updateGroup,
  updateGroupInput,
} from "@/lib/services/groups";
import {
  addMember,
  addMemberInput,
  setMemberArchived,
  updateMember,
  updateMemberInput,
} from "@/lib/services/members";
import { exportGroup, importGroup } from "@/lib/services/portability";
import { actorInput, baseProcedure, createTRPCRouter, groupPinProcedure, groupProcedure } from "@/trpc/init";

const id = z.string().min(1).max(64);
const pageInput = { limit: z.number().int().min(1).max(200).optional(), cursor: z.string().nullish() };

const membersRouter = createTRPCRouter({
  add: groupProcedure
    .input(addMemberInput)
    .mutation(({ ctx, input }) => addMember(ctx.group.id, { name: input.name, colour: input.colour }, ctx.actor)),
  update: groupProcedure
    .input(z.object({ memberId: id, patch: updateMemberInput }))
    .mutation(({ ctx, input }) => updateMember(ctx.group.id, input.memberId, input.patch, ctx.actor)),
  setArchived: groupProcedure
    .input(z.object({ memberId: id, archived: z.boolean() }))
    .mutation(({ ctx, input }) => setMemberArchived(ctx.group.id, input.memberId, input.archived, ctx.actor)),
});

const activityRouter = createTRPCRouter({
  list: groupProcedure
    .input(z.object({ colonyId: id.optional(), ...pageInput }))
    .query(({ ctx, input }) => listActivity(prisma, { ...input, groupId: ctx.group.id })),
});

export const groupsRouter = createTRPCRouter({
  /** Instance-wide flags the group UI needs (no secrets). */
  config: baseProcedure.query(() => ({ enableGroupDeletion: env().ENABLE_GROUP_DELETION })),
  /** Create a group with initial members. Returns the group (no PIN hash) with members. */
  create: baseProcedure
    .input(createGroupInput.extend({ actor: actorInput }))
    .mutation(async ({ input }) => {
      const { actor, ...data } = input;
      const group = await createGroup(data, actor ?? undefined);
      return toPublicGroup(group);
    }),
  /**
   * Create a new group from an export file (src/lib/services/portability.ts).
   * `data` is the parsed JSON; it's validated by the service. Rate limited in
   * src/proxy.ts.
   */
  import: baseProcedure
    .input(z.object({ data: z.unknown(), actor: actorInput }))
    .mutation(({ ctx, input }) =>
      // The actor's memberId belongs to another group (or instance): keep only the device.
      importGroup(input.data, { deviceId: input.actor?.deviceId ?? null }, ctx.clientIp),
    ),
  /** The portable JSON export of the group. A mutation so the PIN isn't sent in a URL. */
  export: groupPinProcedure
    .input(z.object({ photos: z.boolean().optional() }))
    .mutation(({ ctx, input }) => exportGroup(ctx.group.id, { photos: input.photos })),
  /** The group with all members (archived included). */
  get: groupProcedure.query(async ({ ctx }) => toPublicGroup(await getGroupWithMembers(ctx.group.id))),
  /** Names of known groups, for the "recent groups" list. Unknown/deleted ids are omitted. */
  getMany: baseProcedure
    .input(z.object({ groupIds: z.array(id).max(100) }))
    .query(async ({ input }) =>
      prisma.group.findMany({
        where: { id: { in: input.groupIds }, deletedAt: null },
        select: { id: true, name: true },
      }),
    ),
  update: groupProcedure
    .input(z.object({ patch: updateGroupInput, pin: z.string().max(16).nullish() }))
    .mutation(async ({ ctx, input }) =>
      toPublicGroup(
        await updateGroup(ctx.group.id, input.patch, { actor: ctx.actor, pin: input.pin, client: ctx.clientIp }),
      ),
    ),
  /**
   * Check a settings PIN (throws FORBIDDEN PIN_INVALID / PIN_REQUIRED, or
   * TOO_MANY_REQUESTS PIN_LOCKED after repeated wrong PINs).
   */
  verifyPin: groupProcedure
    .input(z.object({ pin: z.string().max(16) }))
    .mutation(async ({ ctx, input }) => {
      await assertSettingsPin(ctx.group, input.pin, { client: ctx.clientIp });
      return true;
    }),
  setPin: groupProcedure
    .input(z.object({ currentPin: z.string().max(16).nullish(), newPin: z.string().max(16).nullable() }))
    .mutation(async ({ ctx, input }) => toPublicGroup(await setSettingsPin(ctx.group.id, input, ctx.actor, { client: ctx.clientIp }))),
  delete: groupProcedure
    .input(z.object({ pin: z.string().max(16).nullish() }))
    .mutation(async ({ ctx, input }) => {
      await softDeleteGroup(ctx.group.id, { actor: ctx.actor, pin: input.pin, client: ctx.clientIp });
      return { ok: true as const };
    }),
  members: membersRouter,
  activity: activityRouter,
});
