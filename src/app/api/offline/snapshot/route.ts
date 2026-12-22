/** POST /api/offline/snapshot { groupId }: everything a phone keeps for one group (Snapshot in src/lib/hive/types.ts). */
import { after } from "next/server";
import { DomainError } from "@/lib/errors";
import { isPlausibleGroupId } from "@/lib/ids";
import { buildSnapshot } from "@/lib/services/snapshot";
import { refreshForecasts } from "@/lib/services/weather";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { groupId?: unknown } | null;
  const groupId = body?.groupId;
  try {
    if (typeof groupId !== "string" || !isPlausibleGroupId(groupId)) throw new DomainError("NOT_FOUND", "GROUP_NOT_FOUND");
    const snapshot = await buildSnapshot(groupId);
    // An old forecast is fetched once this answer is out, for the phone's next copy.
    after(() => refreshForecasts({ groupId }));
    return Response.json(snapshot, { headers: noStore });
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") return Response.json({ error: e.reason }, { status: 404, headers: noStore });
    throw e;
  }
}
