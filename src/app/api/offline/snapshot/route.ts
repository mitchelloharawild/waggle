/** POST /api/offline/snapshot { groupId }: everything a phone keeps for one group (Snapshot in src/lib/hive/types.ts). */
import { DomainError } from "@/lib/errors";
import { isPlausibleGroupId } from "@/lib/ids";
import { buildSnapshot } from "@/lib/services/snapshot";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { groupId?: unknown } | null;
  const groupId = body?.groupId;
  try {
    if (typeof groupId !== "string" || !isPlausibleGroupId(groupId)) throw new DomainError("NOT_FOUND", "GROUP_NOT_FOUND");
    return Response.json(await buildSnapshot(groupId), { headers: noStore });
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") return Response.json({ error: e.reason }, { status: 404, headers: noStore });
    throw e;
  }
}
