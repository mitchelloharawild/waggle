"use client";

/** Choosing parts for a hive: from storage, from another hive, or a new one. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { hivePieces, PieceDrawing } from "@/components/hive/hive-drawing";
import { action } from "@/components/hive/screen";
import { DEPTHS, type AssetKind, type Depth, type HiveTypeRow, type Snapshot } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { Choice, SelectField, TextField } from "./fields";
import {
  drawnPart,
  inStackOrder,
  newPart,
  partsElsewhere,
  pickedInfo,
  sizeOf,
  spareParts,
  startingSize,
  type NewAsset,
  type PartInfo,
  type Picked,
  type Size,
} from "./parts";
import { PartScanner } from "./part-scanner";
import { usePartText } from "./text";

/** A part's drawing beside its name and size. */
export function PartRow({ types, part, detail, children }: { types: HiveTypeRow[]; part: PartInfo; detail?: string; children?: React.ReactNode }) {
  const text = usePartText();
  const [piece] = hivePieces([drawnPart(types, part, null)]);
  const size = text.size(part);
  return (
    <span className="flex min-h-14 w-full items-center gap-3">
      <span className="flex w-20 flex-none justify-center">{piece && <PieceDrawing piece={piece} width={80} />}</span>
      <span className="min-w-0 flex-1 text-left text-sm leading-tight">
        <span className="text-base font-bold">{text.name(part)}</span>
        {(size || detail) && <br />}
        <span className="text-muted-foreground">{[size, detail].filter(Boolean).join(". ")}</span>
      </span>
      {children}
    </span>
  );
}

const FRAME_COUNTS = [5, 8, 9, 10];

/** Frame count and depth. A type without them shows nothing. */
export function SizeFields({ value, onChange }: { value: Size; onChange: (size: Size) => void }) {
  const t = useTranslations("gear.size");
  const depths = useTranslations("hive.depths");
  return (
    <>
      {value.frames !== null && (
        <>
          <Choice
            label={t("frames")}
            columns={4}
            options={FRAME_COUNTS.map((n) => ({ value: String(n), label: String(n) }))}
            value={String(value.frames)}
            onChange={(n) => onChange({ ...value, frames: Number(n) })}
          />
          <TextField
            label={t("otherCount")}
            type="number"
            inputMode="numeric"
            min={1}
            max={60}
            value={value.frames ? String(value.frames) : ""}
            onChange={(n) => onChange({ ...value, frames: Math.min(60, Math.max(0, Math.round(Number(n)) || 0)) })}
          />
        </>
      )}
      {value.depth !== null && (
        <SelectField
          label={t("depth")}
          value={value.depth}
          onChange={(depth) => onChange({ ...value, depth: depth as Depth })}
          options={DEPTHS.map((d) => ({ value: d, label: depths(d) }))}
        />
      )}
    </>
  );
}

/** Kind, hive type, size and number of a new part. */
export function NewPartFields({ data, kinds, value, onChange }: { data: Snapshot; kinds: AssetKind[]; value: NewAsset; onChange: (asset: NewAsset) => void }) {
  const t = useTranslations("gear.newPart");
  const kindNames = useTranslations("hive.kinds");
  const drawing = (typeId: string) => data.types.find((x) => x.id === typeId)?.drawing ?? "custom";
  const resize = (kind: AssetKind, typeId: string) => onChange({ ...value, kind, typeId, ...sizeOf(kind, startingSize(drawing(typeId))) });
  return (
    <div className="flex flex-col gap-3">
      {kinds.length > 1 && (
        <Choice label={t("kind")} options={kinds.map((k) => ({ value: k, label: kindNames(k) }))} value={value.kind} onChange={(kind) => resize(kind, value.typeId)} />
      )}
      <SelectField
        label={t("type")}
        value={value.typeId}
        onChange={(typeId) => resize(value.kind, typeId)}
        options={data.types.filter((x) => !x.archivedAt || x.id === value.typeId).map((x) => ({ value: x.id, label: x.name }))}
      />
      {value.kind === "box" && <SizeFields value={{ frames: value.frames ?? null, depth: value.depth ?? null }} onChange={(size) => onChange({ ...value, ...size })} />}
      <TextField label={t("number")} value={value.code} maxLength={12} onChange={(code) => onChange({ ...value, code })} />
    </div>
  );
}

/** Whether a new part has all it needs. */
export const isComplete = (asset: NewAsset) => asset.code.trim() !== "" && asset.frames !== 0;

type Source = "storage" | "elsewhere" | "new";

/** Pick one part. `waiting` are parts already chosen in this form. */
export function PartPicker({
  data,
  kinds,
  typeId,
  colonyId = null,
  waiting = [],
  onPick,
  onCancel,
}: {
  data: Snapshot;
  kinds: AssetKind[];
  /** Hive type a new part starts with. */
  typeId: string;
  /** The hive it goes into; its own parts are not offered. */
  colonyId?: string | null;
  waiting?: Picked[];
  onPick: (part: Picked) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("gear.picker");
  const taken = new Set(waiting.map((p) => p.assetId));
  const spares = spareParts(data, kinds).filter((a) => !taken.has(a.id));
  const elsewhere = partsElsewhere(data, kinds, colonyId).filter((p) => !taken.has(p.asset.id));
  const [source, setSource] = useState<Source>(spares.length ? "storage" : "new");
  const [scanProblem, setScanProblem] = useState(false);
  const [draft, setDraft] = useState<NewAsset>(() => {
    const drawing = data.types.find((x) => x.id === typeId)?.drawing ?? "custom";
    return newPart(data.hive.assets, waiting, kinds[0], typeId, startingSize(drawing)).asset!;
  });
  const statuses = useTranslations("hive.statuses");
  const rows =
    source === "storage"
      ? spares.map((asset) => ({ asset, detail: asset.status === "cleaning" ? statuses("cleaning") : undefined, fromColonyId: undefined }))
      : elsewhere.map(({ asset, colony }) => ({ asset, detail: t("inColony", { name: colony.name }), fromColonyId: colony.id }));
  const scanned = (assetId: string) => {
    const spare = spares.find((a) => a.id === assetId);
    const other = elsewhere.find((p) => p.asset.id === assetId);
    setScanProblem(!spare && !other);
    if (spare) onPick({ assetId });
    else if (other) onPick({ assetId, fromColonyId: other.colony.id });
  };
  return (
    <div className="flex flex-col gap-3">
      {PartScanner && <PartScanner onAsset={scanned} />}
      {scanProblem && (
        <p role="alert" className="text-sm font-bold text-problem">
          {t("cannotUse")}
        </p>
      )}
      <Choice
        label={t("source")}
        hideLabel
        value={source}
        onChange={setSource}
        options={[
          { value: "storage", label: t("storage") },
          { value: "elsewhere", label: t("elsewhere") },
          { value: "new", label: t("new") },
        ]}
      />
      {source === "new" ? (
        <>
          <NewPartFields data={data} kinds={kinds} value={draft} onChange={setDraft} />
          <button type="button" disabled={!isComplete(draft)} className={action({ kind: "chosen" })} onClick={() => onPick({ assetId: draft.id, asset: { ...draft, code: draft.code.trim() } })}>
            {t("use")}
          </button>
        </>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">{t(source === "storage" ? "noneStored" : "noneElsewhere")}</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {rows.map(({ asset, detail, fromColonyId }) => (
            <li key={asset.id}>
              <button type="button" className="w-full py-1" onClick={() => onPick({ assetId: asset.id, ...(fromColonyId ? { fromColonyId } : {}) })}>
                <PartRow types={data.types} part={asset} detail={detail} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {onCancel && (
        <button type="button" className={action({ kind: "quiet" })} onClick={onCancel}>
          {t("cancel")}
        </button>
      )}
    </div>
  );
}

/** The parts going into a hive, each of which can be changed, with buttons to add more. */
export function PartsEditor({
  data,
  typeId,
  colonyId = null,
  value,
  onChange,
}: {
  data: Snapshot;
  typeId: string;
  colonyId?: string | null;
  value: Picked[];
  onChange: (parts: Picked[]) => void;
}) {
  const t = useTranslations("gear.parts");
  const text = usePartText();
  const [choosing, setChoosing] = useState<{ kinds: AssetKind[]; replaces: string | null } | null>(null);
  const assets = data.hive.assets;
  const has = (kind: AssetKind) => value.some((p) => pickedInfo(assets, p).kind === kind);
  const set = (parts: Picked[]) => {
    onChange(inStackOrder(assets, parts));
    setChoosing(null);
  };
  const pick = (part: Picked) => set(choosing?.replaces ? value.map((p) => (p.assetId === choosing.replaces ? part : p)) : [...value, part]);
  const picker = choosing && (
    <PartPicker
      data={data}
      kinds={choosing.kinds}
      typeId={typeId}
      colonyId={colonyId}
      waiting={value.filter((p) => p.assetId !== choosing.replaces)}
      onPick={pick}
      onCancel={() => setChoosing(null)}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {value.length > 0 && (
        <ul className="flex flex-col divide-y">
          {[...value].reverse().map((part) => {
            const info = pickedInfo(assets, part);
            const name = text.name(info);
            return (
              <li key={part.assetId} className="py-1">
                <PartRow types={data.types} part={info} detail={part.asset ? t("isNew") : undefined}>
                  <button type="button" aria-label={t("changeNamed", { part: name })} className={cn(action({ kind: "quiet" }), "min-h-12")} onClick={() => setChoosing({ kinds: info.kind === "box" || info.kind === "flowSuper" ? ["box", "flowSuper"] : [info.kind], replaces: part.assetId })}>
                    {t("change")}
                  </button>
                  <button type="button" aria-label={t("removeNamed", { part: name })} className={cn(action({ kind: "quiet" }), "min-h-12 min-w-12 text-2xl no-underline")} onClick={() => set(value.filter((p) => p !== part))}>
                    ×
                  </button>
                </PartRow>
                {choosing?.replaces === part.assetId && (
                  <div className="py-3">
                    {part.asset && (
                      <TextField
                        label={t("number")}
                        value={part.asset.code}
                        maxLength={12}
                        onChange={(code) => onChange(value.map((p) => (p === part ? { ...p, asset: { ...part.asset!, code } } : p)))}
                      />
                    )}
                    <div className={cn(part.asset && "pt-3")}>{picker}</div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {choosing && !choosing.replaces ? (
        picker
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {!has("base") && (
            <button type="button" className={cn(action({ kind: "plain" }), "px-2")} onClick={() => setChoosing({ kinds: ["base"], replaces: null })}>
              {t("addBase")}
            </button>
          )}
          <button type="button" className={cn(action({ kind: "plain" }), "px-2")} onClick={() => setChoosing({ kinds: ["box", "flowSuper"], replaces: null })}>
            {t("addBox")}
          </button>
          {!has("lid") && (
            <button type="button" className={cn(action({ kind: "plain" }), "px-2")} onClick={() => setChoosing({ kinds: ["lid"], replaces: null })}>
              {t("addLid")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
