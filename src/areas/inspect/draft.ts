"use client";

/** The unsaved inspection of a colony, kept on this phone after each change. */
import { nanoid } from "nanoid";
import { useCallback, useEffect, useRef, useState } from "react";
import { offlineDb } from "@/lib/client/offline-db";
import type { InspectionDraft } from "./form-model";

export const draftKey = (groupId: string, colonyId: string) => `inspection:${groupId}:${colonyId}`;

/** The stored draft of a colony, or null. */
export async function readDraft(groupId: string, colonyId: string): Promise<InspectionDraft | null> {
  const stored = await (await offlineDb()).get("drafts", draftKey(groupId, colonyId));
  return (stored?.data as InspectionDraft | undefined) ?? null;
}

/** Open a colony's draft, or start one. Nothing is stored until the first change. */
export function useDraft(groupId: string, colonyId: string, tagId: string | null) {
  const [draft, setDraft] = useState<InspectionDraft | null>(null);
  const [stored, setStored] = useState(false);
  const current = useRef<InspectionDraft | null>(null);

  const start = useCallback(() => {
    current.current = {
      colonyId,
      inspectionId: nanoid(),
      startedAt: new Date().toISOString(),
      tagId,
      touched: {},
      marked: [],
      note: "",
      events: [],
    };
    setDraft(current.current);
    setStored(false);
  }, [colonyId, tagId]);

  useEffect(() => {
    let alive = true;
    readDraft(groupId, colonyId)
      .catch(() => null)
      .then((found) => {
        if (!alive || current.current) return;
        if (!found) return start();
        current.current = found;
        setDraft(found);
        setStored(true);
      });
    return () => {
      alive = false;
    };
  }, [groupId, colonyId, start]);

  // Another tab, such as one opened by scanning a box, may have changed, saved or discarded it.
  useEffect(() => {
    const again = async () => {
      const before = current.current;
      if (document.visibilityState !== "visible" || !stored || !before) return;
      const found = await readDraft(groupId, colonyId);
      if (current.current !== before) return;
      if (!found) return start();
      current.current = found;
      setDraft(found);
    };
    const listener = () => void again().catch(() => {});
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  }, [groupId, colonyId, stored, start]);

  /** Change the draft and store it. */
  const change = useCallback(
    async (patch: Partial<InspectionDraft>) => {
      if (!current.current) return;
      const { touched, events, note, doneNotes } = current.current;
      // The visit starts at the first change, not when the form was opened.
      const untouched = !stored && !note && !doneNotes?.length && events.length === 0 && Object.keys(touched).length === 0;
      const startedAt = untouched ? new Date().toISOString() : current.current.startedAt;
      const data = { ...current.current, startedAt, ...patch };
      if (untouched) data.events = data.events.map((e) => ({ ...e, at: startedAt }));
      current.current = data;
      setDraft(data);
      const db = await offlineDb();
      // A draft that was saved or discarded meanwhile stays gone.
      if (current.current?.inspectionId !== data.inspectionId) return;
      await db.put("drafts", { key: draftKey(groupId, colonyId), groupId, updatedAt: new Date().toISOString(), data: current.current });
      setStored(true);
    },
    [groupId, colonyId, stored],
  );

  /** Remove the stored draft. */
  const clear = useCallback(async () => {
    current.current = null;
    await (await offlineDb()).delete("drafts", draftKey(groupId, colonyId));
  }, [groupId, colonyId]);

  return { draft, stored, change, clear, start };
}
