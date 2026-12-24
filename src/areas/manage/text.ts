"use client";

/** How days and answers are written on the screens of this area. */
import { useFormatter, useNow, useTranslations, type DateTimeFormatOptions } from "next-intl";
import type { VarroaValue } from "@/lib/hive/answers";
import type { QuestionRow } from "@/lib/hive/types";
import { localDay, localHour } from "@/lib/time";

/** Local days as text, and today in any time zone. */
export function useDays() {
  const t = useTranslations("manage.days");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const at = (day: string, options: DateTimeFormatOptions) => format.dateTime(new Date(`${day}T00:00:00Z`), { ...options, timeZone: "UTC" });
  const day = (d: string) => Number(d.slice(8));
  return {
    now,
    today: (timezone: string) => localDay(now, timezone),
    hour: (timezone: string) => localHour(now, timezone),
    weekday: (d: string, length: "short" | "long" = "short") => at(d, { weekday: length }),
    month: (month: number, length: "short" | "narrow" | "long" = "short") => at(`2001-${String(month).padStart(2, "0")}-01`, { month: length }),
    dayMonth: (d: string) => t("dayMonth", { day: day(d), month: at(d, { month: "short" }) }),
    weekdayDay: (d: string) => t("weekdayDay", { weekday: at(d, { weekday: "short" }), day: day(d) }),
    full: (d: string) => t("full", { weekday: at(d, { weekday: "short" }), day: day(d), month: at(d, { month: "short" }) }),
  };
}

/** One answer in words, such as "Small hive beetle: medium". */
export function useAnswerText() {
  const t = useTranslations("manage.issues");
  return (question: QuestionRow, value: unknown): string => {
    if (question.kind === "varroa") {
      const { test } = value as VarroaValue;
      return test?.count ? t("rate", { question: question.label, rate: test.rate }) : t("mites", { question: question.label });
    }
    const answer = question.options?.find((o) => o.value === String(value))?.label ?? String(value);
    // "Crowded" says it all.
    return question.key === "room" ? answer : t("answer", { question: question.label, answer: answer.toLocaleLowerCase() });
  };
}
