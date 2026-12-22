/** GET /api/v1/groups/{gid}/colonies: colonies by name. `?ended=true` includes ended ones. */
import { handle, json, requireApiGroup } from "@/lib/integrations/api";
import { presentColonies } from "@/lib/integrations/api-hives";
import { buildSnapshot } from "@/lib/services/snapshot";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/groups/[gid]/colonies">) {
  return handle(async () => {
    const { gid } = await ctx.params;
    const group = await requireApiGroup(request, gid);
    const now = new Date();
    const ended = new URL(request.url).searchParams.get("ended") === "true";
    return json({ colonies: presentColonies(await buildSnapshot(group.id, now), { ended, now }) });
  });
}
