/** Inspections begun but not saved on this phone, and where a scanned part leads. */
import { nanoid } from "nanoid";
import { draftKey } from "@/areas/inspect/draft";
import type { InspectionDraft } from "@/areas/inspect/form-model";
import { offlineDb, type Draft } from "@/lib/client/offline-db";
import { colonyOf } from "@/lib/hive/resolve";
import type { Snapshot } from "@/lib/hive/types";

/** Open drafts of living colonies, the latest first. */
export async function openDrafts(data: Snapshot): Promise<InspectionDraft[]> {
  const rows = await (await offlineDb()).getAllFromIndex("drafts", "groupId", data.group.id);
  return data.hive.colonies
    .filter((c) => !c.endedAt)
    .flatMap((c) => rows.find((r) => r.key === draftKey(data.group.id, c.id)) ?? [])
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((r) => r.data as InspectionDraft);
}

/** Drafts that can no longer be saved, because their colony has ended or is not there. */
export const abandonedDrafts = (data: Snapshot, drafts: Draft[]) =>
  drafts.filter((d) => !data.hive.colonies.some((c) => c.id === (d.data as InspectionDraft).colonyId && !c.endedAt));

/** Whether a draft already adds a part. */
export const draftAdds = (draft: InspectionDraft, assetId: string) =>
  draft.events.some((e) => e.type === "box.added" && e.data.part.assetId === assetId);

/** Add a part to the hive in an open inspection. It is saved with the inspection. */
export async function addToDraft(groupId: string, colonyId: string, assetId: string): Promise<void> {
  const tx = (await offlineDb()).transaction("drafts", "readwrite");
  const row = await tx.store.get(draftKey(groupId, colonyId));
  const draft = row?.data as InspectionDraft | undefined;
  if (!row || !draft) throw new Error("The draft is gone");
  if (!draftAdds(draft, assetId)) {
    const { startedAt, inspectionId } = draft;
    const added = { clientId: nanoid(), type: "box.added" as const, at: startedAt, colonyId, inspectionId, data: { part: { assetId } } };
    await tx.store.put({ ...row, updatedAt: new Date().toISOString(), data: { ...draft, events: [...draft.events, added] } });
  }
  await tx.done;
}

/** The screen a scanned part opens: its colony, an offer to add a spare one to an open inspection, or the part. */
export async function partHref(data: Snapshot, assetId: string): Promise<string> {
  const base = `/groups/${data.group.id}`;
  const colony = colonyOf(data.hive, assetId);
  if (colony) return `${base}/colonies/${colony.id}?scanned=${assetId}`;
  const drafts = await openDrafts(data).catch(() => []);
  return drafts.length ? `${base}/scan?asset=${assetId}` : `${base}/assets/${assetId}?scanned=1`;
}
