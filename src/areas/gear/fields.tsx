"use client";

/** Form fields sized for gloves: 48 px or taller, with their label above. */
import { useTranslations } from "next-intl";
import { useId } from "react";
import { action } from "@/components/hive/screen";
import type { AssetStatus, ReleasedStatus } from "@/lib/hive/types";
import { cn } from "@/lib/utils";

const control =
  "min-h-12 w-full min-w-0 rounded-[10px] border border-input bg-card px-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring";

function Labelled({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  hint,
  suggestions,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  /** Offered while typing. */
  suggestions?: string[];
} & Pick<React.ComponentProps<"input">, "type" | "placeholder" | "maxLength" | "inputMode" | "min" | "max" | "autoFocus">) {
  const id = useId();
  return (
    <Labelled id={id} label={label} hint={hint}>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        list={suggestions?.length ? `${id}-list` : undefined}
        autoComplete="off"
        className={control}
        {...input}
      />
      {suggestions && suggestions.length > 0 && (
        <datalist id={`${id}-list`}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </Labelled>
  );
}

export function NoteField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <Labelled id={id} label={label}>
      <textarea id={id} value={value} maxLength={500} rows={2} onChange={(e) => onChange(e.target.value)} className={cn(control, "py-2.5")} />
    </Labelled>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  hint?: string;
}) {
  const id = useId();
  return (
    <Labelled id={id} label={label} hint={hint}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined} className={control}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

/** Pick one of a few answers. `columns` sets how many sit side by side. */
export function Choice<T extends string>({
  label,
  hideLabel = false,
  options,
  value,
  onChange,
  columns = 3,
}: {
  label: string;
  hideLabel?: boolean;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  columns?: 1 | 2 | 3 | 4;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      {!hideLabel && (
        <span aria-hidden className="font-bold">
          {label}
        </span>
      )}
      <div className={cn("grid gap-1.5", ["grid-cols-1", "grid-cols-2", "grid-cols-3", "grid-cols-4"][columns - 1])}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={cn(action({ kind: o.value === value ? "chosen" : "plain" }), "rounded-[10px] px-2 leading-tight")}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Tick any of several rows. */
export function TickList({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string; detail?: string }[];
  value: ReadonlySet<string>;
  onChange: (value: Set<string>) => void;
}) {
  const toggle = (id: string) => {
    const next = new Set(value);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <div role="group" aria-label={label} className="flex flex-col divide-y">
      {options.map((o) => (
        <label key={o.value} className="flex min-h-14 cursor-pointer items-center gap-3 py-1">
          <input type="checkbox" checked={value.has(o.value)} onChange={() => toggle(o.value)} className="size-6 flex-none accent-foreground" />
          <span>
            <span className="font-bold">{o.label}</span>
            {o.detail && <span className="text-sm text-muted-foreground"> {o.detail}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Where a part goes when it leaves a hive. */
export function ReleaseChoice({ label, value, onChange }: { label: string; value: ReleasedStatus; onChange: (value: ReleasedStatus) => void }) {
  const t = useTranslations("gear.release");
  const options = (["storage", "cleaning", "retired"] as const satisfies AssetStatus[]).map((v) => ({ value: v, label: t(v) }));
  return <Choice label={label} options={options} value={value} onChange={onChange} />;
}

/** The main button of a form, with what is missing or wrong above it. Without a label it adds to the inspection being filled in, which has its own Save. */
export function SaveButton({ label, missing, problem, busy, onSave }: { label?: string; missing?: string | null; problem?: string | null; busy?: boolean; onSave: () => void }) {
  const t = useTranslations("hive.errors");
  const form = useTranslations("gear.form");
  const trouble = missing ? null : problem;
  const id = useId();
  const text = missing ?? (trouble ? (t.has(trouble as never) ? t(trouble as never) : t("generic")) : null);
  return (
    <div className="flex flex-col gap-2">
      {text && (
        <p id={id} role={trouble ? "alert" : undefined} className={cn("text-sm", trouble && "font-bold text-problem")}>
          {text}
        </p>
      )}
      <button type="button" disabled={Boolean(text) || busy} aria-describedby={text ? id : undefined} onClick={onSave} className={action({ kind: label ? "main" : "plain" })}>
        {label ?? form("add")}
      </button>
    </div>
  );
}
