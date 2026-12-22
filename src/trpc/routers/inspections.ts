/** Inspection history (area A). Saving goes through the phone's queue instead. */
import { z } from "zod";
import { idSchema } from "@/lib/hive/events";
import { colonyHistory, colonyTrends, getInspection } from "@/lib/services/inspection-history";
import { createTRPCRouter, groupProcedure } from "@/trpc/init";

export const inspectionsRouter = createTRPCRouter({
  get: groupProcedure.input(z.object({ inspectionId: idSchema })).query(({ ctx, input }) => getInspection(ctx.group.id, input.inspectionId)),
  history: groupProcedure
    .input(
      z.object({
        colonyId: idSchema,
        limit: z.number().int().min(1).max(50).default(20),
        cursor: z.object({ at: z.iso.datetime({ offset: true }), seen: z.array(idSchema).max(200) }).nullish(),
      }),
    )
    .query(({ ctx, input }) => colonyHistory(ctx.group.id, input)),
  trends: groupProcedure.input(z.object({ colonyId: idSchema })).query(({ ctx, input }) => colonyTrends(ctx.group.id, input.colonyId)),
});
