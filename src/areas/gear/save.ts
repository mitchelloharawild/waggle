"use client";

/** Saving changes from a screen. They show at once and are sent when there is reception. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useActor } from "@/components/group/group-context";
import { useHive } from "@/lib/client/hive-store";
import type { Snapshot } from "@/lib/hive/types";
import { toEvents, type Change } from "./changes";

export function useSaveChanges() {
  const { data, store } = useHive();
  const actor = useActor();
  const t = useTranslations("gear.saved");
  const errors = useTranslations("hive.errors");
  // The group as it was when saving began, so a form does not react to its own changes.
  const [before, setBefore] = useState<Snapshot | null>(null);
  const save = async (changes: Change[], at: string): Promise<boolean> => {
    setBefore(data);
    try {
      const groupId = data.group.id;
      await store.submit(toEvents(changes, at).map((input) => ({ groupId, actor: actor(), kind: "event" as const, input })));
      toast.success(t(navigator.onLine ? "saved" : "savedOffline"));
      return true;
    } catch {
      setBefore(null);
      toast.error(errors("generic"));
      return false;
    }
  };
  /** Call after saving when the screen stays open. */
  const settle = () => setBefore(null);
  return { data: before ?? data, busy: before !== null, save, settle };
}
