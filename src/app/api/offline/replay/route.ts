/** POST /api/offline/replay: everything phones save, online or queued. Contract in src/lib/hive/submission.ts. */
import "@/lib/integrations/listeners";
import { MAX_REPLAY_BATCH, type ReplayResponse, type SubmissionResult } from "@/lib/hive/submission";
import { replaySubmission } from "@/lib/services/replay";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "INVALID_BODY" }, { status: 400, headers: noStore });
  }
  const items = (body as { items?: unknown })?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_REPLAY_BATCH) {
    return Response.json({ error: "INVALID_BODY" }, { status: 400, headers: noStore });
  }
  // In order: later items may refer to rows the earlier ones create.
  const results: SubmissionResult[] = [];
  for (const item of items) {
    const result = await replaySubmission(item);
    results.push(result);
    // Nothing after a server failure is tried, so the order holds next time.
    if (result.status === "retry") break;
  }
  return Response.json({ at: new Date().toISOString(), results } satisfies ReplayResponse, { headers: noStore });
}
