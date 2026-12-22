/** GET /api/v1/groups/{gid}/colonies/{colonyId}: one colony with its parts, answers and sensors. */
import { handle, json, requireApiGroup } from "@/lib/integrations/api";
import { presentColonyDetail } from "@/lib/integrations/api-hives";
import { buildSnapshot } from "@/lib/services/snapshot";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/groups/[gid]/colonies/[colonyId]">) {
  return handle(async () => {
    const { gid, colonyId } = await ctx.params;
    const group = await requireApiGroup(request, gid);
    const now = new Date();
    return json({ colony: presentColonyDetail(await buildSnapshot(group.id, now), colonyId, now) });
  });
}
