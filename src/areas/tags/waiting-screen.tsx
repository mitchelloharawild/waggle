"use client";

/** Changes waiting for reception, changes the server refused, and boxes two phones moved. */
import { useNow, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { useAssetName, useDates } from "@/areas/inspect/text";
import type { InspectionDraft } from "@/areas/inspect/form-model";
import { AppLink } from "@/components/app/navigation";
import { BlobPicture } from "@/components/hive/photos";
import { action, Card, Screen } from "@/components/hive/screen";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { useHive } from "@/lib/client/hive-store";
import type { PhotoItem, QueueItem } from "@/lib/client/offline-db";
import { draftOf } from "@/lib/client/photos";
import { currentNotices } from "@/lib/hive/notices";
import type { Submission } from "@/lib/hive/submission";
import { fromLocalInput, toLocalInput } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useChangeText } from "./change-text";
import { ConfirmButton } from "./confirm-button";

const recordedAt = (item: Submission) => (item.kind === "inspection" ? item.input.inspectedAt : item.kind === "event" ? item.input.at : null);

export function WaitingScreen() {
  const t = useTranslations("tags.waiting");
  const { data, waiting, refused, photos, drafts, online, store } = useHive();
  const pictures = data.photos ? photos.filter((p) => !p.sentAt && !drafts.some((d) => draftOf(d) === p.target.id)) : [];
  const stuck = pictures.filter((p) => p.refused);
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
      {stuck.map((photo) => (
        <RefusedPhoto key={photo.clientId} photo={photo} />
      ))}
      {drafts.map((draft) => {
        const { colonyId } = draft.data as InspectionDraft;
        // The form of an ended colony no longer opens, so its draft is offered here.
        const ended = data.hive.colonies.find((c) => c.id === colonyId && c.endedAt);
        return (
          ended && (
            <Card key={draft.key} title={t("draft", { colony: ended.name })}>
              <p>{t("draftBody")}</p>
              <ConfirmButton
                label={t("discard")}
                title={t("discardTitle")}
                body={t("draftDiscard")}
                keep={t("keep")}
                onConfirm={() => void store.discardDraft(draft).catch(() => {})}
              />
            </Card>
          )
        );
      })}
      <Card title={t("waiting")}>
        {pictures.length > stuck.length && <p>{t("photos", { count: pictures.length - stuck.length })}</p>}
        {waiting.length === 0 && pictures.length > stuck.length ? null : waiting.length === 0 ? (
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
  const [editing, setEditing] = useState(false);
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
      {editing && item.kind !== "inspection.update" && <EditRefused item={item} onClose={() => setEditing(false)} />}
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
      {!editing && item.kind !== "inspection.update" && (
        <button type="button" className={action({ kind: "plain" })} onClick={() => setEditing(true)}>
          {t("edit")}
        </button>
      )}
      <button type="button" className={cn(action({ kind: "quiet" }), "min-h-12")} onClick={download}>
        {t("download")}
      </button>
    </Card>
  );
}

/** A photo the server refused. Its record is not affected. */
function RefusedPhoto({ photo }: { photo: PhotoItem }) {
  const t = useTranslations("tags.waiting");
  const errors = useTranslations("hive.errors");
  const { data, store } = useHive();
  const dates = useDates(data.group.timezone);
  const failed = () => toast.error(errors("generic"));
  const reason = photo.refused ?? "";
  return (
    <Card title={t("photo")} tone="problem">
      <p>
        {t("recorded", { at: dates.dateTime(photo.takenAt) })}
        <br />
        <strong>{errors.has(reason as never) ? errors(reason as never) : t("unknownReason", { reason })}</strong>
      </p>
      <BlobPicture blob={photo.blob} alt={t("photo")} className="max-h-60 self-start rounded-[10px]" />
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className={action({ kind: "plain" })} onClick={() => void store.retryPhoto(photo.clientId).catch(failed)}>
          {t("retry")}
        </button>
        <ConfirmButton
          label={t("discard")}
          title={t("discardPhoto")}
          body={t("discardPhotoBody")}
          keep={t("keep")}
          onConfirm={() => void store.deletePhoto(photo.clientId).catch(failed)}
        />
      </div>
    </Card>
  );
}

/** Put right what a refusal is usually about: the time or the colony. Sent again under the same id. */
function EditRefused({ item, onClose }: { item: Exclude<Submission, { kind: "inspection.update" }>; onClose: () => void }) {
  const t = useTranslations("tags.waiting");
  const errors = useTranslations("hive.errors");
  const { data, store } = useHive();
  const id = useId();
  const { timezone } = data.group;
  const [when, setWhen] = useState(() => toLocalInput(recordedAt(item)!, timezone));
  const [colonyId, setColonyId] = useState(item.input.colonyId ?? null);
  const at = fromLocalInput(when, timezone)?.toISOString();
  const field = "min-h-12 w-full rounded-[10px] border border-input bg-card px-3 text-base";

  function corrected(): Submission {
    if (item.kind === "event") return { ...item, input: { ...item.input, at: at!, colonyId } };
    const known = new Set(data.questions.map((q) => q.id));
    // Answers carried from the last inspection belong to the colony they were carried from.
    const moved = colonyId !== item.input.colonyId;
    const answers = item.input.answers.filter((a) => known.has(a.questionId) && (!moved || a.origin === "observed"));
    return { ...item, input: { ...item.input, startedAt: at!, inspectedAt: at!, colonyId: colonyId!, answers } };
  }
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void store.submit([corrected()]).then(onClose, () => toast.error(errors("generic")));
      }}
    >
      <label htmlFor={`${id}-at`} className="font-bold">
        {t("when")}
      </label>
      <input id={`${id}-at`} type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} className={field} />
      {colonyId && (
        <>
          <label htmlFor={`${id}-colony`} className="font-bold">
            {t("colony")}
          </label>
          <select id={`${id}-colony`} value={colonyId} onChange={(e) => setColonyId(e.target.value)} className={field}>
            {!data.hive.colonies.some((c) => c.id === colonyId) && <option value={colonyId}>{t("someColony")}</option>}
            {data.hive.colonies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.endedAt ? t("endedColony", { colony: c.name }) : c.name}
              </option>
            ))}
          </select>
        </>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" className={action({ kind: "plain" })} onClick={onClose}>
          {t("cancel")}
        </button>
        <button type="submit" disabled={!at} className={action({ kind: "chosen" })}>
          {t("send")}
        </button>
      </div>
    </form>
  );
}
