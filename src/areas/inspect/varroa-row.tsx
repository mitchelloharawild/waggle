"use client";

/** Varroa: mites seen, and a test with its count. */
import { useTranslations } from "next-intl";
import { NumberRow } from "@/components/hive/answer-row";
import { action } from "@/components/hive/screen";
import { DEFAULT_SAMPLED, miteRate, type MiteMethod } from "@/lib/hive/answers";
import type { QuestionRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import type { VarroaEntry } from "./form-model";

const METHODS: MiteMethod[] = ["wash", "sugar", "drone"];
const MAX_MITES = 5000;

function Choices<T extends string>({ label, hint, options, value, onPick }: {
  label: string;
  hint: string;
  options: { value: T; label: string }[];
  value: T | null;
  onPick: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] font-bold">{label}</span>
        <span className={cn("text-sm", value === null ? "text-muted-foreground" : "font-bold text-ok")}>{hint}</span>
      </div>
      <div className="flex gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onPick(o.value)}
            className={cn(action({ kind: o.value === value ? "chosen" : "plain" }), "min-w-0 flex-1 rounded-[10px] px-1 text-[15px] leading-tight")}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function VarroaRow({ question, value, due, onChange, children }: {
  question: QuestionRow;
  value: VarroaEntry | null;
  /** Said beside the name, in red, when a test is due. */
  due: string | null;
  onChange: (value: VarroaEntry | null) => void;
  /** Shown below the test. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("inspect.varroa");
  const seen = value?.seen;
  const test = value?.test;
  const set = (next: VarroaEntry) => onChange(next.seen || next.test ? next : null);
  const setTest = (next: VarroaEntry["test"]) => set({ ...(seen ? { seen } : {}), ...(next ? { test: next } : {}) });
  const drone = test?.method === "drone";
  return (
    <section aria-label={question.label} className="flex flex-col gap-3 border-t py-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-bold">{question.label}</h3>
        {due && <span className="text-sm font-bold text-problem">{due}</span>}
      </div>
      <Choices
        label={t("seen")}
        hint={seen ? t("checked") : t("notChecked")}
        options={[
          { value: "yes", label: t("yes") },
          { value: "no", label: t("no") },
        ]}
        value={seen ?? null}
        onPick={(v) => set({ ...(v === seen ? {} : { seen: v }), ...(test ? { test } : {}) })}
      />
      <Choices
        label={t("test")}
        hint={test ? t("chosen") : t("notChecked")}
        options={METHODS.map((m) => ({ value: m, label: t(`methods.${m}`) }))}
        value={test?.method ?? null}
        onPick={(method) => setTest(method === test?.method ? undefined : { method, count: test?.count ?? null, sampled: DEFAULT_SAMPLED[method] })}
      />
      {test && (
        <div>
          <NumberRow
            label={t("count")}
            value={test.count}
            checked={test.count !== null}
            plain
            max={MAX_MITES}
            onChange={(count) => setTest({ ...test, count })}
          />
          <NumberRow
            label={t(drone ? "cells" : "bees")}
            value={test.sampled}
            checked
            plain
            step={10}
            max={MAX_MITES}
            onChange={(sampled) => setTest({ ...test, sampled: Math.max(1, sampled) })}
          />
          <p aria-live="polite" className={cn("border-t pt-3 text-[15px]", test.count === null && "font-bold text-problem")}>
            {test.count === null ? t("noCount") : t(drone ? "rateCells" : "rateBees", { rate: miteRate(test.count, test.sampled) })}
          </p>
        </div>
      )}
      {children}
    </section>
  );
}
