"use client";

/** Correcting the record of a hive: its boxes, name, type, site and start. What was done to it belongs in an inspection. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useDates } from "@/areas/inspect/text";
import { AppLink, navigate } from "@/components/app/navigation";
import { useChanged, useUnsaved } from "@/components/app/unsaved";
import { Card, LinkRow, MessageScreen, Screen } from "@/components/hive/screen";
import { FIRST_COLONY_DAY } from "@/lib/hive/events";
import { currentQueen } from "@/lib/hive/lineage";
import type { ColonyRow, Snapshot } from "@/lib/hive/types";
import { fromLocalInput, localDay } from "@/lib/time";
import { arrangeChanges, arrangementOf, partOf, EXCLUDER } from "./arrange";
import { previewEvents, toEvents, type Change } from "./changes";
import { SiteField } from "./colony-fields";
import { SaveButton, SelectField, TextField } from "./fields";
import { useSaveChanges } from "./save";
import { MixedWarning } from "./stack";
import { StackEditor } from "./stack-editor";

export function EditHiveScreen({ params: { colonyId } }: { params: Record<string, string> }) {
  const t = useTranslations("gear");
  const { data, save, busy } = useSaveChanges();
  const colony = data.hive.colonies.find((c) => c.id === colonyId);
  if (!colony) return <MessageScreen title={t("noColony")} />;
  if (colony.endedAt) return <MessageScreen title={t("ended", { name: colony.name })} />;
  return <EditHive data={data} colony={colony} save={save} busy={busy} />;
}

function EditHive({ data, colony, save, busy }: { data: Snapshot; colony: ColonyRow; save: ReturnType<typeof useSaveChanges>["save"]; busy: boolean }) {
  const t = useTranslations("gear.edit");
  const colonyId = colony.id;
  const base = `/groups/${data.group.id}`;
  const [opened] = useState(() => new Date().toISOString());
  const [hive, setHive] = useState(() => arrangementOf(data, colonyId));
  const [name, setName] = useState(colony.name);
  const [typeId, setTypeId] = useState(colony.typeId);
  const [siteId, setSiteId] = useState(colony.siteId);
  const timezone = data.sites.find((s) => s.id === colony.siteId)?.timezone ?? data.group.timezone;
  const dates = useDates(timezone);
  const startDay = localDay(colony.startedAt, timezone);
  const [started, setStarted] = useState(startDay);
  const today = localDay(opened, timezone);
  const startWrong = !started || started < FIRST_COLONY_DAY || started > today;
  // The start of the day, so that anything else recorded on it comes after.
  const startedAt = startWrong || started === startDay ? undefined : fromLocalInput(`${started}T00:00`, timezone)?.toISOString();
  const details = {
    ...(name.trim() !== colony.name ? { name: name.trim() } : {}),
    ...(typeId !== colony.typeId ? { typeId } : {}),
    ...(startedAt ? { startedAt } : {}),
  };
  const nameless = !name.trim();
  // The start goes first: what is changed today comes after it.
  const changes: Change[] = [
    ...(Object.keys(details).length && !nameless ? [{ type: "colony.updated" as const, colonyId, data: details }] : []),
    ...(siteId !== colony.siteId ? [{ type: "site.moved" as const, colonyId, data: { siteId } }] : []),
    ...arrangeChanges(data, colonyId, hive, opened),
  ];
  const preview = previewEvents(data, toEvents(changes, opened));
  // Inspections are not part of the hive's rows. The phone knows the latest ones; the server checks them all.
  const seen = [data.inspections[colonyId]?.inspectedAt, ...(data.answers[colonyId] ?? []).map((a) => a.observedAt)];
  const inspectedBefore = startedAt !== undefined && startedAt > colony.startedAt && seen.some((time) => time && Date.parse(time) < Date.parse(startedAt));
  const problem = preview.problem ?? (inspectedBefore ? "START_TOO_LATE" : null);
  const unnumbered = hive.order.some((id) => id !== EXCLUDER && !partOf(data, hive, id).code.trim());
  const queen = currentQueen(data.hive, colonyId);
  const missing = nameless ? t("nameMissing") : startWrong ? t("startedWrong") : unnumbered ? t("numberMissing") : null;
  const store = () => save(changes, new Date().toISOString());
  const same = !missing && changes.length === 0;
  const changed = useChanged([hive, name, typeId, siteId, started]);
  useUnsaved(changed && !same && !busy, missing || problem ? null : store);
  return (
    <Screen title={t("title")} eyebrow={colony.name} link={{ href: `${base}/colonies/${colonyId}`, label: t("cancel") }}>
      <StackEditor data={data} colonyId={colonyId} value={hive} onChange={setHive} visit={false} />
      <MixedWarning data={preview.data} colonyId={colonyId} />
      <Card>
        <TextField label={t("name")} value={name} maxLength={60} onChange={setName} />
        <SelectField label={t("type")} value={typeId} onChange={setTypeId} options={data.types.filter((x) => !x.archivedAt || x.id === typeId).map((x) => ({ value: x.id, label: x.name }))} />
        <SiteField data={data} value={siteId} onChange={setSiteId} />
        {colony.parentId ? (
          <p className="text-sm text-muted-foreground">{t("startedFixed", { date: dates.date(colony.startedAt) })}</p>
        ) : (
          <TextField label={t("started")} hint={t("startedHint")} type="date" min={FIRST_COLONY_DAY} max={today} value={started} onChange={setStarted} />
        )}
        {queen && (
          <div className="border-t pt-1">
            <LinkRow href={`${base}/queens/${queen.id}`} label={t("queen")} hint={queen.name} />
          </div>
        )}
      </Card>
      <SaveButton
        label={t("save")}
        missing={missing ?? (same ? t("same") : null)}
        problem={problem}
        busy={busy}
        onSave={async () => {
          if (await store()) navigate(`${base}/colonies/${colonyId}`);
        }}
      />
      <p className="text-center text-sm">
        {t("did")}{" "}
        <AppLink href={`${base}/colonies/${colonyId}/inspect`} className="inline-flex min-h-11 items-center font-bold underline">
          {t("inspect")}
        </AppLink>
      </p>
    </Screen>
  );
}
