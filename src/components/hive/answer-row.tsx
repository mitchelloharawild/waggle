"use client";

/** One question on one line: its name on the left, the answers on the right. */
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** How an answer button looks: chosen today, carried from last time, or neither. */
const look = (state: "chosen" | "last" | "off") =>
  cn(
    "min-w-0 flex-1 cursor-pointer rounded-[10px] px-0.5 text-sm leading-tight break-words",
    state === "chosen" && "border-2 border-foreground bg-foreground text-background",
    state === "last" && "border-2 border-dashed border-last-border bg-last text-foreground",
    state === "off" && "border border-input bg-card text-foreground",
  );

interface RowProps {
  label: string;
  /** Tapped or changed today. */
  checked: boolean;
  /** 52 px buttons in the checklist, 46 px in lists of pests. */
  compact?: boolean;
  children: React.ReactNode;
}

function Row({ label, checked, compact, children }: RowProps) {
  const t = useTranslations("hive.answers");
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex items-center gap-2 border-t py-1.5", compact ? "min-h-[58px]" : "min-h-16")}
    >
      <span className="flex-1 text-[15px] leading-tight font-bold">
        {label}
        {checked && (
          <span role="img" aria-label={t("checked")} className="text-ok">
            {" "}
            ✓
          </span>
        )}
      </span>
      <div className="flex w-[200px] flex-none gap-1">{children}</div>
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
    <Row label={label} checked={checked} compact={compact}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            aria-label={on && !checked ? t(usual ? "usual" : "lastTime", { answer: o.label }) : o.label}
            onClick={() => onPick(o.value)}
            className={cn(look(on ? (checked ? "chosen" : "last") : "off"), compact ? "min-h-[46px]" : "min-h-[52px]")}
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
}: {
  label: string;
  value: number | null;
  checked: boolean;
  onChange: (value: number) => void;
  step?: number;
  max?: number;
  compact?: boolean;
}) {
  const t = useTranslations("hive.answers");
  const height = compact ? "min-h-[46px]" : "min-h-[52px]";
  const now = value ?? 0;
  return (
    <Row label={label} checked={checked} compact={compact}>
      <button type="button" aria-label={t("fewer", { label })} onClick={() => onChange(Math.max(0, now - step))} className={cn(look("off"), height, "text-2xl")}>
        −
      </button>
      <button
        type="button"
        aria-label={value === null ? t("notChecked") : checked ? String(value) : t("lastTime", { answer: String(value) })}
        onClick={() => onChange(now)}
        className={cn(look(value === null ? "off" : checked ? "chosen" : "last"), height, "text-xl")}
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
