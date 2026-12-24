"use client";

/** One colony in a list: its hive, what is overdue first, then what else is open. */
import { useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { HiveDrawing } from "@/components/hive/hive-drawing";
import { useHive } from "@/lib/client/hive-store";
import { openIssues, questionsFor } from "@/lib/hive/answers";
import { stackOf } from "@/lib/hive/events";
import type { ColonyVisit } from "@/lib/hive/visits";
import { daysBetween, localDay } from "@/lib/time";
import { useAnswerText, useDays } from "./text";

/** Readings older than this are left out. */
const FRESH_MS = 6 * 3_600_000;

export function ColonyRow({ visit }: { visit: ColonyVisit }) {
  const t = useTranslations("manage.home");
  const { data } = useHive();
  const { now, today, dayMonth } = useDays();
  const answerText = useAnswerText();
  const { colony, due, followUp } = visit;
  const timezone = data.sites.find((s) => s.id === colony.siteId)?.timezone ?? data.group.timezone;

  const last = data.inspections[colony.id];
  const since = last && daysBetween(localDay(last.inspectedAt, timezone), today(timezone));
  const sensor = data.sensors.find((s) => s.colonyId === colony.id && s.lastValue !== null && s.lastAt && now.getTime() - Date.parse(s.lastAt) < FRESH_MS);

  const early = due.reason === "followUp" ? followUp[0] : undefined;
  const testOverdue = Boolean(due.varroa?.testNow && due.varroa.overdueDays > 0);
  const overdue = [
    ...(due.overdueDays > 0 && due.reason !== "varroa"
      ? [early ? t("issueOverdue", { issue: answerText(early.question, early.value), count: due.overdueDays }) : t("inspectionOverdue", { count: due.overdueDays })]
      : []),
    ...(testOverdue ? [t("testOverdue")] : []),
  ];
  const issues = openIssues(questionsFor(data.questions, colony.typeId), data.answers[colony.id] ?? [])
    .filter((i) => !(overdue.length > 0 && i.question.id === early?.question.id))
    .map((i) => answerText(i.question, i.state.value));
  // Without anything overdue, the first issue leads.
  const [first, ...others] = [...overdue, ...issues];
  const calm = !last ? t("neverInspected") : due.date && due.date > today(timezone) ? t("nextInspection", { date: dayMonth(due.date) }) : due.date ? t("dueToday") : t("noIssues");
  const more = [
    ...others.slice(0, 1),
    ...(others.length > 1 ? [t("more", { count: others.length - 1 })] : []),
    ...(sensor ? [t("sensor", { label: sensor.label, value: sensor.lastValue!, tight: sensor.unit === "%" ? "yes" : "no", unit: sensor.unit })] : []),
  ];

  const excluder = data.hive.excluders.find((e) => e.colonyId === colony.id && !e.toAt);
  const parts = stackOf(data.hive, colony.id).flatMap((p) => {
    const asset = data.hive.assets.find((a) => a.id === p.assetId);
    const drawing = data.types.find((type) => type.id === asset?.typeId)?.drawing;
    return asset && drawing ? [{ id: p.id, asset, drawing }] : [];
  });

  return (
    <AppLink href={`/groups/${data.group.id}/colonies/${colony.id}`} className="flex min-h-[72px] items-center gap-3 rounded-[14px] border bg-card p-3 no-underline">
      <span className="w-14 flex-none">
        <HiveDrawing parts={parts} excluderBelow={excluder?.belowPlacementId} width={56} scale={0.8} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <strong className="max-w-full text-lg leading-snug break-words">{colony.name}</strong>
          {last && <span className="flex-none text-muted-foreground">{t("seen", { count: since ?? 0 })}</span>}
        </span>
        {first ? <span className="text-[15px] font-bold text-problem">{first}</span> : <span className="text-[15px] text-muted-foreground">{calm}</span>}
        {more.length > 0 && <span className="text-muted-foreground">{more.join(". ")}</span>}
      </span>
    </AppLink>
  );
}
