"use client";

/** A blank tag: put it on a part already here, or go on to register a new one. Works without reception. */
import { nanoid } from "nanoid";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useAssetName } from "@/areas/inspect/text";
import { AppLink, navigate } from "@/components/app/navigation";
import { useActor } from "@/components/group/group-context";
import { action, Card, LoadingScreen, MessageScreen, Screen } from "@/components/hive/screen";
import { Input } from "@/components/ui/input";
import { useHive } from "@/lib/client/hive-store";
import { resolveScan } from "@/lib/hive/resolve";
import { cn } from "@/lib/utils";
import { partHref } from "./open-drafts";
import { partsNumbered, untagged } from "./parts";
import { usePlace } from "./place";

export function AssignScreen({ params }: { params: Record<string, string> }) {
  const t = useTranslations("tags.scan");
  const { data } = useHive();
  const { token } = params;
  const result = resolveScan(data.hive, token);
  const assetId = result.kind === "colony" || result.kind === "asset" ? result.asset.id : null;
  // Assigned here just now, or by another phone meanwhile.
  useEffect(() => {
    if (assetId) void partHref(data, assetId).then((href) => navigate(href, { replace: true }));
  }, [assetId, data]);
  if (result.kind === "blank") return <Assign token={token} />;
  if (assetId) return <LoadingScreen />;
  return <MessageScreen title={t(`${result.kind as "revoked" | "unknown"}.title`)} body={t(`${result.kind as "revoked" | "unknown"}.body`)} />;
}

function Assign({ token }: { token: string }) {
  const t = useTranslations("tags.assign");
  const errors = useTranslations("hive.errors");
  const { data, store } = useHive();
  const actor = useActor();
  const name = useAssetName();
  const place = usePlace();
  const id = useId();
  const free = untagged(data.hive);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const shown = filter.trim() ? partsNumbered(data.hive.assets, filter) : free;

  async function assign(assetId: string) {
    setBusy(true);
    const input = { clientId: nanoid(), at: new Date().toISOString(), type: "tag.assigned" as const, data: { token, assetId } };
    try {
      await store.submit([{ kind: "event", groupId: data.group.id, actor: actor(), input }]);
    } catch {
      setBusy(false);
      toast.error(errors("generic"));
    }
  }

  return (
    <Screen title={t("title")} detail={t("detail")} link={{ href: `/groups/${data.group.id}`, label: t("all") }}>
      <Card title={t("existing")}>
        <label htmlFor={id}>{t("number")}</label>
        <Input id={id} value={filter} onChange={(e) => setFilter(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={12} className="h-[52px] rounded-[10px] text-lg md:text-lg" />
        <p role="status" className="text-sm text-muted-foreground">
          {shown.length === 0 ? t(filter.trim() ? "noMatch" : "allTagged") : filter.trim() ? t("matches", { count: shown.length }) : t("free", { count: shown.length })}
        </p>
        {shown.length > 0 && (
          <ul className="flex flex-col gap-2">
            {shown.map((asset) => (
              <li key={asset.id}>
                <button
                  type="button"
                  disabled={busy}
                  className={cn(action({ kind: "plain" }), "w-full justify-between")}
                  onClick={() => void assign(asset.id)}
                >
                  {name(asset)}
                  <span className="text-sm font-normal">{place(asset)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <AppLink href={`/groups/${data.group.id}/assets/new?token=${token}`} className={action({ kind: free.length ? "plain" : "main" })}>
        {t("new")}
      </AppLink>
    </Screen>
  );
}
