"use client";

/** The list of parts, one part, and registering new ones. */
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AppLink, navigate, useLocation } from "@/components/app/navigation";
import { leave, useChanged, useUnsaved } from "@/components/app/unsaved";
import { partPiece, PieceDrawing } from "@/components/hive/hive-drawing";
import { Photos } from "@/components/hive/photos";
import { action, Card, CollapsedSection, LinkRow, MessageScreen, Screen } from "@/components/hive/screen";
import { activeTags, untagged } from "@/areas/tags/parts";
import { useHive } from "@/lib/client/hive-store";
import { ASSET_KINDS, type AssetRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { previewEvents, toEvents, type Change } from "./changes";
import { NoteField, SaveButton, SelectField, TextField } from "./fields";
import { isComplete, NewPartFields, PartRow, SizeFields } from "./part-picker";
import { BOX_KINDS, drawnPart, newPart, startingSize, type NewAsset, type Picked } from "./parts";
import { useSaveChanges } from "./save";
import { useDates, usePartText } from "./text";

const STATUS_ORDER = ["use", "storage", "cleaning", "retired"] as const;

export function AssetsScreen() {
  const t = useTranslations("gear.assets");
  const statuses = useTranslations("hive.statuses");
  const { data } = useHive();
  const base = `/groups/${data.group.id}`;
  const { assets, placements, colonies } = data.hive;
  const colonyOf = (asset: AssetRow) => {
    const placement = placements.find((p) => p.assetId === asset.id && !p.toAt);
    return colonies.find((c) => c.id === placement?.colonyId)?.name;
  };
  const [open, setOpen] = useState<string | null>(null);
  const missing = untagged(data.hive).length;
  const sorted = [...assets].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  return (
    <Screen title={t("title")} link={{ href: base, label: t("allColonies") }}>
      <AppLink href={`${base}/assets/new`} className={action()}>
        {t("add")}
      </AppLink>
      {assets.length === 0 && <p>{t("none")}</p>}
      {STATUS_ORDER.map((status) => {
        const rows = sorted.filter((a) => a.status === status);
        return (
          rows.length > 0 && (
            <CollapsedSection key={status} title={statuses(status)} summary={t("count", { count: rows.length })} open={open === status} onToggle={() => setOpen(open === status ? null : status)}>
              <ul className="flex flex-col divide-y">
                {rows.map((asset) => (
                  <li key={asset.id}>
                    <AppLink href={`${base}/assets/${asset.id}`} className="block py-1">
                      <PartRow types={data.types} part={asset} detail={colonyOf(asset)} />
                    </AppLink>
                  </li>
                ))}
              </ul>
            </CollapsedSection>
          )
        );
      })}
      <Card title={t("tags")} className="pb-1">
        <ul className="flex flex-col divide-y">
          <li>
            <LinkRow href={`${base}/tags/print`} label={t("printTags")} hint={t("untagged", { count: missing })} />
          </li>
          <li>
            <LinkRow href={`${base}/tags`} label={t("manageTags")} hint={t("manageTagsHint")} />
          </li>
        </ul>
      </Card>
      <Card className="py-1">
        <LinkRow href={`${base}/types`} label={t("types")} hint={t("typesHint")} />
      </Card>
    </Screen>
  );
}

export function NewAssetScreen() {
  const t = useTranslations("gear.newAsset");
  const { data, save, busy } = useSaveChanges();
  // A blank tag that was just scanned goes on the new part.
  const token = useLocation()?.searchParams.get("token") ?? null;
  const base = `/groups/${data.group.id}`;
  const [draft, setDraft] = useState<NewAsset>(() => {
    const type = data.types.find((x) => x.key === "langstroth") ?? data.types[0];
    return newPart(data.hive.assets, [], "box", type.id, startingSize(type.drawing)).asset!;
  });
  const [count, setCount] = useState("1");
  const [now] = useState(() => new Date().toISOString());
  const copies = token ? 1 : Number(count);
  const countWrong = !(Number.isInteger(copies) && copies >= 1 && copies <= 30);
  const changes: Change[] = [{ type: "asset.registered", data: { asset: { ...draft, code: draft.code.trim() }, token } }];
  const { problem } = previewEvents(data, toEvents(changes, now));
  const store = () => {
    const made: Picked[] = [{ assetId: draft.id, asset: { ...draft, code: draft.code.trim() } }];
    while (made.length < copies) {
      const next = newPart(data.hive.assets, made, draft.kind, draft.typeId, { frames: null, depth: null });
      made.push({ ...next, asset: { ...draft, id: next.assetId, code: next.asset!.code } });
    }
    const all = made.map((p): Change => ({ type: "asset.registered", data: { asset: p.asset!, token } }));
    return save(all, new Date().toISOString());
  };
  const submit = async () => {
    if (await store()) navigate(copies === 1 ? `${base}/assets/${draft.id}` : `${base}/assets`);
  };
  const missing = !isComplete(draft) ? t("incomplete") : countWrong ? t("countWrong") : null;
  useUnsaved(useChanged([draft, count]) && !busy, missing || problem ? null : store);
  return (
    <Screen title={t("title")} link={{ href: `${base}/assets`, label: t("cancel") }}>
      <Card>
        <NewPartFields data={data} kinds={[...ASSET_KINDS]} value={draft} onChange={setDraft} />
        <NoteField label={t("notes")} value={draft.notes ?? ""} onChange={(notes) => setDraft({ ...draft, notes: notes || null })} />
        {!token && <TextField label={t("count")} hint={t("countHint")} type="number" inputMode="numeric" min={1} max={30} value={count} onChange={setCount} />}
      </Card>
      <SaveButton label={t("save")} missing={missing} problem={problem} busy={busy} onSave={submit} />
    </Screen>
  );
}

export function AssetScreen({ params: { assetId } }: { params: Record<string, string> }) {
  const t = useTranslations("gear.asset");
  const statuses = useTranslations("hive.statuses");
  const text = usePartText();
  const dates = useDates();
  const { data, save, busy, settle } = useSaveChanges();
  const scanned = useLocation()?.searchParams.has("scanned") ?? false;
  const [open, setOpen] = useState<"add" | "clean" | "edit" | null>(null);
  const asset = data.hive.assets.find((a) => a.id === assetId);
  if (!asset) return <MessageScreen title={t("missing")} />;
  const base = `/groups/${data.group.id}`;
  const name = text.name(asset);
  const placement = data.hive.placements.find((p) => p.assetId === asset.id && !p.toAt);
  const colony = data.hive.colonies.find((c) => c.id === placement?.colonyId);
  const type = data.types.find((x) => x.id === asset.typeId);
  const piece = partPiece(drawnPart(data.types, asset));
  const live = data.hive.colonies.filter((c) => !c.endedAt);
  const tag = activeTags(data.hive).find((x) => x.asset?.id === asset.id)?.tag;
  const size = text.size(asset);
  const status = colony ? t("inUse", { name: colony.name, date: dates.day(placement!.fromAt) }) : t("statusSince", { status: statuses(asset.status), date: dates.day(asset.statusSince) });
  const record = async (change: Change) => {
    const saved = await save([change], new Date().toISOString());
    if (saved) setOpen(null);
    settle();
    return saved;
  };
  const toggle = (what: typeof open) => leave(() => setOpen(open === what ? null : what));
  return (
    <Screen title={name} eyebrow={scanned ? t("scanned", { part: name }) : type?.name} link={{ href: `${base}/assets`, label: t("all") }} detail={size ? t("detail", { size, status }) : status}>
      {piece && (
        <div className="flex justify-center">
          <PieceDrawing piece={piece} width={210} />
        </div>
      )}
      {colony && (
        <>
          <AppLink href={`${base}/colonies/${colony.id}`} className={action()}>
            {t("openColony", { name: colony.name })}
          </AppLink>
          <AppLink href={`${base}/colonies/${colony.id}/inspect?do=boxes&asset=${asset.id}`} className={action({ kind: "plain" })}>
            {t("takeOut")}
          </AppLink>
        </>
      )}
      {!colony && asset.status !== "retired" && (
        <>
          {live.length > 0 && (
            <button type="button" aria-expanded={open === "add"} className={action()} onClick={() => toggle("add")}>
              {t("addToColony")}
            </button>
          )}
          {open === "add" && (
            <Card title={t("whichColony")}>
              <ul className="flex flex-col divide-y">
                {live.map((c) => (
                  <li key={c.id}>
                    <AppLink href={`${base}/colonies/${c.id}/inspect?do=boxes&asset=${asset.id}`} className="flex min-h-14 items-center justify-between gap-3">
                      <strong>{c.name}</strong>
                      <span className="text-sm text-muted-foreground">{data.sites.find((s) => s.id === c.siteId)?.name}</span>
                    </AppLink>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {BOX_KINDS.includes(asset.kind) && (
            <AppLink href={`${base}/colonies/new?asset=${asset.id}`} className={action({ kind: "plain" })}>
              {t("startColony")}
            </AppLink>
          )}
        </>
      )}
      <WhereItHasBeen asset={asset} inUse={Boolean(colony)} />
      {asset.notes && (
        <Card title={t("notes")}>
          <p className="whitespace-pre-wrap">{asset.notes}</p>
        </Card>
      )}
      <Photos target={{ kind: "asset", id: asset.id }} />
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" aria-expanded={open === "clean"} className={action({ kind: "plain" })} onClick={() => toggle("clean")}>
          {t("recordCleaning")}
        </button>
        {colony ? null : asset.status === "retired" ? (
          <button type="button" disabled={busy} className={action({ kind: "plain" })} onClick={() => leave(() => void record({ type: "asset.status", data: { assetId: asset.id, status: "storage" } }))}>
            {t("unretire")}
          </button>
        ) : (
          <button type="button" disabled={busy} className={action({ kind: "plain" })} onClick={() => leave(() => void record({ type: "asset.status", data: { assetId: asset.id, status: "retired" } }))}>
            {t("retire")}
          </button>
        )}
        {asset.status === "storage" && (
          <button type="button" disabled={busy} className={action({ kind: "plain" })} onClick={() => leave(() => void record({ type: "asset.status", data: { assetId: asset.id, status: "cleaning" } }))}>
            {t("needsCleaning")}
          </button>
        )}
        <button type="button" aria-expanded={open === "edit"} className={action({ kind: "plain" })} onClick={() => toggle("edit")}>
          {t("edit")}
        </button>
        {asset.status !== "retired" && (
          <AppLink href={`${base}/tags/print?${tag ? `tags=${tag.id}` : `asset=${asset.id}`}`} className={action({ kind: "plain" })}>
            {t("printLabel")}
          </AppLink>
        )}
      </div>
      {open === "clean" && <CleaningCard busy={busy} onSave={(method) => record({ type: "asset.cleaned", data: { assetId: asset.id, method } })} />}
      {open === "edit" && <EditCard asset={asset} busy={busy} onSave={record} />}
    </Screen>
  );
}

function CleaningCard({ busy, onSave }: { busy: boolean; onSave: (method: string | null) => Promise<boolean> }) {
  const t = useTranslations("gear.cleaning");
  const [method, setMethod] = useState("");
  const store = () => onSave(method.trim() || null);
  useUnsaved(Boolean(method.trim()) && !busy, store);
  const usual = [t("scorched"), t("scraped"), t("washed"), t("irradiated")];
  return (
    <Card title={t("title")}>
      <TextField label={t("method")} value={method} maxLength={80} onChange={setMethod} />
      <div className="grid grid-cols-2 gap-1.5">
        {usual.map((m) => (
          <button key={m} type="button" aria-pressed={method === m} className={cn(action({ kind: method === m ? "chosen" : "plain" }), "rounded-[10px]")} onClick={() => setMethod(m)}>
            {m}
          </button>
        ))}
      </div>
      <SaveButton label={t("save")} busy={busy} onSave={() => void store()} />
    </Card>
  );
}

function EditCard({ asset, busy, onSave }: { asset: AssetRow; busy: boolean; onSave: (change: Change) => Promise<boolean> }) {
  const t = useTranslations("gear.newAsset");
  const parts = useTranslations("gear.newPart");
  const { data } = useHive();
  const [draft, setDraft] = useState({ code: asset.code, typeId: asset.typeId, frames: asset.frames, depth: asset.depth, notes: asset.notes ?? "" });
  const missing = draft.code.trim() && draft.frames !== 0 ? null : t("incomplete");
  const store = () => onSave({ type: "asset.updated", data: { assetId: asset.id, patch: { ...draft, code: draft.code.trim(), notes: draft.notes.trim() || null } } });
  useUnsaved(useChanged(draft) && !busy, missing ? null : store);
  return (
    <Card title={t("edit")}>
      <TextField label={parts("number")} value={draft.code} maxLength={12} onChange={(code) => setDraft({ ...draft, code })} />
      <SelectField label={parts("type")} value={draft.typeId} onChange={(typeId) => setDraft({ ...draft, typeId })} options={data.types.map((x) => ({ value: x.id, label: x.name }))} />
      {asset.kind === "box" && <SizeFields value={draft} onChange={(size) => setDraft({ ...draft, ...size })} />}
      <NoteField label={t("notes")} value={draft.notes} onChange={(notes) => setDraft({ ...draft, notes })} />
      <SaveButton
        label={t("saveEdit")}
        busy={busy}
        missing={missing}
        onSave={() => void store()}
      />
    </Card>
  );
}

/** Colonies and storage, newest first. Cleaning and disease come from the server, so they need reception. */
function WhereItHasBeen({ asset, inUse }: { asset: AssetRow; inUse: boolean }) {
  const t = useTranslations("gear.asset");
  const statuses = useTranslations("hive.statuses");
  const dates = useDates();
  const { data, waiting, online } = useHive();
  const trpc = useTRPC();
  const history = useQuery(trpc.gear.assetHistory.queryOptions({ groupId: data.group.id, assetId: asset.id }, { refetchOnMount: "always" }));
  const placements = data.hive.placements.filter((p) => p.assetId === asset.id).sort((a, b) => Date.parse(b.fromAt) - Date.parse(a.fromAt));
  // Cleaning recorded on this phone and not sent yet.
  const unsent = waiting.flatMap(({ item }) =>
    item.kind === "event" && item.input.type === "asset.cleaned" && item.input.data.assetId === asset.id ? [{ id: item.input.clientId, at: item.input.at, method: item.input.data.method ?? null }] : [],
  );
  const stored = (history.data?.records ?? []).filter((r) => r.type === "asset.cleaned");
  const cleaned = [...unsent, ...stored.filter((r) => !unsent.some((u) => u.id === r.id))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const cleaning = (from: string | null, to: string | null) =>
    cleaned
      .filter((r) => (!from || Date.parse(r.at) >= Date.parse(from)) && (!to || Date.parse(r.at) < Date.parse(to)))
      .map((r) => t("cleaned", { how: r.method ?? t("cleanedPlain"), date: dates.day(r.at) }));
  const found = (placementId: string) =>
    (history.data?.found ?? []).filter((f) => f.placementId === placementId).map((f) => t(f.answer === null ? "foundPlain" : "found", { what: f.label, answer: f.answer?.toLowerCase() ?? "", month: dates.month(f.at) }));
  const lines: { key: string; title: string; detail: string[] }[] = [];
  const [last] = placements;
  if (!inUse) lines.push({ key: "now", title: statuses(asset.status), detail: [t("since", { date: dates.fullDay(asset.statusSince) }), ...cleaning(last?.toAt ?? null, null)] });
  placements.forEach((p, i) => {
    lines.push({
      key: p.id,
      title: data.hive.colonies.find((c) => c.id === p.colonyId)?.name ?? "",
      detail: [dates.months(p.fromAt, p.toAt), ...found(p.id), ...cleaning(p.fromAt, p.toAt)],
    });
    const before = placements[i + 1];
    const between = cleaning(before?.toAt ?? null, p.fromAt);
    if (between.length) lines.push({ key: `${p.id}-before`, title: t("outOfUse"), detail: between });
  });
  return (
    <Card title={t("whereBeen")}>
      <ul className="flex flex-col gap-3">
        {lines.map((l) => (
          <li key={l.key}>
            <strong>{l.title}</strong>
            <br />
            <span className="text-sm text-muted-foreground">{l.detail.join(". ")}</span>
          </li>
        ))}
      </ul>
      {!history.data && (!online || history.isError || history.fetchStatus === "paused") && <p className="text-sm">{t("needsReception")}</p>}
    </Card>
  );
}
