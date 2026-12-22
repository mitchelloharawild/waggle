"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useErrorMessage } from "@/components/group/group-context";
import { useHive } from "@/lib/client/hive-store";

/** Run a change on the server, fetch the new copy, and show what went wrong. Resolves to whether it worked. */
export function useSave() {
  const { store } = useHive();
  const errorMessage = useErrorMessage();
  const [busy, setBusy] = useState(false);
  async function save(change: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    try {
      await change();
      await store.refresh();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, save };
}
