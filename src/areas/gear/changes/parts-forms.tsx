"use client";

/** Changing the boxes of a hive, one at a time or all at once. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { action, Card } from "@/components/hive/screen";
import type { HiveTypeRow, ReleasedStatus, Snapshot } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { arrangeChanges, arrangementOf, putIn } from "../arrange";
import { excluderAsset, nextAboveExcluder, previewEvents, stackParts, toEvents, type Change } from "../changes";
import { usePartsMissing } from "../colony-fields";
import { ReleaseChoice, SaveButton, TickList } from "../fields";
import { PartsEditor } from "../part-picker";
import { BOX_KINDS, pickedInfo, placeInStack, type Picked } from "../parts";
import { ExcluderPicker, HiveFigure, HivePair, MixedWarning } from "../stack";
import { StackEditor } from "../stack-editor";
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

/** The hive type of a colony's boxes when they all share one. */
function commonType(data: Snapshot, colonyId: string): HiveTypeRow | null {
  const ids = new Set(stackParts(data.hive, colonyId).filter((p) => BOX_KINDS.includes(p.asset.kind)).map((p) => p.asset.typeId));
  return ids.size === 1 ? (data.types.find((x) => ids.has(x.id)) ?? null) : null;
}

function MoveGearForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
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
      <p>{t("stays", { name: colony.name })}</p>
      {ready && !problem && changes.length > 1 && <p>{t("newType", { name: colony.name, type: newType!.name })}</p>}
      <SaveButton label={t("save")} missing={missing} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export function BoxesForm(props: ChangeFormProps) {
  const { data, colonyId, at, onSave, busy, asset: wanted = null } = props;
  const t = useTranslations("gear.boxes");
  const [moving, setMoving] = useState(false);
  const here = stackParts(data.hive, colonyId);
  const [value, setValue] = useState(() => {
    const now = arrangementOf(data, colonyId);
    const free = data.hive.assets.some((a) => a.id === wanted) && !data.hive.placements.some((p) => p.assetId === wanted && !p.toAt);
    return free && wanted ? putIn(data, now, { assetId: wanted }) : now;
  });
  if (moving) {
    return (
      <>
        <button type="button" className={cn(action({ kind: "quiet" }), "self-start")} onClick={() => setMoving(false)}>
          {t("oneByOne")}
        </button>
        <MoveGearForm {...props} />
      </>
    );
  }
  const changes = arrangeChanges(data, colonyId, value, at);
  const { data: after, problem } = previewEvents(data, toEvents(changes, at));
  return (
    <>
      <StackEditor data={data} colonyId={colonyId} value={value} onChange={setValue} visit initial={here.some((p) => p.asset.id === wanted) ? wanted : null} />
      <MixedWarning data={after} colonyId={colonyId} />
      <SaveButton label={t("save")} missing={changes.length === 0 ? t("same") : null} problem={problem} busy={busy} onSave={() => onSave(changes)} />
      {here.length > 0 && (
        <button type="button" className={action({ kind: "quiet" })} onClick={() => setMoving(true)}>
          {t("moveAll")}
        </button>
      )}
    </>
  );
}
