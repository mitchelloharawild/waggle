/** GET and POST /api/v1/groups/{gid}/inspections: list inspections, or record one. */
import { handle, json, readJson, requireApiGroup } from "@/lib/integrations/api";
import { createApiInspection, createInspectionBody, listInspections, listInspectionsQuery } from "@/lib/integrations/api-hives";
import { buildSnapshot } from "@/lib/services/snapshot";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/groups/[gid]/inspections">) {
  return handle(async () => {
    const { gid } = await ctx.params;
    const group = await requireApiGroup(request, gid);
    const query = listInspectionsQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    return json(await listInspections(group.id, query));
  });
}

export async function POST(request: Request, ctx: RouteContext<"/api/v1/groups/[gid]/inspections">) {
  return handle(async () => {
    const { gid } = await ctx.params;
    const group = await requireApiGroup(request, gid);
    const body = await readJson(request, createInspectionBody);
    const now = new Date();
    const { inspection, duplicate } = await createApiInspection(group.id, await buildSnapshot(group.id, now), body, now);
    const { inspections } = await listInspections(group.id, { limit: 1 }, inspection.id);
    return json({ inspection: inspections[0] ?? null }, { status: duplicate ? 200 : 201 });
  });
}
