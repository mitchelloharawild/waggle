"use client";

/** Form parts shared by the screens of this area. */
import { useTranslations } from "next-intl";
import { useId } from "react";
import { useHive } from "@/lib/client/hive-store";
import { cn } from "@/lib/utils";

export const inputClass = "h-[52px] w-full min-w-0 rounded-[14px] border border-input bg-card px-4 text-base";

/** Says that a screen cannot save without reception. */
export function NeedsReception() {
  const t = useTranslations("manage");
  const { online } = useHive();
  return online ? null : (
    <p role="status" className="rounded-[14px] border border-problem bg-problem-soft p-4 font-bold text-problem">
      {t("needsReception")}
    </p>
  );
}

/** A name and hint on the left, and a value to step through on the right. */
export function StepRow({
  label,
  hint,
  mark,
  value,
  less,
  more,
}: {
  label: string;
  hint?: string;
  mark?: React.ReactNode;
  value: string;
  /** Left out at the end of the range. */
  less?: () => void;
  more?: () => void;
}) {
  const t = useTranslations("manage.settings");
  const id = useId();
  const button = "size-12 flex-none cursor-pointer rounded-[10px] border border-input bg-card text-2xl disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div role="group" aria-labelledby={id} className="flex min-h-16 items-center gap-2.5 border-t py-1.5">
      {mark}
      <span className="min-w-0 flex-1">
        <strong id={id} className="block text-[15px] leading-tight">
          {label}
        </strong>
        {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
      </span>
      <button type="button" aria-label={t("less", { label })} disabled={!less} onClick={less} className={button}>
        −
      </button>
      <output className="w-[62px] flex-none text-center text-[15px] leading-tight font-bold">{value}</output>
      <button type="button" aria-label={t("more", { label })} disabled={!more} onClick={more} className={button}>
        +
      </button>
    </div>
  );
}

/** Buttons to turn choices on and off. */
export function Toggles<T extends string>({ label, options, chosen, onToggle }: { label: string; options: { value: T; label: string }[]; chosen: T[]; onToggle: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = chosen.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(o.value)}
            className={cn(
              "min-h-12 min-w-12 flex-auto cursor-pointer rounded-[10px] px-3 font-bold break-words",
              on ? "border-2 border-foreground bg-foreground text-background" : "border border-input bg-card",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
