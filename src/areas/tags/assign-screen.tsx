"use client";

/** A blank tag: put it on a part already here, or register a new one. Works without reception. */
import { nanoid } from "nanoid";
import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useAssetName } from "@/areas/inspect/text";
import { navigate } from "@/components/app/navigation";
import { useActor } from "@/components/group/group-context";
import { action, Card, CollapsedSection, LoadingScreen, MessageScreen, Screen } from "@/components/hive/screen";
import { Input } from "@/components/ui/input";
import { useHive } from "@/lib/client/hive-store";
import type { HiveEventInput } from "@/lib/hive/events";
import { resolveScan } from "@/lib/hive/resolve";
import { ASSET_KINDS, DEPTHS } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { partHref } from "./open-drafts";
import { measured, partsNumbered, startingPart, untagged, type PartForm } from "./parts";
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
  const [creating, setCreating] = useState(free.length === 0);
  const [busy, setBusy] = useState(false);
  const shown = filter.trim() ? partsNumbered(data.hive.assets, filter) : free;

  async function save(change: Pick<HiveEventInput, "type" | "data">) {
    if (busy) return;
    setBusy(true);
    const input = { clientId: nanoid(), at: new Date().toISOString(), ...change } as HiveEventInput;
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
                  onClick={() => void save({ type: "tag.assigned", data: { token, assetId: asset.id } })}
                >
                  {name(asset)}
                  <span className="text-sm font-normal">{place(asset)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <CollapsedSection title={t("new")} summary={t("newHint")} open={creating} onToggle={() => setCreating(!creating)}>
        <NewPart
          busy={busy}
          onSave={(part) => void save({ type: "asset.registered", data: { token, asset: { id: nanoid(), ...part } } })}
        />
      </CollapsedSection>
    </Screen>
  );
}

const FRAMES = [5, 8, 9, 10];
const field = "h-[52px] rounded-[10px] text-lg md:text-lg";

function NewPart({ busy, onSave }: { busy: boolean; onSave: (part: PartForm) => void }) {
  const t = useTranslations("tags.assign");
  const kinds = useTranslations("hive.kinds");
  const depths = useTranslations("hive.depths");
  const { data } = useHive();
  const { assets } = data.hive;
  const id = useId();
  const types = data.types.filter((type) => !type.archivedAt);
  const [part, setPart] = useState<PartForm>(() => startingPart(assets, "box", assets.at(-1)?.typeId ?? types[0]?.id ?? ""));
  const needs = measured(part.kind, types.find((type) => type.id === part.typeId)?.stingless ?? false);
  const taken = partsNumbered(assets, part.code).length > 0;
  const again = (kind: PartForm["kind"], typeId: string) => setPart({ ...startingPart(assets, kind, typeId), code: part.code });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...part, code: part.code.trim(), frames: needs.frames ? part.frames : null, depth: needs.depth ? part.depth : null });
      }}
    >
      <Choice label={t("kind")} options={ASSET_KINDS.map((kind) => ({ value: kind, label: kinds(kind) }))} value={part.kind} onPick={(kind) => again(kind, part.typeId)} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-type`} className="font-bold">
          {t("type")}
        </label>
        <select id={`${id}-type`} value={part.typeId} onChange={(e) => again(part.kind, e.target.value)} className={cn(field, "border border-input bg-card px-3")}>
          {types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-code`} className="font-bold">
          {t("code")}
        </label>
        <Input id={`${id}-code`} required value={part.code} onChange={(e) => setPart({ ...part, code: e.target.value })} inputMode="numeric" autoComplete="off" maxLength={12} className={field} aria-describedby={`${id}-taken`} />
        <p id={`${id}-taken`} className="text-sm font-bold text-problem">
          {taken && t("taken")}
        </p>
      </div>
      {needs.frames && (
        <>
          <Choice label={t("frames")} options={FRAMES.map((n) => ({ value: n, label: String(n) }))} value={part.frames} onPick={(frames) => setPart({ ...part, frames })} />
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={`${id}-frames`}>{t("otherFrames")}</label>
            <Input
              id={`${id}-frames`}
              type="number"
              min={1}
              max={60}
              value={part.frames ?? ""}
              onChange={(e) => setPart({ ...part, frames: e.target.value ? Number(e.target.value) : null })}
              className={cn(field, "w-24")}
            />
          </div>
        </>
      )}
      {needs.depth && (
        <Choice label={t("depth")} options={DEPTHS.map((depth) => ({ value: depth, label: depths(depth) }))} value={part.depth} onPick={(depth) => setPart({ ...part, depth })} />
      )}
      <button type="submit" disabled={busy || !part.code.trim() || !part.typeId} className={action()}>
        {t("save")}
      </button>
    </form>
  );
}

function Choice<T extends string | number>({ label, options, value, onPick }: { label: string; options: { value: T; label: string }[]; value: T | null; onPick: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <span className="font-bold">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onPick(o.value)} className={cn(action({ kind: o.value === value ? "chosen" : "plain" }), "min-w-16 flex-1")}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
