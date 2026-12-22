/** Asset and queen history (area B). */
import { z } from "zod";
import { idSchema } from "@/lib/hive/events";
import { assetHistory, queenTraits } from "@/lib/services/gear";
import { createTRPCRouter, groupProcedure } from "@/trpc/init";

export const gearRouter = createTRPCRouter({
  assetHistory: groupProcedure.input(z.object({ assetId: idSchema })).query(({ ctx, input }) => assetHistory(ctx.group.id, input.assetId)),
  queenTraits: groupProcedure.input(z.object({ queenId: idSchema })).query(({ ctx, input }) => queenTraits(ctx.group.id, input.queenId)),
});
