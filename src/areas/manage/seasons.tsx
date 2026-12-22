"use client";

/** The seasons of a site: their months and how often to inspect in each. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useGroupId } from "@/components/group/group-context";
import { action, Card } from "@/components/hive/screen";
import { DEFAULT_EVERY_DAYS, STAGES, stageMonths, stageOfMonth, type Stage } from "@/lib/hive/schedule";
import type { StageRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { inputClass, StepRow } from "./parts";
import { useDays } from "./text";

const COLOUR: Record<Stage, string> = { winter: "bg-card", buildup: "bg-last", swarm: "bg-foreground", flow: "bg-honey", autumn: "bg-[#e0c48a]" };
/** Intervals to step through in days. Leaving a hive shut comes after the longest. */
const INTERVALS = [3, 5, 7, 10, 14, 21, 28, 35, 42, 56, 84, null];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/** Whether the months can be saved: none chosen, or a different one for every season but winter rest. */
export const seasonsComplete = (stages: StageRow[]) =>
  stages.length === 0 || (STAGES.every((s) => s === "winter" || stages.some((x) => x.stage === s)) && new Set(stages.map((s) => s.startMonth)).size === stages.length);

export function SeasonsCard({ stages, onChange, location }: { stages: StageRow[]; onChange: (stages: StageRow[]) => void; location: { lat: number; lon: number } | null }) {
  const t = useTranslations("manage.settings");
  const ts = useTranslations("hive.stages");
  const trpc = useTRPC();
  const groupId = useGroupId();
  const id = useId();
  const { month } = useDays();
  const [editing, setEditing] = useState(stages.length === 0);
  const suggest = useMutation(trpc.sites.suggestStages.mutationOptions());
  const ordered = STAGES.flatMap((s) => stages.find((x) => x.stage === s) ?? []);
  const complete = seasonsComplete(stages);

  const setStart = (stage: Stage, startMonth: number | null) => {
    const others = stages.filter((s) => s.stage !== stage);
    const everyDays = stages.find((s) => s.stage === stage)?.everyDays;
    onChange(startMonth === null ? others : [...others, { stage, startMonth, everyDays: everyDays === undefined ? DEFAULT_EVERY_DAYS[stage] : everyDays }]);
  };
  const setEvery = (stage: Stage, everyDays: number | null) => onChange(stages.map((s) => (s.stage === stage ? { ...s, everyDays } : s)));

  async function fill() {
    const result = await suggest.mutateAsync({ groupId, ...location! }).catch(() => null);
    // Intervals already chosen are kept.
    if (result) onChange(result.stages.map((s) => ({ ...s, everyDays: stages.find((x) => x.stage === s.stage)?.everyDays ?? s.everyDays })));
  }

  const everyText = (days: number | null) => (days === null ? t("leaveShut") : days >= 14 && days % 7 === 0 ? t("weeks", { count: days / 7 }) : t("days", { count: days }));
  const range = (stage: Stage) => {
    const months = stageMonths(stages, stage);
    if (months.length === 0) return undefined;
    return months.length === 1 ? month(months[0]) : t("monthRange", { from: month(months[0]), to: month(months[months.length - 1]) });
  };

  return (
    <Card title={t("year")}>
      {stages.length > 0 && complete && (
        <ol aria-hidden className="grid grid-cols-12 gap-0.5 text-center text-[13px]">
          {MONTHS.map((m) => (
            <li key={m}>
              <span className={cn("block h-6 border border-foreground", COLOUR[stageOfMonth(stages, m)!.stage])} />
              {month(m, "narrow")}
            </li>
          ))}
        </ol>
      )}
      <p className="text-sm text-muted-foreground">{t(stages.length === 0 ? "noSeasons" : "yearHint")}</p>

      {complete &&
        ordered.map(({ stage, everyDays }) => {
          const longer = everyDays === null ? undefined : INTERVALS.find((d) => d === null || d > everyDays);
          const shorter = INTERVALS.findLast((d) => d !== null && (everyDays === null || d < everyDays));
          return (
            <StepRow
              key={stage}
              label={ts(stage)}
              hint={range(stage)}
              mark={<span aria-hidden className={cn("size-4 flex-none rounded border border-foreground", COLOUR[stage])} />}
              value={everyText(everyDays)}
              less={shorter == null ? undefined : () => setEvery(stage, shorter)}
              more={longer === undefined ? undefined : () => setEvery(stage, longer)}
            />
          );
        })}

      {editing && (
        <div className="flex flex-col gap-3 border-t pt-3">
          {STAGES.map((stage) => (
            <div key={stage} className="flex items-center gap-3">
              <label htmlFor={`${id}-${stage}`} className="flex-1 text-[15px] font-bold">
                {t("starts", { season: ts(stage) })}
              </label>
              <select
                id={`${id}-${stage}`}
                value={stages.find((s) => s.stage === stage)?.startMonth ?? ""}
                onChange={(e) => setStart(stage, e.target.value ? Number(e.target.value) : null)}
                className={cn(inputClass, "w-44 flex-none")}
              >
                <option value="">{t(stage === "winter" ? "none" : "chooseMonth")}</option>
                {MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {month(m, "long")}
                  </option>
                ))}
              </select>
            </div>
          ))}
          {!complete && (
            <p role="status" className="text-sm font-bold text-problem">
              {t("monthsIncomplete")}
            </p>
          )}
          {location && (
            <button type="button" onClick={fill} disabled={suggest.isPending} className={action({ kind: "plain" })}>
              {t("suggest")}
            </button>
          )}
          {suggest.isSuccess && suggest.data && <p role="status" className="text-sm">{t("suggested")}</p>}
          {(suggest.isError || suggest.data === null) && <p role="status" className="text-sm">{t("noSuggestion")}</p>}
        </div>
      )}
      {stages.length > 0 && complete && (
        <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} className={action({ kind: "plain" })}>
          {t(editing ? "hideMonths" : "changeMonths")}
        </button>
      )}
    </Card>
  );
}
