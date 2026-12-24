/**
 * Wire format of everything a phone sends: POST /api/offline/replay.
 * The same items sit in the phone's queue, so online and offline saving are one path.
 *
 * Request:  { items: Submission[] }            (1..MAX_REPLAY_BATCH, replayed in order)
 * Response: { at, results: SubmissionResult[] } (one per item, same order)
 */
import { z } from "zod";
import { FIRST_COLONY_DAY, hiveEventSchema, idSchema, type HiveEventInput, type HiveEventType } from "./events";

export const MAX_REPLAY_BATCH = 50;

const instant = z.iso.datetime({ offset: true });
const clientId = z.string().regex(/^[0-9A-Za-z_-]{8,64}$/);

export const miteTestSchema = z.object({
  method: z.enum(["wash", "sugar", "drone"]),
  count: z.number().int().min(0).max(5000),
  sampled: z.number().int().min(1).max(5000),
  rate: z.number().min(0),
});

export const varroaValueSchema = z
  .object({ seen: z.enum(["yes", "no"]).optional(), test: miteTestSchema.optional() })
  .refine((v) => v.seen !== undefined || v.test !== undefined, "Empty varroa answer");

export const answerSchema = z.object({
  questionId: idSchema,
  /** A choice's value, a number, or a varroa entry; null = not checked. */
  value: z.union([z.string().max(60), z.number().min(0).max(100_000), varroaValueSchema]).nullable(),
  origin: z.enum(["observed", "carried", "default", "unchecked"]),
  observedAt: instant.nullish(),
});

/** One inspection. The clientId becomes its id, so hive events can name it. */
export const inspectionSchema = z.object({
  clientId,
  colonyId: idSchema,
  tagId: idSchema.nullish(),
  startedAt: instant,
  inspectedAt: instant,
  nextNote: z.string().trim().max(1000).nullish(),
  /** Inspections of this colony whose note was done at this visit. */
  doneNotes: z.array(idSchema).max(100).optional(),
  answers: z.array(answerSchema).max(200),
});
export type InspectionInput = z.infer<typeof inspectionSchema>;

/** A later correction. Answers left out stay as they were. */
export const inspectionPatchSchema = z.object({
  clientId,
  inspectionId: idSchema,
  inspectedAt: instant.optional(),
  nextNote: z.string().trim().max(1000).nullish(),
  answers: z.array(answerSchema).max(200).default([]),
});
export type InspectionPatch = z.infer<typeof inspectionPatchSchema>;

export const actorSchema = z.object({ memberId: z.string().max(64).nullish(), deviceId: z.string().max(64).nullish() });

const base = { groupId: z.string().min(1).max(64), actor: actorSchema };

export const submissionSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("inspection"), input: inspectionSchema }),
  z.object({ ...base, kind: z.literal("inspection.update"), input: inspectionPatchSchema }),
  z.object({ ...base, kind: z.literal("event"), input: hiveEventSchema }),
]);

interface SubmissionBase {
  groupId: string;
  actor: { memberId?: string | null; deviceId?: string | null };
}
export type Submission = SubmissionBase &
  (
    | { kind: "inspection"; input: InspectionInput }
    | { kind: "inspection.update"; input: InspectionPatch }
    | { kind: "event"; input: HiveEventInput }
  );

export interface SubmissionResult {
  clientId: string;
  /** refused: can never succeed as it is, so the phone keeps it with its reason. retry: try again later. */
  status: "created" | "duplicate" | "refused" | "retry";
  reason?: string;
}

export interface ReplayResponse {
  /** Server time after the batch. A snapshot generated later includes it. */
  at: string;
  results: SubmissionResult[];
}

/** Oldest inspection or event accepted, in days. Starting a colony may be older. */
export const MAX_AGE_DAYS = 366;
/** How far ahead a phone's clock may be. */
export const MAX_AHEAD_MS = 5 * 60_000;

/** Whether the time of an inspection or event is acceptable. */
export function acceptableTime(at: string | Date, now: Date, type?: HiveEventType): boolean {
  const t = new Date(at).getTime();
  const first = type === "colony.started" ? Date.parse(FIRST_COLONY_DAY) : now.getTime() - MAX_AGE_DAYS * 86_400_000;
  return t >= first && t <= now.getTime() + MAX_AHEAD_MS;
}
