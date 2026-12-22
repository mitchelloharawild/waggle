"use client";

/** One colony: what to check today, the hive, sensors and the last inspection. */
import { useNow, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AppLink, useLocation } from "@/components/app/navigation";
import { action, Card, CollapsedSection, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import type { Issue } from "@/lib/hive/answers";
import { colonyStatus, type ColonyStatus } from "@/lib/hive/status";
import type { ColonyRow } from "@/lib/hive/types";
import { cn } from "@/lib/utils";
import { readDraft } from "./draft";
import { HiveCard } from "./hive-card";
import { Line } from "./inspection-screen";
import { SensorsCard } from "./sensors-card";
import { useAnswerText, useAssetName, useDates } from "./text";

/** Screens of area B that change a hive. */
const CHANGES = ["add", "move", "split", "combine", "requeen", "treat", "end"] as const;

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
  const [changing, setChanging] = useState(false);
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
          <p className="font-bold">{t("ended", { reason: colony.endReason ?? "other", date: dates.date(colony.endedAt) })}</p>
        </Card>
      ) : (
        <>
          <CheckToday status={status} base={base} />
          <DueLines status={status} />
          <AppLink href={`${base}/inspect${scanned ? `?scanned=${scanned.id}` : ""}`} className={action()}>
            {drafted ? t("continue") : t("start")}
          </AppLink>
          <HiveCard colony={colony} type={status.type} timezone={status.timezone} />
          <CollapsedSection title={t("change.title")} summary={t("change.summary")} open={changing} onToggle={() => setChanging(!changing)}>
            <ul className="grid grid-cols-2 gap-2.5">
              {CHANGES.filter((c) => c !== "requeen" || !status.type?.stingless).map((c) => (
                <li key={c}>
                  <AppLink href={`${base}/${c}`} className={cn(action({ kind: "plain" }), "h-full")}>
                    {t(`change.${c}`)}
                  </AppLink>
                </li>
              ))}
            </ul>
          </CollapsedSection>
        </>
      )}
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
        <AppLink href={`${base}/treat`} className="inline-flex min-h-12 items-center underline">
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

/** Whether today suits, when the colony is due and which day is best. */
function DueLines({ status }: { status: ColonyStatus }) {
  const t = useTranslations("inspect.due");
  const dates = useDates(status.timezone);
  const { due, recommendation, weather, nextGoodDay, site } = status;
  const today = weather && t("weather", { high: Math.round(weather.day.high), wind: Math.round(weather.day.wind), rain: weather.day.rain });
  const dueText = !due.date
    ? t("shut")
    : due.reason === "never"
      ? t("now")
      : due.overdueDays > 0
        ? t("overdue", { days: due.overdueDays })
        : t("on", { date: dates.day(due.date), today: due.date === status.today ? "yes" : "no" });
  const best =
    recommendation?.kind === "day"
      ? t("best", { day: dates.day(recommendation.date) })
      : recommendation
        ? t(recommendation.kind)
        : null;
  return (
    <div className="flex flex-col gap-1">
      {weather && !status.shut && (
        <p>
          <strong>{weather.verdict === "good" ? t("goodToday") : nextGoodDay ? t("better", { day: dates.day(nextGoodDay) }) : t("notToday")}</strong>{" "}
          {weather.verdict === "good" ? today : t("todayIs", { verdict: weather.verdict, high: Math.round(weather.day.high), wind: Math.round(weather.day.wind) })}
        </p>
      )}
      <p>
        <strong>{dueText}</strong> {best}
      </p>
      {weather && site?.forecast && <p className="text-sm text-muted-foreground">{t("source", { age: dates.ago(site.forecast.fetchedAt) })}</p>}
    </div>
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
