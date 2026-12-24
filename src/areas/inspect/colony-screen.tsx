"use client";

/** One colony: what to check today, the hive, sensors and the last inspection. */
import { ChevronRightIcon } from "lucide-react";
import { useNow, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AppLink, useLocation } from "@/components/app/navigation";
import { action, Card, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import type { Issue } from "@/lib/hive/answers";
import { colonyStatus, type ColonyStatus } from "@/lib/hive/status";
import type { ColonyRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { readDraft } from "./draft";
import { HiveCard } from "./hive-card";
import { Line } from "./inspection-screen";
import { QueenCard } from "./queen-card";
import { SensorsCard } from "./sensors-card";
import { useAnswerText, useAssetName, useDates } from "./text";

export function ColonyScreen({ params }: { params: Record<string, string> }) {
  const { data } = useHive();
  const t = useTranslations("inspect");
  const colony = data.hive.colonies.find((c) => c.id === params.colonyId);
  return colony ? <Colony colony={colony} /> : <MessageScreen title={t("noColony")} />;
}

function Colony({ colony }: { colony: ColonyRow }) {
  const t = useTranslations("inspect.colony");
  const { data } = useHive();
  const status = colonyStatus(data, colony, useNow({ updateInterval: 60_000 }));
  const dates = useDates(status.timezone);
  const name = useAssetName();
  const scannedId = useLocation()?.searchParams.get("scanned");
  const scanned = data.hive.assets.find((a) => a.id === scannedId);
  const [drafted, setDrafted] = useState(false);
  const groupId = data.group.id;
  const base = `/groups/${groupId}/colonies/${colony.id}`;
  useEffect(() => {
    let alive = true;
    readDraft(groupId, colony.id).then(
      (draft) => alive && setDrafted(draft !== null),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [groupId, colony.id]);

  const place = status.site ? t("place", { site: status.site.name }) : "";
  const inspected = status.last
    ? t("inspected", { date: dates.date(status.last.inspectedAt), days: status.sinceLast ?? 0 })
    : t("never");
  return (
    <Screen
      title={colony.name}
      eyebrow={scanned && t("scanned", { part: name(scanned) })}
      link={{ href: `/groups/${groupId}`, label: t("all") }}
      detail={`${place} ${inspected}`.trim()}
    >
      {colony.endedAt ? (
        <Card>
          <p className="font-bold">{t("ended", { reason: t("endReason", { reason: colony.endReason ?? "other" }), date: dates.date(colony.endedAt) })}</p>
          {colony.newKeeperRegistration && <p>{t("newKeeper", { number: colony.newKeeperRegistration })}</p>}
        </Card>
      ) : (
        <>
          <NextVisit status={status} />
          <CheckToday status={status} base={base} />
          <AppLink href={`${base}/inspect${scanned ? `?scanned=${scanned.id}` : ""}`} className={action()}>
            {drafted ? t("continue") : t("start")}
          </AppLink>
          <HiveCard colony={colony} type={status.type} timezone={status.timezone} />
        </>
      )}
      {!status.type?.stingless && <QueenCard colony={colony} timezone={status.timezone} />}
      <SensorsCard
        sensors={data.sensors.filter((s) => s.colonyId === colony.id)}
        lastInspected={status.last?.inspectedAt ?? null}
        timezone={status.timezone}
      />
      <LastInspection status={status} base={base} />
    </Screen>
  );
}

/** Open issues, tests and treatments due, and the note left last time. Nothing when there is none. */
function CheckToday({ status, base }: { status: ColonyStatus; base: string }) {
  const t = useTranslations("inspect.check");
  const dates = useDates(status.timezone);
  const text = useAnswerText();
  const { varroa } = status.due;
  const varroaQuestion = status.questions.find((q) => q.kind === "varroa");
  const lastTest = status.states.find((s) => s.questionId === varroaQuestion?.id)?.lastTest;
  const note = status.last?.nextNote;

  const issueDetail = ({ question, state }: Issue) => {
    const step = (value: unknown) => question.options?.findIndex((o) => o.value === value) ?? -1;
    const pest = question.kind === "varroa" || question.defaultValue !== null;
    const before = state.previous && question.kind === "choice" && state.previous.value !== state.value ? state.previous.value : null;
    const [now, then] = [step(state.value), step(before)];
    const direction = !pest || now < 0 || then < 0 ? "was" : now > then ? "up" : "down";
    const since = pest ? state.foundSince : state.flaggedSince;
    return [
      ...(before !== null ? [t("before", { direction, answer: text.inline(question, before) })] : []),
      t(pest ? "firstSeen" : "since", { date: dates.date(since ?? state.observedAt) }),
      ...(t.has(`tips.${question.key}` as never) ? [t(`tips.${question.key}` as never)] : []),
    ].join(" ");
  };

  const items: { key: string; title: string; detail: React.ReactNode }[] = [
    ...status.issues.map((issue) => ({
      key: issue.question.id,
      title: t("issue", { label: issue.question.label, answer: text.inline(issue.question, issue.state.value) }),
      detail: issueDetail(issue),
    })),
    ...(varroa?.testNow
      ? [
          {
            key: "test",
            title: varroa.overdueDays > 0 ? t("testOverdue", { days: varroa.overdueDays }) : t("testDue"),
            detail: lastTest
              ? t("lastTest", { method: lastTest.method, date: dates.date(lastTest.at), count: lastTest.count })
              : t("neverTested"),
          },
        ]
      : []),
    ...status.treatments.map(({ row, date, overdueDays }) => ({
      key: row.id,
      title: overdueDays > 0 ? t("treatmentOverdue", { product: row.product, days: overdueDays }) : t("treatment", { product: row.product, date: dates.plainDay(date) }),
      detail: (
        <AppLink href={`${base}/inspect?do=treat`} className="inline-flex min-h-12 items-center underline">
          {t("treatmentLink")}
        </AppLink>
      ),
    })),
    ...(note ? [{ key: "note", title: t("note"), detail: <span className="break-words whitespace-pre-line">{note}</span> }] : []),
  ];
  if (items.length === 0) return null;
  return (
    <Card title={t("title")} tone="problem">
      <ul className="flex flex-col gap-2.5">
        {items.map((item) => (
          <li key={item.key}>
            <strong>{item.title}</strong>
            <br />
            {item.detail}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The next good time to open the hive and what is due, leading to the forecast. */
function NextVisit({ status }: { status: ColonyStatus }) {
  const t = useTranslations("inspect.due");
  const { data } = useHive();
  const dates = useDates(status.timezone);
  const { due, recommendation, weather, nextGoodDay, today } = status;
  const good =
    weather?.from != null && weather.to !== null
      ? { date: today, title: t("goodToday"), hours: t("hours", { from: weather.from, to: weather.to, high: Math.round(weather.high) }) }
      : nextGoodDay
        ? {
            date: nextGoodDay.date,
            title: t("next", { day: dates.day(nextGoodDay.date) }),
            hours: t("hoursOn", { date: dates.weekday(nextGoodDay.date), from: nextGoodDay.from, to: nextGoodDay.to, high: Math.round(nextGoodDay.high) }),
          }
        : null;
  const overdue = due.overdueDays > 0;
  // An overdue test is named under Check today.
  const dueText = !due.date
    ? t("shut")
    : due.reason === "varroa"
      ? null
      : due.reason === "never"
        ? t("now")
        : overdue
          ? t("overdue", { days: due.overdueDays })
          : t("on", { date: dates.day(due.date), today: due.date === today ? "yes" : "no" });
  const best =
    recommendation?.kind === "day" && recommendation.date !== good?.date
      ? t("best", { day: dates.day(recommendation.date), from: recommendation.from, to: recommendation.to })
      : null;
  return (
    <AppLink href={`/groups/${data.group.id}/timing`} className="flex items-center gap-3 rounded-[14px] border bg-card p-4 no-underline">
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {!status.shut && good && (
          <span>
            <strong className="block text-lg leading-snug">{good.title}</strong>
            {good.hours}
          </span>
        )}
        {!status.shut && !good && weather && <strong className="text-lg leading-snug">{t("noGoodDay")}</strong>}
        {/* Nothing is known without a site, or while only a test is overdue. */}
        {!good && !weather && !dueText && !best && <strong>{t("forecast")}</strong>}
        {(dueText || best) && (
          <span>
            {dueText && <span className={cn(overdue && "font-bold text-problem")}>{dueText}</span>} {best}
          </span>
        )}
      </span>
      <ChevronRightIcon aria-hidden className="size-5 flex-none text-muted-foreground" />
    </AppLink>
  );
}

/** Answers of the always open sections from the last visit. */
function LastInspection({ status, base }: { status: ColonyStatus; base: string }) {
  const t = useTranslations("inspect.colony");
  const { data } = useHive();
  const dates = useDates(status.timezone);
  const text = useAnswerText();
  const { last } = status;
  const quick = new Set(data.sections.filter((s) => s.alwaysOpen).map((s) => s.id));
  const rows = data.questions
    .filter((q) => quick.has(q.sectionId))
    .flatMap((question) => {
      const answer = last?.answers.find((a) => a.questionId === question.id && a.value !== null);
      return answer ? [{ question, answer }] : [];
    });
  const history = (
    <AppLink href={`${base}/history`} className={cn(action({ kind: "plain" }), "flex-1")}>
      {t("history")}
    </AppLink>
  );
  if (!last) {
    return (
      <Card title={t("last")}>
        <p>{t("noInspections")}</p>
        {history}
      </Card>
    );
  }
  return (
    <Card title={t("last")} aside={dates.date(last.inspectedAt)}>
      {rows.length > 0 && (
        <dl className="flex flex-col gap-3">
          {rows.map(({ question, answer }) => (
            <Line key={question.id} label={answer.label}>
              {text.text(question, answer.value)}
              {answer.origin === "carried" && <span className="block text-sm font-normal text-muted-foreground">{t("notCheckedThen")}</span>}
            </Line>
          ))}
        </dl>
      )}
      <div className="flex gap-2.5">
        <AppLink href={`/groups/${data.group.id}/inspections/${last.id}`} className={cn(action({ kind: "plain" }), "flex-1")}>
          {t("details")}
        </AppLink>
        {history}
      </div>
    </Card>
  );
}
