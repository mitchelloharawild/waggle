"use client";

/** One question: its name, and the answers below it as wide as they fit. */
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** How an answer button looks: chosen today, carried from last time, or neither. */
const look = (state: "chosen" | "last" | "off") =>
  cn(
    "min-w-[70px] flex-1 cursor-pointer rounded-[10px] px-1 leading-tight break-words",
    state === "chosen" && "border-2 border-foreground bg-foreground text-background",
    state === "last" && "border-2 border-dashed border-last-border bg-last text-foreground",
    state === "off" && "border border-input bg-card text-foreground",
  );

interface RowProps {
  label: string;
  /** Said beside the name: checked today, or where the answer comes from. */
  hint?: { text: string; checked?: boolean };
  /** Smaller, for lists of pests. */
  compact?: boolean;
  children: React.ReactNode;
}

function Row({ label, hint, compact, children }: RowProps) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-col border-t", compact ? "gap-1.5 py-2.5" : "gap-2 py-3")}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn("leading-tight font-bold", !compact && "text-[17px]")}>{label}</span>
        {hint && (
          <span className={cn("flex-none text-sm", hint.checked ? "font-bold text-ok" : "text-muted-foreground")}>
            {hint.checked && <span aria-hidden>✓ </span>}
            {hint.text}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export interface AnswerOption {
  value: string;
  label: string;
  short?: string;
}

/** Pick one answer. `value` is what is selected now, `checked` whether it was tapped today. */
export function ChoiceRow({
  label,
  options,
  value,
  checked,
  onPick,
  usual,
  compact,
}: {
  label: string;
  options: AnswerOption[];
  value: string | null;
  checked: boolean;
  onPick: (value: string) => void;
  /** The selected answer is only the usual one, never seen in this colony. */
  usual?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("hive.answers");
  return (
    <Row label={label} hint={checked ? { text: t("checked"), checked } : { text: t(value === null ? "notChecked" : usual ? "usualHint" : "key") }} compact={compact}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            aria-label={on && !checked ? t(usual ? "usual" : "lastTime", { answer: o.label }) : o.label}
            onClick={() => onPick(o.value)}
            className={cn(look(on ? (checked ? "chosen" : "last") : "off"), compact ? "min-h-12 text-[15.5px]" : "min-h-[54px] text-[17px]")}
          >
            {o.short ?? o.label}
          </button>
        );
      })}
    </Row>
  );
}

/** Count up or down. Tapping the number confirms it. */
export function NumberRow({
  label,
  value,
  checked,
  onChange,
  step = 1,
  max = 100_000,
  compact,
  plain = false,
}: {
  label: string;
  value: number | null;
  checked: boolean;
  onChange: (value: number) => void;
  step?: number;
  max?: number;
  compact?: boolean;
  /** A number that never comes from last time. */
  plain?: boolean;
}) {
  const t = useTranslations("hive.answers");
  const height = compact ? "min-h-12" : "min-h-[54px]";
  const from = value === null ? "notChecked" : "key";
  const now = value ?? 0;
  return (
    <Row label={label} hint={plain ? undefined : checked ? { text: t("checked"), checked } : { text: t(from) }} compact={compact}>
      <button type="button" aria-label={t("fewer", { label })} onClick={() => onChange(Math.max(0, now - step))} className={cn(look("off"), height, "text-2xl")}>
        −
      </button>
      <button
        type="button"
        aria-label={value === null ? t("notChecked") : checked || plain ? String(value) : t("lastTime", { answer: String(value) })}
        onClick={() => onChange(now)}
        className={cn(look(checked ? "chosen" : value === null || plain ? "off" : "last"), height, "text-xl")}
      >
        {value ?? "–"}
      </button>
      <button type="button" aria-label={t("more", { label })} onClick={() => onChange(Math.min(max, now + step))} className={cn(look("off"), height, "text-2xl")}>
        +
      </button>
    </Row>
  );
}

/** Explains the dashed outline, above the first answers of a form. */
export function LastTimeKey() {
  const t = useTranslations("hive.answers");
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="rounded-lg border-2 border-dashed border-last-border bg-last px-2.5 py-1">{t("key")}</span>
      <span>{t("keyHint")}</span>
    </div>
  );
}
