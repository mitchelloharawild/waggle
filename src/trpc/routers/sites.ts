/** Sites, their timing and the weather behind it. */
import { z } from "zod";
import { suggestStages } from "@/lib/hive/schedule";
import { createSite, createSiteInput, setSiteArchived, updateSite, updateSiteInput } from "@/lib/services/sites";
import { assertLocationsAllowed, currentWeather } from "@/lib/services/weather";
import { weatherCell } from "@/lib/weather";
import { createTRPCRouter, groupProcedure } from "@/trpc/init";

const siteId = z.string().min(1).max(64);

export const sitesRouter = createTRPCRouter({
  create: groupProcedure.input(z.object({ site: createSiteInput })).mutation(async ({ ctx, input }) => {
    const { lat, lon } = input.site;
    if (lat != null && lon != null) await assertLocationsAllowed(ctx.clientIp, [{ lat, lon }]);
    const site = await createSite(ctx.group.id, input.site, ctx.actor);
    // The phone's next copy then has the forecast.
    if (site.lat !== null && site.lon !== null) await currentWeather("forecast", weatherCell(site.lat, site.lon));
    return site;
  }),
  update: groupProcedure.input(z.object({ siteId, patch: updateSiteInput })).mutation(async ({ ctx, input }) => {
    const { lat, lon } = input.patch;
    const located = lat != null && lon != null;
    if (located) await assertLocationsAllowed(ctx.clientIp, [{ lat, lon }]);
    const site = await updateSite(ctx.group.id, input.siteId, input.patch, ctx.actor);
    if (located) await currentWeather("forecast", weatherCell(lat, lon));
    return site;
  }),
  setArchived: groupProcedure
    .input(z.object({ siteId, archived: z.boolean() }))
    .mutation(({ ctx, input }) => setSiteArchived(ctx.group.id, input.siteId, input.archived, ctx.actor)),
  /** The seasons for a location from its usual temperatures, or null when they are not known. A mutation keeps the location out of the address. */
  suggestStages: groupProcedure
    .input(z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }))
    .mutation(async ({ ctx, input }) => {
      await assertLocationsAllowed(ctx.clientIp, [{ lat: input.lat, lon: input.lon }]);
      const highs = await currentWeather("climate", weatherCell(input.lat, input.lon));
      return highs && { stages: suggestStages(highs), highs };
    }),
});
