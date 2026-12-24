"use client";

/** Name, site, hive and parts of a colony being started. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { HiveDrawing } from "@/components/hive/hive-drawing";
import { action, Card } from "@/components/hive/screen";
import type { EventData } from "@/lib/hive/events";
import type { AssetRow, Snapshot } from "@/lib/hive/types";
import { SelectField, TextField } from "./fields";
import { BOX_KINDS, drawnPart, hasBuiltInEnds, pickedInfo, startingParts, startingSize, type Picked, type Size } from "./parts";
import { isComplete, PartsEditor, SizeFields } from "./part-picker";
import { TypePicker, type TypeChoice } from "./type-picker";

type NewColony = EventData<"colony.started">["colony"];

export interface ColonyDraft {
  id: string;
  name: string;
  siteId: string | null;
  /** Null until a hive type is chosen. */
  hive: TypeChoice | null;
  parts: Picked[];
}

/** A colony to fill in, around a part it starts in when there is one. */
export function emptyColony(data: Snapshot, id: string, siteId: string | null, asset?: AssetRow): ColonyDraft {
  const type = asset && data.types.find((t) => t.id === asset.typeId);
  if (!asset || !type) return { id, name: "", siteId, hive: null, parts: [] };
  const size: Size = asset.kind === "box" ? { frames: asset.frames, depth: asset.depth } : startingSize(type.drawing);
  return { id, name: "", siteId, hive: { typeId: type.id, size }, parts: startingParts(data.hive.assets, type, size, [{ assetId: asset.id }]) };
}

export const draftToColony = (draft: ColonyDraft): NewColony => ({ id: draft.id, name: draft.name.trim(), siteId: draft.siteId, typeId: draft.hive?.typeId ?? "" });

/** Sites that can be chosen, with "no site". */
export function SiteField({ data, value, onChange, label }: { data: Snapshot; value: string | null; onChange: (siteId: string | null) => void; label?: string }) {
  const t = useTranslations("gear.colony");
  const sites = data.sites.filter((s) => !s.archivedAt || s.id === value);
  return <SelectField label={label ?? t("site")} value={value ?? ""} onChange={(id) => onChange(id || null)} options={[...sites.map((s) => ({ value: s.id, label: s.name })), { value: "", label: t("noSite") }]} />;
}

/** Why parts cannot be saved yet, or null. */
export function usePartsMissing() {
  const t = useTranslations("gear.parts");
  return (assets: AssetRow[], parts: Picked[]): string | null => {
    if (parts.some((p) => p.asset && !isComplete(p.asset))) return t("incomplete");
    return parts.some((p) => BOX_KINDS.includes(pickedInfo(assets, p).kind)) ? null : t("needsBox");
  };
}

/** Why a colony cannot be saved yet, or null. */
export function useColonyMissing() {
  const t = useTranslations("gear.colony");
  const partsMissing = usePartsMissing();
  return (data: Snapshot, draft: ColonyDraft): string | null => {
    if (!draft.name.trim()) return t("nameMissing");
    if (!draft.hive) return t("typeMissing");
    return partsMissing(data.hive.assets, draft.parts);
  };
}

export function ColonyFields({ data, value, onChange }: { data: Snapshot; value: ColonyDraft; onChange: (draft: ColonyDraft) => void }) {
  const t = useTranslations("gear.colony");
  const [picking, setPicking] = useState(value.hive === null);
  const { assets } = data.hive;
  const type = data.types.find((x) => x.id === value.hive?.typeId);
  const firstBox = value.parts.find((p) => pickedInfo(assets, p).kind === "box");
  const pickType = (hive: TypeChoice) => {
    const next = data.types.find((x) => x.id === hive.typeId)!;
    onChange({ ...value, hive, parts: startingParts(assets, next, hive.size, value.parts.filter((p) => !p.asset)) });
    setPicking(false);
  };
  const resize = (size: Size) =>
    onChange({
      ...value,
      hive: { ...value.hive!, size },
      parts: value.parts.map((p) => (p.asset?.kind === "box" ? { ...p, asset: { ...p.asset, ...size } } : p)),
    });
  return (
    <>
      <Card>
        <TextField label={t("name")} placeholder={t("namePlaceholder")} value={value.name} maxLength={60} onChange={(name) => onChange({ ...value, name })} />
        <SiteField data={data} value={value.siteId} onChange={(siteId) => onChange({ ...value, siteId })} />
      </Card>
      {picking || !type || !value.hive ? (
        <section aria-label={t("chooseHive")} className="flex flex-col gap-2.5">
          <h2 className="text-lg font-bold">{t("chooseHive")}</h2>
          <TypePicker types={data.types} onPick={pickType} />
        </section>
      ) : (
        <>
          <Card title={type.name}>
            <div className="flex justify-center">
              <HiveDrawing parts={value.parts.map((p) => drawnPart(data.types, pickedInfo(assets, p), p === firstBox ? "brood" : null))} width={160} />
            </div>
            <SizeFields value={value.hive.size} onChange={resize} />
            <button type="button" className={action({ kind: "plain" })} onClick={() => setPicking(true)}>
              {t("otherHive")}
            </button>
          </Card>
          <Card title={t("parts")}>
            <p className="text-sm text-muted-foreground">{t("partsHint")}</p>
            {hasBuiltInEnds(type.drawing) && <p className="text-sm text-muted-foreground">{t("builtInHint")}</p>}
            <PartsEditor data={data} typeId={type.id} colonyId={value.id} value={value.parts} onChange={(parts) => onChange({ ...value, parts })} />
          </Card>
        </>
      )}
    </>
  );
}
