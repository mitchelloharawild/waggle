"use client";

/** Adding, removing and moving parts, and the queen excluder. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useLocation } from "@/components/app/navigation";
import { hivePieces, PieceDrawing } from "@/components/hive/hive-drawing";
import { action, Card } from "@/components/hive/screen";
import type { HiveTypeRow, ReleasedStatus, Role, Snapshot } from "@/lib/hive/types";
import { excluderAsset, nextAboveExcluder, previewEvents, stackParts, toEvents, type Change } from "../changes";
import { usePartsMissing } from "../colony-fields";
import { Choice, ReleaseChoice, SaveButton, TickList } from "../fields";
import { PartPicker, PartRow, PartsEditor } from "../part-picker";
import { BOX_KINDS, drawnPart, pickedInfo, placeInStack, type Picked } from "../parts";
import { ExcluderPicker, HiveFigure, HivePair, MixedWarning, StackPicker } from "../stack";
import { usePartText } from "../text";
import type { ChangeFormProps } from "./types";

/** Asks where the excluder goes when the part above it leaves. */
function ExcluderQuestion({ data, colonyId, value, onChange }: { data: Snapshot; colonyId: string; value: string | null; onChange: (assetId: string | null) => void }) {
  const t = useTranslations("gear.excluder");
  return (
    <Card title={t("question")}>
      <p>{t("questionHint")}</p>
      <ExcluderPicker data={data} stack={stackParts(data.hive, colonyId)} value={value} onChange={onChange} />
    </Card>
  );
}

export function AddPartForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.add");
  const types = data.types;
  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const stack = stackParts(data.hive, colonyId);
  // A part named in the address, as when coming from its own screen.
  const wanted = useLocation()?.searchParams.get("asset");
  const missing = usePartsMissing();
  const [part, setPart] = useState<Picked | null>(() => {
    const free = data.hive.assets.some((a) => a.id === wanted) && !data.hive.placements.some((p) => p.assetId === wanted && !p.toAt);
    return free && wanted ? { assetId: wanted } : null;
  });
  const [gap, setGap] = useState<number | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  if (!part) {
    return (
      <Card title={t("which")}>
        <PartPicker data={data} kinds={["box", "flowSuper", "base", "lid"]} typeId={colony.typeId} colonyId={colonyId} onPick={setPart} />
      </Card>
    );
  }
  const info = pickedInfo(data.hive.assets, part);
  const isBox = BOX_KINDS.includes(info.kind);
  const change: Change = { type: "box.added", colonyId, data: { part: { ...part, ...(gap === null ? {} : { position: gap }), ...(role ? { role } : {}) } } };
  const { data: after, problem } = previewEvents(data, toEvents([change], at));
  const placed = stackParts(after.hive, colonyId).findIndex((p) => p.asset.id === info.id);
  return (
    <>
      <Card>
        <PartRow types={types} part={info}>
          <button type="button" className={action({ kind: "quiet" })} onClick={() => { setPart(null); setGap(null); }}>
            {t("change")}
          </button>
        </PartRow>
      </Card>
      {isBox && stack.length > 0 && (
        <Card title={t("where")}>
          <StackPicker data={data} stack={stack} ends value={problem ? gap : placed} onChange={setGap} labels={{ place: t("place"), here: t("here") }} mark={<PieceDrawing piece={hivePieces([drawnPart(types, info, stackParts(after.hive, colonyId)[placed]?.role ?? null)])[0]} />} />
        </Card>
      )}
      {isBox && (
        <Card>
          <RoleChoice label={t("role")} value={stackParts(after.hive, colonyId)[placed]?.role ?? null} onChange={setRole} />
        </Card>
      )}
      <MixedWarning data={after} colonyId={colonyId} />
      <SaveButton label={t("save")} missing={isBox ? missing(data.hive.assets, [part]) : null} problem={problem} busy={busy} onSave={() => onSave([change])} />
    </>
  );
}

function RoleChoice({ label, value, onChange }: { label: string; value: Role | null; onChange: (role: Role) => void }) {
  const roles = useTranslations("hive.roles");
  return <Choice label={label} columns={2} options={(["brood", "honey"] as const).map((r) => ({ value: r, label: roles(r) }))} value={value} onChange={onChange} />;
}

export function RemovePartForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.remove");
  const text = usePartText();
  const stack = stackParts(data.hive, colonyId);
  const wanted = useLocation()?.searchParams.get("asset");
  const [assetId, setAssetId] = useState<string | null>(stack.some((p) => p.asset.id === wanted) ? wanted! : null);
  const [to, setTo] = useState<ReleasedStatus>("storage");
  const excluder = excluderAsset(data.hive, colonyId);
  const suggested = assetId ? nextAboveExcluder(stack, excluder, new Set([assetId])) : null;
  const [below, setBelow] = useState<string | null | undefined>(undefined);
  const excluderBelow = below === undefined ? suggested : below;
  const loose = assetId !== null && excluder === assetId;
  const changes: Change[] = assetId ? [{ type: "box.removed", colonyId, data: { assetId, to, ...(loose ? { excluderBelow } : {}) } }] : [];
  const { data: after, problem } = previewEvents(data, toEvents(changes, at));
  if (stack.length === 0) return <p>{t("empty")}</p>;
  return (
    <>
      <Card>
        <Choice
          label={t("which")}
          columns={1}
          options={stack.toReversed().map((p) => ({ value: p.asset.id, label: [text.name(p.asset), text.size(p.asset)].filter(Boolean).join(". ") }))}
          value={assetId}
          onChange={(id) => {
            setAssetId(id);
            setBelow(undefined);
          }}
        />
      </Card>
      <Card>
        <ReleaseChoice label={t("goesTo")} value={to} onChange={setTo} />
      </Card>
      {loose && <ExcluderQuestion data={after} colonyId={colonyId} value={excluderBelow} onChange={setBelow} />}
      <SaveButton label={t("save")} missing={assetId ? null : t("choose")} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

/** The hive type of a colony's boxes when they all share one. */
function commonType(data: Snapshot, colonyId: string): HiveTypeRow | null {
  const ids = new Set(stackParts(data.hive, colonyId).filter((p) => BOX_KINDS.includes(p.asset.kind)).map((p) => p.asset.typeId));
  return ids.size === 1 ? (data.types.find((x) => ids.has(x.id)) ?? null) : null;
}

export function MoveGearForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.move");
  const text = usePartText();
  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const stack = stackParts(data.hive, colonyId);
  const { assets } = data.hive;
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set(stack.map((p) => p.asset.id)));
  const [parts, setParts] = useState<Picked[]>([]);
  const [to, setTo] = useState<ReleasedStatus>("storage");
  const excluder = excluderAsset(data.hive, colonyId);
  const [below, setBelow] = useState<string | null | undefined>(undefined);
  const excluderBelow = below === undefined ? nextAboveExcluder(stack, excluder, leaving) : below;
  const loose = excluder !== null && leaving.has(excluder);
  const missingPart = usePartsMissing();

  const placed = placeInStack(assets, stack, leaving, parts);
  const remove = stack.filter((p) => leaving.has(p.asset.id)).map((p) => p.asset.id);
  const moved: Change = { type: "gear.moved", colonyId, data: { remove, to, parts: placed, ...(loose ? { excluderBelow } : {}) } };
  const ready = parts.length > 0 && leaving.size > 0;
  const { data: after, problem } = previewEvents(data, ready ? toEvents([moved], at) : []);
  const newType = commonType(after, colonyId);
  const changes: Change[] = newType && newType.id !== colony.typeId ? [moved, { type: "colony.updated", colonyId, data: { typeId: newType.id } }] : [moved];
  const keepsBox = stack.some((p) => !leaving.has(p.asset.id) && BOX_KINDS.includes(p.asset.kind));
  const missing = leaving.size === 0 ? t("chooseOld") : parts.length === 0 ? t("chooseNew") : keepsBox ? null : missingPart(assets, parts);
  const names = (list: Parameters<typeof text.name>[0][]) => list.map(text.name).join(", ");
  const kindsAfter = new Set(stackParts(after.hive, colonyId).map((p) => p.asset.kind));
  if (stack.length === 0) return <p>{t("empty")}</p>;
  return (
    <>
      <Card>
        <HivePair arrow>
          <HiveFigure data={data} colonyId={colonyId} title={t("now")} empty={t("noHive")} />
          {ready && !problem ? (
            <HiveFigure data={after} colonyId={colonyId} title={t("after")} empty={t("noHive")} />
          ) : (
            <p className="flex-1 pb-12 text-center text-sm text-muted-foreground">{t("notChosen")}</p>
          )}
        </HivePair>
        {parts.length > 0 && <p className="text-center font-bold text-ok">{t("chosen", { parts: names(parts.map((p) => pickedInfo(assets, p))) })}</p>}
      </Card>
      <Card title={t("newGear")}>
        <PartsEditor data={data} typeId={colony.typeId} colonyId={colonyId} value={parts} onChange={setParts} />
      </Card>
      <Card title={t("comesOut")}>
        <TickList
          label={t("comesOut")}
          options={stack.toReversed().map((p) => ({ value: p.asset.id, label: text.name(p.asset), detail: text.size(p.asset) }))}
          value={leaving}
          onChange={(next) => {
            setLeaving(next);
            setBelow(undefined);
          }}
        />
      </Card>
      {leaving.size > 0 && (
        <Card>
          <ReleaseChoice label={t("goTo", { parts: names(stack.filter((p) => leaving.has(p.asset.id)).map((p) => p.asset)) })} value={to} onChange={setTo} />
        </Card>
      )}
      {ready && loose && !problem && <ExcluderQuestion data={after} colonyId={colonyId} value={excluderBelow} onChange={setBelow} />}
      <MixedWarning data={after} colonyId={colonyId} />
      {ready && !problem && !(kindsAfter.has("base") && kindsAfter.has("lid")) && <p className="text-sm">{t("noBaseOrLid")}</p>}
      <p>{t("stays", { name: colony.name })}</p>
      {ready && !problem && changes.length > 1 && <p>{t("newType", { name: colony.name, type: newType!.name })}</p>}
      <SaveButton label={t("save")} missing={missing} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export function ExcluderForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.excluder");
  const now = excluderAsset(data.hive, colonyId);
  const [below, setBelow] = useState(now);
  const stack = stackParts(data.hive, colonyId);
  const changes: Change[] = [{ type: "excluder.set", colonyId, data: { belowAssetId: below } }];
  const { problem } = previewEvents(data, toEvents(changes, at));
  if (stack.length < 2) return <p>{t("noRoom")}</p>;
  return (
    <>
      <p>{t("hint")}</p>
      <Card>
        <ExcluderPicker data={data} stack={stack} value={below} onChange={setBelow} />
      </Card>
      <SaveButton label={t("save")} missing={below === now ? t("noChange") : null} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}
