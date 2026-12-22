/** Handle one item sent by a phone. Contract in src/lib/hive/submission.ts. */
import { ZodError } from "zod";
import { DomainError } from "@/lib/errors";
import { submissionSchema, type Submission, type SubmissionResult } from "@/lib/hive/submission";
import { recordEvent } from "@/lib/services/hive";
import { saveInspection, updateInspection } from "@/lib/services/inspections";

/** Record one submission. Never throws: a refusal says why, a server failure asks to try again. */
export async function replaySubmission(raw: unknown, now = new Date()): Promise<SubmissionResult> {
  const sent = (raw as { input?: { clientId?: unknown } } | null)?.input?.clientId;
  const clientId = typeof sent === "string" ? sent.slice(0, 64) : "";
  const parsed = submissionSchema.safeParse(raw);
  if (!parsed.success) return { clientId, status: "refused", reason: "INVALID_ITEM" };
  const item = parsed.data as Submission;
  const opts = { groupId: item.groupId, actor: item.actor, now };
  try {
    switch (item.kind) {
      case "inspection": {
        const { duplicate } = await saveInspection(item.input, opts);
        return { clientId, status: duplicate ? "duplicate" : "created" };
      }
      case "inspection.update":
        await updateInspection(item.input, opts);
        return { clientId, status: "created" };
      case "event": {
        const { duplicate } = await recordEvent(item.input, opts);
        return { clientId, status: duplicate ? "duplicate" : "created" };
      }
    }
  } catch (e) {
    if (e instanceof DomainError) return { clientId, status: "refused", reason: e.reason };
    if (e instanceof ZodError) return { clientId, status: "refused", reason: "INVALID_ITEM" };
    console.error("[replay] failed", e);
    return { clientId, status: "retry", reason: "SERVER_ERROR" };
  }
}
