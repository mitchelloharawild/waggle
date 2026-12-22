"use client";

/** The scanner, and the offer to add a spare part to an inspection that is open. */
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { InspectionDraft } from "@/areas/inspect/form-model";
import { useAssetName } from "@/areas/inspect/text";
import { AppLink, navigate, useLocation } from "@/components/app/navigation";
import { action, LoadingScreen, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { stackOf } from "@/lib/hive/events";
import { mixedFrames } from "@/lib/hive/resolve";
import type { AssetRow } from "@/lib/hive/types";
import { addToDraft, draftAdds, openDrafts, partHref } from "./open-drafts";
import { usePlace } from "./place";
import { TagScanner } from "./tag-scanner";

export function ScanScreen() {
  const t = useTranslations("tags.scanner");
  const { data } = useHive();
  const base = `/groups/${data.group.id}`;
  const assetId = useLocation()?.searchParams.get("asset");
  if (assetId) {
    const asset = data.hive.assets.find((a) => a.id === assetId);
    return asset ? <Offer key={assetId} asset={asset} /> : <MessageScreen title={t("noPart")} />;
  }
  return (
    <Screen title={t("title")} link={{ href: base, label: t("all") }}>
      <TagScanner
        onAsset={(id) => void partHref(data, id).then((href) => navigate(href, { replace: true }))}
        onBlank={(token) => navigate(`${base}/tags/assign/${token}`, { replace: true })}
        onCancel={() => navigate(base)}
      />
    </Screen>
  );
}

function Offer({ asset }: { asset: AssetRow }) {
  const t = useTranslations("tags.offer");
  const { data } = useHive();
  const name = useAssetName();
  const place = usePlace();
  const [drafts, setDrafts] = useState<InspectionDraft[] | null>(null);
  const { hive, group } = data;
  const base = `/groups/${group.id}`;
  useEffect(() => {
    let alive = true;
    openDrafts(data)
      .catch(() => [])
      .then((found) => alive && setDrafts(found));
    return () => {
      alive = false;
    };
  }, [data]);
  if (!drafts) return <LoadingScreen />;
  return (
    <Screen title={name(asset)} link={{ href: base, label: t("all") }} detail={place(asset)}>
      {drafts.length === 0 && <p>{t("none")}</p>}
      {drafts.map((draft) => {
        const colony = hive.colonies.find((c) => c.id === draft.colonyId)!;
        const form = `${base}/colonies/${colony.id}/inspect`;
        const frames = mixedFrames([...stackOf(hive, colony.id).flatMap((p) => hive.assets.find((a) => a.id === p.assetId) ?? []), asset]);
        const added = draftAdds(draft, asset.id);
        return (
          <section key={draft.inspectionId} className="flex flex-col gap-2">
            <p>{t(added ? "added" : "question", { colony: colony.name, part: name(asset) })}</p>
            {frames.length > 0 && !added && <p className="font-bold text-problem">{t("mixed", { frames: frames.join(t("and")) })}</p>}
            <button
              type="button"
              className={action()}
              onClick={() =>
                void addToDraft(group.id, colony.id, asset.id).then(
                  () => navigate(form, { replace: true }),
                  () => toast.error(t("failed")),
                )
              }
            >
              {t(added ? "back" : "add", { colony: colony.name })}
            </button>
          </section>
        );
      })}
      <AppLink href={`${base}/assets/${asset.id}?scanned=1`} className={action({ kind: "plain" })}>
        {t("open", { part: name(asset) })}
      </AppLink>
    </Screen>
  );
}
