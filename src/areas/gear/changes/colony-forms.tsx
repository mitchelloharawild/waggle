"use client";

/** Splitting, combining, swarming, moving to another site, renaming and ending a colony. */
import { nanoid } from "nanoid";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Card } from "@/components/hive/screen";
import { currentQueen } from "@/lib/hive/lineage";
import type { EndReason, ReleasedStatus } from "@/lib/hive/types";
import { excluderAsset, nextAboveExcluder, previewEvents, stackParts, toEvents, type Change } from "../changes";
import { ColonyFields, draftToColony, emptyColony, SiteField, useColonyMissing, usePartsMissing } from "../colony-fields";
import { Choice, NoteField, ReleaseChoice, SaveButton, SelectField, TextField, TickList } from "../fields";
import { PartsEditor } from "../part-picker";
import { BOX_KINDS, hasBuiltInEnds, inStackOrder, pickedInfo, startingParts, startingSize, type Picked } from "../parts";
import { ExcluderPicker, HiveFigure, HivePair, MixedWarning } from "../stack";
import { usePartText } from "../text";
import type { ChangeFormProps } from "./types";

export function SplitForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.split");
  const text = usePartText();
  const { hive } = data;
  const parent = hive.colonies.find((c) => c.id === colonyId)!;
  const type = data.types.find((x) => x.id === parent.typeId)!;
  const stack = stackParts(hive, colonyId);
  const boxes = stack.filter((p) => BOX_KINDS.includes(p.asset.kind));
  const hasQueen = currentQueen(hive, colonyId) !== undefined;
  const [id] = useState(nanoid);
  const [name, setName] = useState("");
  const [siteId, setSiteId] = useState(parent.siteId);
  const [going, setGoing] = useState<Set<string>>(new Set());
  // A new base and lid to start with; a box comes from this hive or is added.
  const [ends] = useState<Picked[]>(() => startingParts(hive.assets, type, startingSize(type.drawing), [], ["base", "lid"]));
  const [chosen, setChosen] = useState<Picked[]>(ends);
  const [queen, setQueen] = useState<"stays" | "moves" | null>(null);
  const [below, setBelow] = useState<string | null | undefined>(undefined);
  const partsMissing = usePartsMissing();

  const taken = boxes.filter((p) => going.has(p.asset.id)).map((p) => ({ assetId: p.asset.id, role: p.role, fromColonyId: colonyId }));
  const firstBox = [...taken, ...chosen].map((p) => pickedInfo(hive.assets, p)).find((p) => BOX_KINDS.includes(p.kind));
  // The new base and lid are set aside while the bees go into a hive with its own.
  const builtIn = hasBuiltInEnds(data.types.find((x) => x.id === (firstBox?.typeId ?? parent.typeId))?.drawing ?? "custom");
  const isAside = (p: Picked) => builtIn && ends.some((e) => e.assetId === p.assetId);
  const extra = chosen.filter((p) => !isAside(p));
  const parts = inStackOrder(hive.assets, [...taken, ...extra]);
  const excluder = excluderAsset(hive, colonyId);
  const loose = excluder !== null && going.has(excluder);
  const excluderBelow = below === undefined ? nextAboveExcluder(stack, excluder, going) : below;
  const colony = { id, name: name.trim(), siteId, typeId: firstBox?.typeId ?? parent.typeId };
  const split: Change = { type: "colony.split", colonyId, data: { colony, parts, queen: hasQueen ? (queen ?? "stays") : "stays" } };
  const changes: Change[] = loose && excluderBelow ? [split, { type: "excluder.set", colonyId, data: { belowAssetId: excluderBelow } }] : [split];
  const { data: after, problem } = previewEvents(data, toEvents(changes, at));
  const missing =
    (name.trim() ? null : t("nameMissing")) ??
    partsMissing(hive.assets, parts) ??
    (going.size === boxes.length && boxes.length > 0 ? t("leaveOne") : null) ??
    (hasQueen && !queen ? t("queenMissing") : null);
  return (
    <>
      <Card>
        <TextField label={t("name")} value={name} maxLength={60} onChange={setName} />
        <SiteField data={data} value={siteId} onChange={setSiteId} />
      </Card>
      {boxes.length > 0 && (
        <Card title={t("boxes")}>
          <TickList
            label={t("boxes")}
            options={boxes.toReversed().map((p) => ({ value: p.asset.id, label: text.name(p.asset), detail: text.size(p.asset) }))}
            value={going}
            onChange={(next) => {
              setGoing(next);
              setBelow(undefined);
            }}
          />
        </Card>
      )}
      <Card title={t("other")}>
        <p className="text-sm text-muted-foreground">{t(builtIn ? "otherHintBuiltIn" : "otherHint")}</p>
        <PartsEditor data={data} typeId={parent.typeId} colonyId={colonyId} value={extra} onChange={(next) => setChosen([...chosen.filter(isAside), ...next])} />
      </Card>
      {hasQueen && (
        <Card>
          <Choice
            label={t("queen")}
            columns={2}
            options={[
              { value: "stays", label: parent.name },
              { value: "moves", label: name.trim() || t("newColony") },
            ]}
            value={queen}
            onChange={setQueen}
          />
          <p className="text-sm text-muted-foreground">{t("queenHint")}</p>
        </Card>
      )}
      {!problem && loose && (
        <Card title={t("excluder", { name: parent.name })}>
          <ExcluderPicker data={after} stack={stackParts(after.hive, colonyId)} value={excluderBelow} onChange={setBelow} />
        </Card>
      )}
      {!problem && (
        <Card title={t("result")}>
          <HivePair>
            <HiveFigure data={after} colonyId={colonyId} title={parent.name} empty={t("noHive")} />
            <HiveFigure data={after} colonyId={id} title={name.trim() || t("newColony")} empty={t("noHive")} />
          </HivePair>
        </Card>
      )}
      <MixedWarning data={after} colonyId={id} />
      <SaveButton label={t("save")} missing={missing} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export function CombineForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.combine");
  const text = usePartText();
  const { hive } = data;
  const from = hive.colonies.find((c) => c.id === colonyId)!;
  const others = hive.colonies.filter((c) => !c.endedAt && c.id !== colonyId).sort((a, b) => Number(b.siteId === from.siteId) - Number(a.siteId === from.siteId));
  const boxes = stackParts(hive, colonyId).filter((p) => BOX_KINDS.includes(p.asset.kind));
  const [intoId, setIntoId] = useState("");
  const [going, setGoing] = useState<Set<string>>(() => new Set(boxes.map((p) => p.asset.id)));
  const [to, setTo] = useState<ReleasedStatus>("storage");
  const [picked, setPicked] = useState<"this" | "into" | null>(null);
  const into = others.find((c) => c.id === intoId);
  const mine = currentQueen(hive, colonyId);
  const theirs = into && currentQueen(hive, into.id);
  const queen = mine && theirs ? picked : mine ? "this" : "into";
  const parts = boxes.filter((p) => going.has(p.asset.id)).map((p) => ({ assetId: p.asset.id, role: p.role, fromColonyId: colonyId }));
  const changes: Change[] = into ? [{ type: "colony.combined", colonyId, data: { intoColonyId: into.id, parts, to, queen: queen ?? "into" } }] : [];
  const { data: after, problem } = previewEvents(data, toEvents(changes, at));
  if (others.length === 0) return <p>{t("noOthers")}</p>;
  return (
    <>
      <p>{t("hint", { name: from.name })}</p>
      <Card>
        <SelectField
          label={t("into")}
          value={intoId}
          onChange={(id) => {
            setIntoId(id);
            setPicked(null);
          }}
          options={[{ value: "", label: t("choose") }, ...others.map((c) => ({ value: c.id, label: c.name }))]}
        />
      </Card>
      {into && (
        <Card>
          <HivePair>
            <HiveFigure data={data} colonyId={colonyId} title={from.name} empty={t("noHive")} />
            <HiveFigure data={data} colonyId={into.id} title={into.name} empty={t("noHive")} />
          </HivePair>
        </Card>
      )}
      {boxes.length > 0 && (
        <Card title={t("boxes")}>
          <TickList label={t("boxes")} options={boxes.toReversed().map((p) => ({ value: p.asset.id, label: text.name(p.asset), detail: text.size(p.asset) }))} value={going} onChange={setGoing} />
          <ReleaseChoice label={t("rest")} value={to} onChange={setTo} />
        </Card>
      )}
      {into && mine && theirs && (
        <Card>
          <Choice
            label={t("queen")}
            columns={1}
            options={[
              { value: "this", label: t("queenFrom", { queen: mine.name, colony: from.name }) },
              { value: "into", label: t("queenFrom", { queen: theirs.name, colony: into.name }) },
            ]}
            value={picked}
            onChange={setPicked}
          />
          <p className="text-sm text-muted-foreground">{t("queenHint")}</p>
        </Card>
      )}
      {into && !problem && (
        <Card title={t("result")}>
          <HiveFigure data={after} colonyId={into.id} title={into.name} empty={t("noHive")} />
          <MixedWarning data={after} colonyId={into.id} />
        </Card>
      )}
      <SaveButton label={t("save")} missing={!into ? t("intoMissing") : queen ? null : t("queenMissing")} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export function SwarmedForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.swarmed");
  const from = data.hive.colonies.find((c) => c.id === colonyId)!;
  const [caught, setCaught] = useState<"no" | "yes" | null>(null);
  const [draft, setDraft] = useState(() => emptyColony(data, nanoid(), from.siteId));
  const [note, setNote] = useState("");
  const colonyMissing = useColonyMissing();
  const changes: Change[] = [
    { type: "colony.swarmed", colonyId, data: { caught: caught === "yes" ? { colony: draftToColony(draft), parts: draft.parts } : null, note: note.trim() || null } },
  ];
  const missing = caught === null ? t("choose") : caught === "yes" ? colonyMissing(data, draft) : null;
  const { problem } = previewEvents(data, missing ? [] : toEvents(changes, at));
  return (
    <>
      <p>{t("hint", { name: from.name })}</p>
      <Card>
        <Choice
          label={t("caught")}
          columns={2}
          options={[
            { value: "no", label: t("no") },
            { value: "yes", label: t("yes") },
          ]}
          value={caught}
          onChange={setCaught}
        />
        <NoteField label={t("note")} value={note} onChange={setNote} />
      </Card>
      {caught === "yes" && <ColonyFields data={data} value={draft} onChange={setDraft} />}
      <SaveButton label={t("save")} missing={missing} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export function SiteForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.site");
  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const [siteId, setSiteId] = useState(colony.siteId);
  const changes: Change[] = [{ type: "site.moved", colonyId, data: { siteId } }];
  const { problem } = previewEvents(data, toEvents(changes, at));
  return (
    <>
      <Card>
        <SiteField label={t("to")} data={data} value={siteId} onChange={setSiteId} />
      </Card>
      <p>{t("hint")}</p>
      <SaveButton label={t("save")} missing={siteId === colony.siteId ? t("same") : null} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export function EditColonyForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.edit");
  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const [name, setName] = useState(colony.name);
  const [typeId, setTypeId] = useState(colony.typeId);
  const [days, setDays] = useState(colony.inspectEveryDays ? String(colony.inspectEveryDays) : "");
  const inspectEveryDays = days === "" ? null : Number(days);
  const daysWrong = inspectEveryDays !== null && !(Number.isInteger(inspectEveryDays) && inspectEveryDays >= 1 && inspectEveryDays <= 365);
  const changes: Change[] = [{ type: "colony.updated", colonyId, data: { name: name.trim(), typeId, inspectEveryDays } }];
  const { problem } = previewEvents(data, toEvents(changes, at));
  return (
    <>
      <Card>
        <TextField label={t("name")} value={name} maxLength={60} onChange={setName} />
        <SelectField label={t("type")} value={typeId} onChange={setTypeId} options={data.types.filter((x) => !x.archivedAt || x.id === typeId).map((x) => ({ value: x.id, label: x.name }))} />
        <TextField label={t("days")} hint={t("daysHint")} type="number" inputMode="numeric" min={1} max={365} value={days} onChange={setDays} />
      </Card>
      <SaveButton label={t("save")} missing={!name.trim() ? t("nameMissing") : daysWrong ? t("daysWrong") : null} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

/** Reasons after which the hive went with the bees. */
const WENT_ALONG: ReadonlySet<EndReason> = new Set(["sold", "given", "stolen"]);
const REASONS = ["died", "absconded", "sold", "given", "stolen", "destroyed", "other"] as const satisfies EndReason[];

export function EndColonyForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.end");
  const releases = useTranslations("gear.release");
  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const parts = stackParts(data.hive, colonyId);
  const text = usePartText();
  const [reason, setReason] = useState<(typeof REASONS)[number] | null>(null);
  const [picked, setPicked] = useState<ReleasedStatus | null>(null);
  const [registration, setRegistration] = useState("");
  const [note, setNote] = useState("");
  const along = reason !== null && WENT_ALONG.has(reason);
  const to = picked ?? (along || reason === "destroyed" ? "retired" : "cleaning");
  const handedOver = reason === "sold" || reason === "given";
  const changes: Change[] = reason
    ? [{ type: "colony.ended", colonyId, data: { reason, to, ...(handedOver ? { newKeeperRegistration: registration.trim() || null } : {}), note: note.trim() || null } }]
    : [];
  const { problem } = previewEvents(data, toEvents(changes, at));
  const missing = !reason ? t("choose") : reason === "sold" && !registration.trim() ? t("registrationMissing") : null;
  return (
    <>
      <p>{t("hint", { name: colony.name })}</p>
      <Card>
        <Choice
          label={t("reason")}
          columns={2}
          options={REASONS.map((r) => ({ value: r, label: t(r) }))}
          value={reason}
          onChange={(next) => {
            setReason(next);
            setPicked(null);
          }}
        />
        {reason === "absconded" && <p className="text-sm text-muted-foreground">{t("abscondedHint")}</p>}
        {handedOver && (
          <TextField label={t("registration")} hint={t(reason === "sold" ? "registrationHint" : "registrationOptional")} value={registration} maxLength={40} onChange={setRegistration} />
        )}
      </Card>
      {reason && parts.length > 0 && (
        <Card>
          <Choice
            label={t("goTo", { parts: parts.toReversed().map((p) => text.name(p.asset)).join(", ") })}
            options={(["storage", "cleaning", "retired"] as const).map((v) => ({ value: v, label: v === "retired" && along ? t("wentAlong") : releases(v) }))}
            value={to}
            onChange={setPicked}
          />
        </Card>
      )}
      <Card>
        <NoteField label={t("note")} value={note} onChange={setNote} />
      </Card>
      <SaveButton label={t("save", { name: colony.name })} missing={missing} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}
