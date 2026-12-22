"use client";

/** Changes waiting for reception, changes the server refused, and boxes two phones moved. */
import { useNow, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useAssetName, useDates } from "@/areas/inspect/text";
import { AppLink } from "@/components/app/navigation";
import { action, Card, Screen } from "@/components/hive/screen";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { useHive } from "@/lib/client/hive-store";
import type { QueueItem } from "@/lib/client/offline-db";
import { currentNotices } from "@/lib/hive/notices";
import type { Submission } from "@/lib/hive/submission";
import { cn } from "@/lib/utils";
import { useChangeText } from "./change-text";
import { ConfirmButton } from "./confirm-button";

const recordedAt = (item: Submission) => (item.kind === "inspection" ? item.input.inspectedAt : item.kind === "event" ? item.input.at : null);

export function WaitingScreen() {
  const t = useTranslations("tags.waiting");
  const { data, waiting, refused, online, store } = useHive();
  const text = useChangeText();
  const dates = useDates(data.group.timezone);
  const name = useAssetName();
  const notices = currentNotices(data.notices, useNow({ updateInterval: 60_000 }));
  const [checking, setChecking] = useState(false);
  const base = `/groups/${data.group.id}`;
  const colony = (id: string) => data.hive.colonies.find((c) => c.id === id)?.name ?? t("someColony");

  return (
    <Screen title={t("title")} link={{ href: base, label: t("all") }}>
      {refused.length > 0 && (
        <section aria-labelledby="refused" className="flex flex-col gap-3.5">
          <h2 id="refused" className="text-lg font-bold">
            {t("refused", { count: refused.length })}
          </h2>
          <p>{t("refusedHint")}</p>
          {refused.map((entry) => (
            <RefusedCard key={entry.seq} entry={entry} />
          ))}
        </section>
      )}
      <Card title={t("waiting")}>
        {waiting.length === 0 ? (
          <p>{t("nothing")}</p>
        ) : (
          <>
            <p>{t("waitingHint")}</p>
            <ul className="flex flex-col divide-y">
              {waiting.map(({ seq, item, queuedAt }) => (
                <li key={seq} className="py-2">
                  <strong>{text(item)}</strong>
                  <br />
                  <span className="text-sm text-muted-foreground">{dates.dateTime(recordedAt(item) ?? queuedAt)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      {notices.length > 0 && (
        <Card title={t("moved")}>
          <ul className="flex flex-col gap-3">
            {notices.map(({ id, at, data: { assetId, keptColonyId, otherColonyId } }) => {
              const asset = data.hive.assets.find((a) => a.id === assetId);
              return (
                <li key={id}>
                  <strong>{t("movedTitle", { part: asset ? name(asset) : t("somePart") })}</strong>
                  <br />
                  {t("movedBody", { kept: colony(keptColonyId), other: colony(otherColonyId), date: dates.date(at) })}
                  <AppLink href={`${base}/colonies/${keptColonyId}`} className="flex min-h-12 items-center underline">
                    {t("openColony", { colony: colony(keptColonyId) })}
                  </AppLink>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <Card title={t("copy")}>
        <p>
          {t("copyAge", { ago: dates.ago(data.generatedAt) })} {!online && t("offline")}
        </p>
        <button
          type="button"
          disabled={checking}
          className={action({ kind: "plain" })}
          onClick={() => {
            setChecking(true);
            void store
              .refresh()
              .catch(() => {})
              .finally(() => setChecking(false));
          }}
        >
          {t(checking ? "checking" : "check")}
        </button>
      </Card>
      <InstallPrompt />
    </Screen>
  );
}

function RefusedCard({ entry }: { entry: QueueItem }) {
  const t = useTranslations("tags.waiting");
  const errors = useTranslations("hive.errors");
  const { data, store } = useHive();
  const text = useChangeText();
  const dates = useDates(data.group.timezone);
  const [busy, setBusy] = useState(false);
  const { item, refused, seq } = entry;
  const failed = () => toast.error(errors("generic"));

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(entry, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = t("fileName", { id: entry.clientId });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <Card title={text(item)} tone="problem">
      <p>
        {t("recorded", { at: dates.dateTime(recordedAt(item) ?? entry.queuedAt) })}
        <br />
        <strong>{errors.has(refused as never) ? errors(refused as never) : t("unknownReason", { reason: refused ?? "" })}</strong>
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={busy}
          className={action({ kind: "plain" })}
          onClick={() => {
            setBusy(true);
            void store
              .retry(seq)
              .catch(failed)
              .finally(() => setBusy(false));
          }}
        >
          {t("retry")}
        </button>
        <ConfirmButton
          label={t("discard")}
          title={t("discardTitle")}
          body={t("discardBody", { change: text(item) })}
          keep={t("keep")}
          disabled={busy}
          onConfirm={() => void store.discard(seq).catch(failed)}
        />
      </div>
      <button type="button" className={cn(action({ kind: "quiet" }), "min-h-12")} onClick={download}>
        {t("download")}
      </button>
    </Card>
  );
}
