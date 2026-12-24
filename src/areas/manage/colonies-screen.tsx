"use client";

/** The group's home: every colony by site, and the ways to everything else. */
import { CalendarDaysIcon, PackageIcon, PlusIcon, ScanLineIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { untagged } from "@/areas/tags/parts";
import { WaitingNotice } from "@/areas/tags/waiting-notice";
import { AppLink } from "@/components/app/navigation";
import { useGroup } from "@/components/group/group-context";
import { HiveDrawing } from "@/components/hive/hive-drawing";
import { action, Card, LinkRow, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { openIssues, questionsFor } from "@/lib/hive/answers";
import { stackOf } from "@/lib/hive/events";
import { inSiteOrder } from "@/lib/hive/site-order";
import type { SiteRow } from "@/lib/hive/types";
import { siteVisits, type ColonyVisit } from "@/lib/hive/visits";
import { daysBetween, localDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAnswerText, useDays } from "./text";

/** Readings older than this are left out of the list. */
const FRESH_MS = 6 * 3_600_000;

export function ColoniesScreen() {
  const t = useTranslations("manage.home");
  const group = useGroup();
  const { data } = useHive();
  const { today, hour } = useDays();
  const root = `/groups/${group.id}`;

  const sites = data.sites
    .map((site) => ({ site: site as SiteRow | null, visits: siteVisits(data, site, today(site.timezone), hour(site.timezone)) }))
    .filter(({ site, visits }) => !site?.archivedAt || visits.length > 0);
  const homeless = siteVisits(data, null, today(group.timezone), hour(group.timezone));
  const groups = homeless.length ? [...sites, { site: null, visits: homeless }] : sites;
  const visits = groups.flatMap((g) => g.visits);
  const attention = visits.filter((v) => v.due.overdueDays > 0 || openIssues(questionsFor(data.questions, v.colony.typeId), data.answers[v.colony.id] ?? []).length > 0);

  return (
    <Screen
      title={group.name}
      link={{ href: `${root}/settings`, label: t("settings") }}
      detail={sites.length > 0 && t("summary", { sites: sites.length, colonies: visits.length, attention: attention.length })}
      footer={
        <AppLink href={`${root}/scan`} className={action()}>
          <ScanLineIcon aria-hidden className="size-6" />
          {t("scan")}
        </AppLink>
      }
    >
      <WaitingNotice />
      {visits.length > 0 && <NextVisits visits={visits} href={`${root}/timing`} />}
      {visits.length === 0 && <p>{t(sites.length === 0 ? "noSites" : "noColonies")}</p>}
      {data.hive.colonies.length === 0 && (
        <AppLink href={`${root}/start`} className={action()}>
          {t("begin")}
        </AppLink>
      )}

      {groups.map(({ site, visits }) => (
        <section key={site?.id ?? "none"} aria-labelledby={`site-${site?.id}`} className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={`site-${site?.id}`} className="text-lg leading-snug font-bold">
              {site?.name ?? t("noSite")}
            </h2>
            {site && (
              <AppLink href={`${root}/sites/${site.id}`} aria-label={t("editSiteLabel", { name: site.name })} className="-my-2 flex min-h-12 min-w-12 items-center justify-end text-sm font-bold underline">
                {t("editSite")}
              </AppLink>
            )}
          </div>
          {visits.length === 0 && <p className="text-muted-foreground">{t("emptySite")}</p>}
          <ul className="flex flex-col gap-3.5">
            {inSiteOrder(data.hive.colonies, site?.colonyOrder)
              .flatMap((colony) => visits.find((v) => v.colony.id === colony.id) ?? [])
              .map((visit) => (
                <li key={visit.colony.id}>
                  <ColonyRow visit={visit} timezone={site?.timezone ?? group.timezone} href={`${root}/colonies/${visit.colony.id}`} />
                </li>
              ))}
          </ul>
          {site && !site.archivedAt && (
            <AppLink
              href={`${root}/colonies/new?site=${site.id}`}
              aria-label={t("addColonyLabel", { name: site.name })}
              className="-my-1.5 flex min-h-12 items-center gap-2 self-start font-bold underline"
            >
              <PlusIcon aria-hidden className="size-5" />
              {t("addColony")}
            </AppLink>
          )}
        </section>
      ))}

      <AppLink href={`${root}/sites/new`} className={action({ kind: "plain" })}>
        <PlusIcon aria-hidden className="size-5" />
        {t("addSite")}
      </AppLink>
      <Card className="py-1">
        <LinkRow
          href={`${root}/assets`}
          label={t("equipment")}
          hint={t("equipmentHint", { parts: data.hive.assets.filter((a) => a.status !== "retired").length, missing: untagged(data.hive).length })}
          icon={<PackageIcon aria-hidden className="size-6 flex-none" />}
        />
      </Card>
    </Screen>
  );
}

/** The next day worth a trip, leading to the forecast and due dates. */
function NextVisits({ visits, href }: { visits: ColonyVisit[]; href: string }) {
  const t = useTranslations("manage.home");
  const { today, weekday } = useDays();
  const { data } = useHive();
  const days = visits.flatMap((v) => (v.recommendation?.kind === "day" ? [{ date: v.recommendation.date, timezone: data.sites.find((s) => s.id === v.colony.siteId)?.timezone ?? data.group.timezone }] : []));
  const next = days.sort((a, b) => a.date.localeCompare(b.date))[0];
  const overdue = visits.filter((v) => v.due.overdueDays > 0).length;
  const hint = next
    ? t("nextDay", { when: next.date === today(next.timezone) ? "today" : "later", day: weekday(next.date, "long"), count: days.filter((d) => d.date === next.date).length })
    : overdue > 0
      ? t("overdue", { count: overdue })
      : t("timingHint");
  return (
    <Card className="border-last-border bg-last py-1">
      <LinkRow href={href} label={t("timing")} hint={hint} icon={<CalendarDaysIcon aria-hidden className="size-6 flex-none" />} />
    </Card>
  );
}

function ColonyRow({ visit, timezone, href }: { visit: ColonyVisit; timezone: string; href: string }) {
  const t = useTranslations("manage.home");
  const { data } = useHive();
  const { now, today } = useDays();
  const answerText = useAnswerText();
  const { colony, due } = visit;

  const last = data.inspections[colony.id];
  const since = last && daysBetween(localDay(last.inspectedAt, timezone), today(timezone));
  const sensor = data.sensors.find((s) => s.colonyId === colony.id && s.lastValue !== null && s.lastAt && now.getTime() - Date.parse(s.lastAt) < FRESH_MS);

  const issues = openIssues(questionsFor(data.questions, colony.typeId), data.answers[colony.id] ?? []);
  // What brought the visit forward is named first.
  const early = due.overdueDays > 0 && due.reason === "followUp" ? visit.followUp[0] : undefined;
  const first = early ? answerText(early.question, early.value) : issues[0] && answerText(issues[0].question, issues[0].state.value);
  const others = issues.filter((i) => i.question.id !== (early ?? issues[0])?.question.id).length;
  const status = !last
    ? t("neverInspected")
    : first
      ? due.overdueDays > 0 && due.reason !== "varroa"
        ? t("inspectNow", { issue: first })
        : others
          ? t("moreIssues", { issue: first, count: others })
          : first
      : t(due.overdueDays > 0 ? "due" : "noIssues");
  const problem = Boolean(first) || due.overdueDays > 0;

  const excluder = data.hive.excluders.find((e) => e.colonyId === colony.id && !e.toAt);
  const parts = stackOf(data.hive, colony.id).flatMap((p) => {
    const asset = data.hive.assets.find((a) => a.id === p.assetId);
    const drawing = data.types.find((type) => type.id === asset?.typeId)?.drawing;
    return asset && drawing ? [{ id: p.id, asset, drawing }] : [];
  });

  return (
    <AppLink href={href} className="flex min-h-[72px] items-center gap-3 rounded-[14px] border bg-card p-3 no-underline">
      <span className="w-16 flex-none">
        <HiveDrawing parts={parts} excluderBelow={excluder?.belowPlacementId} width={64} scale={0.8} />
      </span>
      <span className="min-w-0 flex-1">
        <strong className="text-[19px] leading-snug break-words">{colony.name}</strong>
        <br />
        <span className={cn("text-sm", problem ? "font-bold text-problem" : "text-muted-foreground")}>{status}</span>
      </span>
      <span className="flex-none text-right text-sm">
        {last && (
          <>
            <span className="sr-only">{t("lastInspected")} </span>
            {since ? t("days", { count: since }) : t("today")}
          </>
        )}
        {sensor && (
          <>
            <br />
            <strong>
              {sensor.lastValue} {sensor.unit}
            </strong>
          </>
        )}
      </span>
    </AppLink>
  );
}
