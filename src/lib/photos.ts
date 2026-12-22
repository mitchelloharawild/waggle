/** What a photo belongs to, and the limits phones and the server share. */
import { z } from "zod";
import { idSchema } from "@/lib/hive/events";

/** Longest side after resizing, in pixels. */
export const PHOTO_SIDE = 1600;

/** The record a photo belongs to. An answer is named by its inspection and question. */
export const photoTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("inspection"), id: idSchema }),
  z.object({ kind: z.literal("answer"), id: idSchema, questionId: idSchema }),
  z.object({ kind: z.literal("event"), id: idSchema }),
  z.object({ kind: z.literal("queen"), id: idSchema }),
  z.object({ kind: z.literal("asset"), id: idSchema }),
]);
export type PhotoTarget = z.infer<typeof photoTargetSchema>;

/** Sent beside the picture, in the X-Photo header. */
export const photoMetaSchema = z.object({
  clientId: z.string().regex(/^[0-9A-Za-z_-]{8,64}$/),
  target: photoTargetSchema,
  takenAt: z.iso.datetime({ offset: true }),
});
export type PhotoMeta = z.infer<typeof photoMetaSchema>;

export interface PhotoRow {
  id: string;
  target: PhotoTarget;
  width: number;
  height: number;
  takenAt: string;
  /** A small copy as a data address, for the latest inspection of each colony. */
  thumb?: string;
}

/** Whether two photos belong to the same record. */
export function sameTarget(a: PhotoTarget, b: PhotoTarget): boolean {
  return a.kind === b.kind && a.id === b.id && (a.kind !== "answer" || a.questionId === (b as typeof a).questionId);
}
