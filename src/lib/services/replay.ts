/** Handle one item sent by a phone. Contract in src/lib/hive/submission.ts. */
import { ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { submissionSchema, type Submission, type SubmissionResult } from "@/lib/hive/submission";
import { recordEvent } from "@/lib/services/hive";
import { saveInspection, updateInspection } from "@/lib/services/inspections";

/** Database errors that come back every time: a value too long, a missing row, a broken constraint. */
const PERMANENT = new Set(["P2000", "P2003", "P2004", "P2011", "P2020", "P2025"]);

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
    // Asking again would hold up everything recorded after it.
    if (e instanceof Prisma.PrismaClientValidationError || (e instanceof Prisma.PrismaClientKnownRequestError && PERMANENT.has(e.code))) {
      return { clientId, status: "refused", reason: "INVALID_ITEM" };
    }
    return { clientId, status: "retry", reason: "SERVER_ERROR" };
  }
}
