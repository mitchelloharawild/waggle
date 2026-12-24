"use client";

/** The day something was done. Today means now; another day means its noon. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { MAX_AGE_DAYS } from "@/lib/hive/submission";
import { addDays, fromLocalInput, localDay } from "@/lib/time";
import { TextField } from "./fields";

/** The chosen day and its instant. `atSave` reads the clock again. `first` is the earliest day, a year back when left out. */
export function useWhen(timezone: string, first?: string) {
  const [opened] = useState(() => new Date());
  const today = localDay(opened, timezone);
  const [day, setDay] = useState(today);
  const chosen = day === today ? null : fromLocalInput(`${day}T12:00`, timezone);
  return {
    day,
    setDay,
    today,
    first: first ?? addDays(today, 1 - MAX_AGE_DAYS),
    at: (chosen ?? opened).toISOString(),
    atSave: () => (chosen ?? new Date()).toISOString(),
  };
}

export function WhenField({ when, label }: { when: ReturnType<typeof useWhen>; label?: string }) {
  const t = useTranslations("gear.when");
  return <TextField label={label ?? t("label")} type="date" value={when.day} min={when.first} max={when.today} onChange={(day) => when.setDay(day || when.today)} />;
}

/** Whether the day is outside what the server accepts. */
export const wrongDay = (when: ReturnType<typeof useWhen>) => when.day > when.today || when.day < when.first;
