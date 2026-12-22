"use client";

/** Fields of a queen's record, with her mother filled in from how she arrived. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { CollapsedSection } from "@/components/hive/screen";
import type { Mating, Snapshot } from "@/lib/hive/types";
import { Choice, NoteField, SelectField, TextField } from "./fields";
import { draftToQueen, type Arrival, type Arriving, type QueenDraft } from "./queens";

const MARKS = ["white", "yellow", "red", "green", "blue"] as const;

/** A queen's mark in words: a known colour, or whatever was typed. */
export function useMarkText() {
  const t = useTranslations("gear.queen.marks");
  return (mark: string) => (t.has(mark as never) ? t(mark as never) : mark);
}

export function QueenFields({
  data,
  arriving,
  arrivals,
  value,
  onChange,
}: {
  data: Snapshot;
  arriving: Arriving;
  /** The ways of arriving that make sense here, in order. */
  arrivals: { value: Arrival; label: string }[];
  value: QueenDraft;
  onChange: (draft: QueenDraft) => void;
}) {
  const t = useTranslations("gear.queen");
  const markText = useMarkText();
  const [more, setMore] = useState(false);
  const { hive } = data;
  const queen = draftToQueen(hive, value, arriving);
  const set = (patch: Partial<QueenDraft>) => onChange({ ...value, ...patch });
  const reared = queen.origin === "reared";
  const colony = arriving.colony;
  const sources = hive.colonies.filter((c) => c.id !== colony?.id && hive.reigns.some((r) => r.colonyId === c.id)).sort((a, b) => Number(Boolean(a.endedAt)) - Number(Boolean(b.endedAt)));
  const otherMark = value.mark !== "" && !(MARKS as readonly string[]).includes(value.mark);
  const suggested = value.motherId === undefined && queen.motherId !== null;
  return (
    <div className="flex flex-col gap-3.5">
      <Choice
        label={t("arrival")}
        columns={1}
        options={arrivals}
        value={value.arrival}
        onChange={(arrival) => set({ arrival, motherId: undefined, line: undefined, sourceColonyId: arrival === "other" ? (value.sourceColonyId ?? sources[0]?.id ?? null) : null })}
      />
      {value.arrival === "other" && (
        <SelectField
          label={t("source")}
          value={value.sourceColonyId ?? ""}
          onChange={(id) => set({ sourceColonyId: id || null, motherId: undefined, line: undefined })}
          options={sources.length ? sources.map((c) => ({ value: c.id, label: c.name })) : [{ value: "", label: t("noSource") }]}
        />
      )}
      {queen.origin !== "bought" && (
        <SelectField
          label={t("mother")}
          hint={suggested ? t("motherSuggested") : undefined}
          value={queen.motherId ?? ""}
          onChange={(id) => set({ motherId: id || null, line: undefined })}
          options={[{ value: "", label: t("unknown") }, ...hive.queens.filter((q) => q.id !== value.id).map((q) => ({ value: q.id, label: q.name }))]}
        />
      )}
      {queen.origin === "bought" && <TextField label={t("breeder")} value={value.breeder} maxLength={80} onChange={(breeder) => set({ breeder })} />}
      <TextField label={t("name")} value={value.name ?? queen.name} maxLength={60} onChange={(name) => set({ name })} />
      <TextField label={t("year")} type="number" inputMode="numeric" min={1990} max={2100} value={value.year ?? String(queen.year ?? "")} onChange={(year) => set({ year })} />
      <Choice
        label={t("mark")}
        options={[{ value: "", label: t("noMark") }, ...MARKS.map((m) => ({ value: m as string, label: markText(m) }))]}
        value={otherMark ? null : value.mark}
        onChange={(mark) => set({ mark })}
      />
      <CollapsedSection title={t("more")} summary={queen.line ? t("lineIs", { line: queen.line }) : t("moreHint")} open={more} onToggle={() => setMore(!more)}>
        <div className="flex flex-col gap-3.5">
          <TextField label={t("line")} hint={value.line === undefined && queen.line ? t("lineSuggested") : undefined} value={value.line ?? queen.line ?? ""} maxLength={80} onChange={(line) => set({ line })} />
          <TextField label={t("otherMark")} value={otherMark ? value.mark : ""} maxLength={80} onChange={(mark) => set({ mark })} />
          {queen.origin !== "bought" && <TextField label={t("breeder")} value={value.breeder} maxLength={80} onChange={(breeder) => set({ breeder })} />}
          {reared && (
            <SelectField
              label={t("rearedIn")}
              value={queen.rearedInColonyId ?? ""}
              onChange={(id) => set({ rearedInColonyId: id || null })}
              options={[{ value: "", label: t("unknown") }, ...hive.colonies.map((c) => ({ value: c.id, label: c.name }))]}
            />
          )}
          <Choice
            label={t("mating")}
            columns={2}
            options={[
              { value: "", label: t("notRecorded") },
              ...(["open", "station", "instrumental"] as const).map((m) => ({ value: m as string, label: t(`matings.${m}`) })),
            ]}
            value={value.mating ?? ""}
            onChange={(m) => set({ mating: (m || null) as Mating | null })}
          />
          <NoteField label={t("matingNote")} value={value.matingNote} onChange={(matingNote) => set({ matingNote })} />
        </div>
      </CollapsedSection>
    </div>
  );
}

/** Why a queen's record cannot be saved yet, or null. */
export function useQueenMissing() {
  const t = useTranslations("gear.queen");
  return (draft: QueenDraft): string | null => {
    if (draft.name !== undefined && !draft.name.trim()) return t("nameMissing");
    if (draft.year && !(Number(draft.year) >= 1990 && Number(draft.year) <= 2100)) return t("yearWrong");
    return null;
  };
}
