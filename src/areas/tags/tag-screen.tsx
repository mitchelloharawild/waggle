"use client";

/** What a scan opens: finds the tag on this phone first, then asks the server only which group it belongs to. */
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { navigate } from "@/components/app/navigation";
import { LoadingScreen, MessageScreen } from "@/components/hive/screen";
import { hiveStore } from "@/lib/client/hive-store";
import { getLocalGroups, touchGroup } from "@/lib/client/local-groups";
import { resolveScan } from "@/lib/hive/resolve";
import { matchGroupByFingerprint } from "@/lib/tags";
import { useTRPCClient } from "@/trpc/client";

type Outcome = "searching" | "join" | "revoked" | "unknown" | "offline";

/** The screen a tag leads to in one group, from what this phone holds. */
async function findIn(groupId: string, token: string): Promise<string | "revoked" | null> {
  const store = hiveStore(groupId);
  await store.load();
  const { data } = store.getView();
  if (!data) return null;
  const result = resolveScan(data.hive, token);
  const base = `/groups/${groupId}`;
  switch (result.kind) {
    case "colony":
      return `${base}/colonies/${result.colony.id}?scanned=${result.asset.id}`;
    case "asset":
      return `${base}/assets/${result.asset.id}`;
    case "blank":
      return `${base}/tags/assign/${token}`;
    case "revoked":
      return "revoked";
    case "unknown":
      return null;
  }
}

export function TagScreen({ token }: { token: string }) {
  const t = useTranslations("tags.scan");
  const client = useTRPCClient();
  const [outcome, setOutcome] = useState<Outcome>("searching");

  useEffect(() => {
    let alive = true;
    const finish = (result: string | "revoked" | null) => {
      if (!alive || result === null) return false;
      if (result === "revoked") setOutcome("revoked");
      else navigate(result, { replace: true });
      return true;
    };
    async function run() {
      const groups = getLocalGroups().map((g) => g.id);
      for (const id of groups) if (finish(await findIn(id, token))) return;
      let resolved;
      try {
        resolved = await client.tags.resolve.query({ token });
      } catch (e) {
        const reason = (e as { data?: { reason?: string } }).data?.reason;
        if (alive) setOutcome(reason === "TAG_REVOKED" ? "revoked" : reason === "TAG_NOT_FOUND" ? "unknown" : "offline");
        return;
      }
      const groupId = matchGroupByFingerprint(resolved.fingerprint, groups) ?? resolved.groupId;
      if (!groupId) {
        if (alive) setOutcome("join");
        return;
      }
      // A tag made since this phone last fetched, or a group that lets a tag join it.
      if (!groups.includes(groupId)) touchGroup({ id: groupId, name: "" });
      await hiveStore(groupId).sync();
      if (!finish(await findIn(groupId, token)) && alive) setOutcome("unknown");
    }
    run().catch(() => alive && setOutcome("offline"));
    return () => {
      alive = false;
    };
  }, [client, token]);

  if (outcome === "searching") return <LoadingScreen />;
  return <MessageScreen title={t(`${outcome}.title`)} body={t(`${outcome}.body`)} />;
}
