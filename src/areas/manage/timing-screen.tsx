"use client";

/** "When to inspect": each site's week, and the day to visit each colony. */
import { useFormatter, useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { useGroup } from "@/components/group/group-context";
import { action, Card, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { judgeDay, stageOfMonth } from "@/lib/hive/schedule";
import type { SiteRow } from "@/lib/hive/types";
import { siteVisits, type ColonyVisit } from "@/lib/hive/visits";
import { addDays, localDay, monthOf } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAnswerText, useDays } from "./text";

export function TimingScreen() {
  const t = useTranslations("manage.timing");
  const tm = useTranslations("manage");
  const th = useTranslations("manage.home");
  const ts = useTranslations("hive.stages");
  const group = useGroup();
  const { data } = useHive();
  const format = useFormatter();
  const { today, hour, full, dayMonth } = useDays();
  const root = `/groups/${group.id}`;

  const sites = data.sites
    .map((site) => ({ site, today: today(site.timezone), visits: siteVisits(data, site, today(site.timezone), hour(site.timezone)) }))
    .filter(({ site, visits }) => !site.archivedAt || visits.length > 0);
  const homeless = siteVisits(data, null, today(group.timezone), hour(group.timezone));

  const oldest = sites
    .filter(({ site, today }) => site.forecast?.days.some((d) => d.date >= today))
    .map(({ site }) => ({ at: site.forecast!.fetchedAt, timezone: site.timezone }))
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  const fetched = () => {
    const time = format.dateTime(new Date(oldest.at), { hour: "numeric", minute: "2-digit", timeZone: oldest.timezone });
    const day = localDay(oldest.at, oldest.timezone);
    return day === today(oldest.timezone) ? time : `${time}, ${dayMonth(day)}`;
  };

  return (
    <Screen title={t("title")} eyebrow={full(today(group.timezone))} link={{ href: root, label: tm("allColonies") }}>
      {sites.length === 0 && homeless.length === 0 && <p>{th("noSites")}</p>}
      {sites.map(({ site, today, visits }) => {
        const stage = stageOfMonth(site.stages, monthOf(today));
        return (
          <Card key={site.id} title={site.name} aside={stage && ts(stage.stage)}>
            <Week site={site} today={today} />
            {visits.length === 0 && <p className="border-t pt-3 text-muted-foreground">{t("noColonies")}</p>}
            <Visits visits={visits} today={today} root={root} />
          </Card>
        );
      })}
      {homeless.length > 0 && (
        <Card title={th("noSite")}>
          <Visits visits={homeless} today={today(group.timezone)} root={root} />
        </Card>
      )}
      {sites.map(({ site }) => (
        <AppLink key={site.id} href={`${root}/timing/${site.id}`} className={action({ kind: "plain" })}>
          {sites.length === 1 ? t("change") : t("changeSite", { site: site.name })}
        </AppLink>
      ))}
      {oldest && (
        <p className="text-center text-sm text-muted-foreground">
          {t("forecastFrom", { when: fetched() })}{" "}
          {t.rich("attribution", {
            link: (chunks) => (
              <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">
                {chunks}
              </a>
            ),
          })}
        </p>
      )}
    </Screen>
  );
}

/** The forecast days still ahead, or why there are none. */
function Week({ site, today }: { site: SiteRow; today: string }) {
  const t = useTranslations("manage.timing");
  const group = useGroup();
  const { weekday, hour } = useDays();
  const days = (site.forecast?.days ?? []).filter((d) => d.date >= today).slice(0, 7);
  if (site.lat === null) {
    return (
      <AppLink href={`/groups/${group.id}/sites/${site.id}`} className="flex min-h-12 items-center text-sm underline">
        {t("noLocation")}
      </AppLink>
    );
  }
  if (days.length === 0) return <p className="text-sm text-muted-foreground">{t("noForecast")}</p>;
  return (
    <ol aria-label={t("forecastDays", { site: site.name })} className="grid grid-cols-7 gap-1">
      {days.map((day) => {
        const { verdict, high, from, to } = judgeDay(day, site.goodDay, day.date === today ? hour(site.timezone) : 0);
        return (
          <li
            key={day.date}
            className={cn(
              "flex min-w-0 flex-col items-center rounded-[10px] border py-1.5 text-[13px] leading-normal",
              verdict === "good" ? "border-ink bg-honey text-ink" : "text-muted-foreground",
            )}
          >
            <span>{weekday(day.date)}</span>
            <strong className="text-[15px]">{Math.round(high)}°</strong>
            <span>{t(`verdict.${verdict}`)}</span>
            {from !== null && to !== null && <span className="whitespace-nowrap">{t("hours", { from, to })}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Visits({ visits, today, root }: { visits: ColonyVisit[]; today: string; root: string }) {
  const td = useTranslations("manage.days");
  const { dayMonth, weekdayDay } = useDays();
  const dayText = (day: string) => (day === today ? td("today") : day > today && day < addDays(today, 7) ? weekdayDay(day) : dayMonth(day));
  return (
    <ul className="flex flex-col">
      {visits.map((visit) => {
        const day = visit.recommendation?.kind === "day" ? visit.recommendation.date : visit.due.date;
        return (
          <li key={visit.colony.id} className="border-t">
            <AppLink href={`${root}/colonies/${visit.colony.id}`} className="flex min-h-[72px] items-center gap-4 py-3 no-underline">
              <strong className="w-20 flex-none text-[15px]">{day ? dayText(day) : "–"}</strong>
              <span className="min-w-0 flex-1">
                <strong className="text-lg leading-snug break-words">{visit.colony.name}</strong>
                <Why visit={visit} today={today} />
              </span>
            </AppLink>
          </li>
        );
      })}
    </ul>
  );
}

/** Why the colony is due then, one line for each thing worth knowing. */
function Why({ visit, today }: { visit: ColonyVisit; today: string }) {
  const t = useTranslations("manage.timing");
  const { weekday } = useDays();
  const answerText = useAnswerText();
  const { due, recommendation, shareDay, testDue, followUp } = visit;
  const lines: { text: string; problem?: boolean }[] = [];

  const overdue = due.overdueDays > 0 && due.reason !== "varroa" ? t("overdue", { count: due.overdueDays }) : null;
  const reason = due.reason === "never" ? t("never") : due.reason === "followUp" ? followUp.map((f) => answerText(f.question, f.value)).join(", ") : null;
  if (reason && overdue) lines.push({ text: t("reasonOverdue", { reason, overdue }), problem: true });
  else if (reason || overdue) lines.push({ text: (reason ?? overdue)!, problem: Boolean(overdue) || due.reason === "followUp" });

  if (due.varroa && due.varroa.overdueDays > 0) lines.push({ text: t("varroaOverdue", { count: due.varroa.overdueDays }), problem: true });
  else if (testDue) lines.push({ text: t(due.varroa?.date ? "varroaDue" : "varroaFirst") });

  if (!due.date) lines.push({ text: t("shut") });
  if (recommendation?.kind === "noGoodDay") lines.push({ text: t("noGoodDay") });
  if (shareDay) lines.push({ text: shareDay === today ? t("shareToday") : t("share", { day: weekday(shareDay, "long") }) });
  else if (recommendation?.kind === "tooFar") lines.push({ text: t("tooFar") });

  return lines.map(({ text, problem }) => (
    <span key={text} className={cn("block text-sm", problem ? "font-bold text-problem" : "text-muted-foreground")}>
      {text}
    </span>
  ));
}
