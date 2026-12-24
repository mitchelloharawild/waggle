"use client";

/** Dates, answers and parts in words. */
import { useFormatter, useNow, useTranslations } from "next-intl";
import type { AssetRow, QuestionRow } from "@/lib/hive/types";
import { addDays, localDay } from "@/lib/time";
import type { VarroaEntry } from "./form-model";

/** Dates at a site, day first. Local days are "YYYY-MM-DD". */
export function useDates(timeZone: string) {
  const t = useTranslations("inspect.date");
  const format = useFormatter();
  const now = useNow();
  const today = localDay(now, timeZone);
  const words = (at: Date, zone: string) => {
    const part = (options: { [K in "day" | "month" | "year" | "weekday"]?: "numeric" & Intl.DateTimeFormatOptions[K] } | { month: "short" } | { weekday: "short" }) =>
      format.dateTime(at, { ...options, timeZone: zone });
    const year = part({ year: "numeric" });
    const text = { day: part({ day: "numeric" }), month: part({ month: "short" }), year, weekday: part({ weekday: "short" }) };
    return { ...text, date: year === today.slice(0, 4) ? t("day", text) : t("dayYear", text) };
  };
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  return {
    /** "1 Dec", with the year when it is another one. */
    date: (at: string) => words(new Date(at), timeZone).date,
    /** "1 Dec 2026", for what is read years later. */
    fullDate: (at: string) => t("dayYear", words(new Date(at), timeZone)),
    /** "Tue 22 Dec, 10:42" */
    dateTime: (at: string) => {
      const time = format.dateTime(new Date(at), { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
      return t("dateTime", { ...words(new Date(at), timeZone), time });
    },
    /** A local day: "Today", "Tomorrow" or "Thu 24 Dec". */
    day: (day: string) => {
      if (day === today) return t("today");
      if (day === addDays(today, 1)) return t("tomorrow");
      return t("weekday", words(noon(day), "UTC"));
    },
    /** A local day with its weekday: "Thu 24 Dec". */
    weekday: (day: string) => t("weekday", words(noon(day), "UTC")),
    /** A local day without its weekday: "12 Jan". */
    plainDay: (day: string) => words(noon(day), "UTC").date,
    /** "12 min ago" */
    ago: (at: string) => {
      const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / 60_000));
      if (minutes < 60) return t("minutesAgo", { count: minutes });
      if (minutes < 48 * 60) return t("hoursAgo", { count: Math.floor(minutes / 60) });
      return t("daysAgo", { count: Math.floor(minutes / 1440) });
    },
  };
}

type Asked = Pick<QuestionRow, "kind" | "options">;

/** Answers in words, such as "Medium" or "Wash, 1 mite in 300". */
export function useAnswerText() {
  const t = useTranslations("inspect.answer");
  const text = (question: Asked, value: unknown): string => {
    if (value === null || value === undefined) return t("notChecked");
    if (question.kind !== "varroa") return question.options?.find((o) => o.value === value)?.label ?? String(value);
    const { seen, test } = value as VarroaEntry;
    const parts = [
      ...(seen ? [t(seen === "yes" ? "mitesSeen" : "noMitesSeen")] : []),
      ...(test && test.count !== null ? [t("test", { method: test.method, count: test.count, sampled: test.sampled })] : []),
    ];
    return parts.join(". ") || t("notChecked");
  };
  return {
    text,
    /** The same inside a sentence: "medium". */
    inline: (question: Asked, value: unknown) => {
      const answer = text(question, value);
      return answer.charAt(0).toLocaleLowerCase() + answer.slice(1);
    },
  };
}

/** "Deep 014", or "Lid 041" for a part without a named depth. */
export function useAssetName() {
  const t = useTranslations("inspect");
  const kinds = useTranslations("hive.kinds");
  const depths = useTranslations("hive.depths");
  return (asset: Pick<AssetRow, "kind" | "depth" | "code">) =>
    t("assetName", {
      kind: asset.kind === "box" && asset.depth && asset.depth !== "custom" ? depths(asset.depth) : kinds(asset.kind),
      code: asset.code,
    });
}
