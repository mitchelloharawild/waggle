"use client";

/** Requeening, treatments and dated records. */
import { nanoid } from "nanoid";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { action, Card } from "@/components/hive/screen";
import { currentQueen } from "@/lib/hive/lineage";
import { fromLocalInput } from "@/lib/time";
import { previewEvents, toEvents, type Change } from "../changes";
import { Choice, NoteField, SaveButton, TextField } from "../fields";
import { QueenFields, useQueenMissing } from "../queen-fields";
import { draftToQueen, emptyQueen } from "../queens";
import { useDates } from "../text";
import type { ChangeFormProps } from "./types";

export function RequeenForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.requeen");
  const colony = data.hive.colonies.find((c) => c.id === colonyId)!;
  const current = currentQueen(data.hive, colonyId);
  const [draft, setDraft] = useState(() => emptyQueen(nanoid(), "here"));
  const queenMissing = useQueenMissing();
  const arriving = { colony, at, timezone: data.group.timezone };
  const queen = draftToQueen(data.hive, draft, arriving);
  const changes: Change[] = [{ type: "queen.changed", colonyId, data: { queen } }];
  const { problem } = previewEvents(data, toEvents(changes, at));
  return (
    <>
      {current && <p>{t("replaces", { queen: current.name })}</p>}
      <Card title={t("newQueen")}>
        <QueenFields
          data={data}
          arriving={arriving}
          arrivals={[
            { value: "here", label: t("here") },
            { value: "other", label: t("other") },
            { value: "bought", label: t("bought") },
            { value: "swarm", label: t("swarm") },
            { value: "unknown", label: t("unknown") },
          ]}
          value={draft}
          onChange={setDraft}
        />
      </Card>
      <SaveButton label={t("save")} missing={queenMissing(draft)} problem={problem} busy={busy} onSave={() => onSave(changes)} />
      {current && (
        <button type="button" disabled={busy} className={action({ kind: "plain" })} onClick={() => onSave([{ type: "queen.ended", colonyId, data: { queenId: current.id } }])}>
          {t("goneOnly", { queen: current.name })}
        </button>
      )}
    </>
  );
}

function TreatForm({ data, colonyId, at, onSave, busy }: ChangeFormProps) {
  const t = useTranslations("gear.treat");
  const dates = useDates();
  const [product, setProduct] = useState("");
  const [batch, setBatch] = useState("");
  const [amount, setAmount] = useState("");
  const [removeOn, setRemoveOn] = useState("");
  const [note, setNote] = useState("");
  const open = data.hive.treatments.filter((x) => x.colonyId === colonyId && !x.removedAt);
  const removeBy = removeOn ? fromLocalInput(`${removeOn}T12:00`, data.group.timezone) : null;
  const changes: Change[] = [
    {
      type: "treated",
      colonyId,
      data: { product: product.trim(), batch: batch.trim() || null, amount: amount.trim() || null, removeBy: removeBy?.toISOString() ?? null, note: note.trim() || null },
    },
  ];
  const { problem } = previewEvents(data, toEvents(changes, at));
  const tooSoon = removeBy !== null && removeBy.getTime() < Date.parse(at) - 86_400_000;
  return (
    <>
      {open.length > 0 && (
        <Card title={t("inHive")}>
          <ul className="flex flex-col gap-3">
            {open.map((x) => (
              <li key={x.id} className="flex items-center gap-3">
                <span className="flex-1 text-sm">
                  <strong className="text-base">{x.product}</strong>
                  <br />
                  {x.removeBy ? t("inUntil", { from: dates.day(x.startedAt), to: dates.day(x.removeBy) }) : t("inSince", { from: dates.day(x.startedAt) })}
                </span>
                <button type="button" disabled={busy} aria-label={t("takenOutNamed", { product: x.product })} className={action({ kind: "plain" })} onClick={() => onSave([{ type: "treatment.removed", colonyId, data: { treatmentId: x.id } }])}>
                  {t("takenOut")}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={t("new")}>
        <TextField label={t("product")} value={product} maxLength={80} suggestions={[...new Set(data.hive.treatments.map((x) => x.product))]} onChange={setProduct} />
        <TextField label={t("batch")} value={batch} maxLength={80} onChange={setBatch} />
        <TextField label={t("amount")} value={amount} maxLength={80} onChange={setAmount} />
        <TextField label={t("removeOn")} hint={t("removeHint")} type="date" value={removeOn} onChange={setRemoveOn} />
        <NoteField label={t("note")} value={note} onChange={setNote} />
      </Card>
      <p className="text-sm text-muted-foreground">{t("label")}</p>
      <SaveButton label={t("save")} missing={!product.trim() ? t("productMissing") : tooSoon ? t("tooSoon") : null} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

/** A dated record with an optional amount. */
function RecordForm({ type, data, colonyId, at, onSave, busy }: ChangeFormProps & { type: "fed" | "harvested" | "trap.set" }) {
  const t = useTranslations("gear.record");
  const key = type === "trap.set" ? "trap" : type;
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const changes: Change[] = [{ type, colonyId, data: { what: what.trim() || null, amount: amount.trim() || null, note: note.trim() || null } }];
  const { problem } = previewEvents(data, toEvents(changes, at));
  return (
    <>
      <Card>
        <TextField label={t(`${key}.what`)} placeholder={t(`${key}.example`)} value={what} maxLength={80} onChange={setWhat} />
        <TextField label={t("amount")} placeholder={t(`${key}.amountExample`)} value={amount} maxLength={80} onChange={setAmount} />
        <NoteField label={t("note")} value={note} onChange={setNote} />
      </Card>
      <SaveButton label={t("save")} problem={problem} busy={busy} onSave={() => onSave(changes)} />
    </>
  );
}

export const FeedForm = (props: ChangeFormProps) => <RecordForm {...props} type="fed" />;
export const HarvestForm = (props: ChangeFormProps) => <RecordForm {...props} type="harvested" />;

export function TreatOrTrapForm(props: ChangeFormProps) {
  const t = useTranslations("gear.treat");
  const [what, setWhat] = useState<"treatment" | "trap">("treatment");
  return (
    <>
      <Choice label={t("what")} hideLabel columns={2} options={(["treatment", "trap"] as const).map((v) => ({ value: v, label: t(v) }))} value={what} onChange={setWhat} />
      {what === "treatment" ? <TreatForm {...props} /> : <RecordForm {...props} type="trap.set" />}
    </>
  );
}
