/** Sites and their timing. */
import { z } from "zod";
import { createSite, createSiteInput, setSiteArchived, updateSite, updateSiteInput } from "@/lib/services/sites";
import { createTRPCRouter, groupProcedure } from "@/trpc/init";

const siteId = z.string().min(1).max(64);

export const sitesRouter = createTRPCRouter({
  create: groupProcedure
    .input(z.object({ site: createSiteInput }))
    .mutation(({ ctx, input }) => createSite(ctx.group.id, input.site, ctx.actor)),
  update: groupProcedure
    .input(z.object({ siteId, patch: updateSiteInput }))
    .mutation(({ ctx, input }) => updateSite(ctx.group.id, input.siteId, input.patch, ctx.actor)),
  setArchived: groupProcedure
    .input(z.object({ siteId, archived: z.boolean() }))
    .mutation(({ ctx, input }) => setSiteArchived(ctx.group.id, input.siteId, input.archived, ctx.actor)),
});
