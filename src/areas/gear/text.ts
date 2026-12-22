"use client";

/** Names of parts, dates and people's choices in words. */
import { useFormatter, useTranslations } from "next-intl";
import { useHive } from "@/lib/client/hive-store";
import type { PartInfo } from "./parts";

export function usePartText() {
  const kinds = useTranslations("hive.kinds");
  const depths = useTranslations("hive.depths");
  const t = useTranslations("gear.part");
  return {
    /** "Box 022" */
    name: (part: Pick<PartInfo, "kind" | "code">) => t("name", { kind: kinds(part.kind), code: part.code }),
    /** "Deep 014" in a stack, where the depth tells boxes apart. */
    inStack: (part: Pick<PartInfo, "kind" | "code" | "depth">) =>
      t("name", { kind: part.kind === "box" && part.depth && part.depth !== "custom" ? depths(part.depth) : kinds(part.kind), code: part.code }),
    /** "Deep, 8 frame", or nothing for a part without measurements. */
    size: (part: Pick<PartInfo, "frames" | "depth">) => {
      const depth = part.depth && part.depth !== "custom" ? depths(part.depth) : null;
      const frames = part.frames ? t("frames", { count: part.frames }) : null;
      return depth && frames ? t("size", { depth, frames }) : (depth ?? frames ?? "");
    },
  };
}

/** Dates in the group's time zone, day first. */
export function useDates() {
  const t = useTranslations("gear.date");
  const format = useFormatter();
  const timeZone = useHive().data.group.timezone;
  const words = (at: string) => ({
    day: format.dateTime(new Date(at), { day: "numeric", timeZone }),
    month: format.dateTime(new Date(at), { month: "short", timeZone }),
    year: format.dateTime(new Date(at), { year: "numeric", timeZone }),
  });
  return {
    /** "3 Oct" */
    day: (at: string) => t("day", words(at)),
    /** "3 Oct 2026" */
    fullDay: (at: string) => t("fullDay", words(at)),
    /** "Oct" */
    month: (at: string) => words(at).month,
    /** "Mar to Oct 2026", or "Oct 2025 to Mar 2026". */
    months: (from: string, to: string | null) => {
      const a = words(from);
      if (!to) return t("since", words(from));
      const b = words(to);
      if (a.year !== b.year) return t("acrossYears", { from: a.month, fromYear: a.year, to: b.month, toYear: b.year });
      return a.month === b.month ? t("month", b) : t("sameYear", { from: a.month, to: b.month, year: b.year });
    },
  };
}
