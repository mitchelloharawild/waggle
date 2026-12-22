"use client";

/** The group's home: every colony by site, and the ways to everything else. */
import { useTranslations } from "next-intl";
import { WaitingNotice } from "@/areas/tags/waiting-notice";
import { AppLink } from "@/components/app/navigation";
import { useGroup } from "@/components/group/group-context";
import { HiveDrawing } from "@/components/hive/hive-drawing";
import { action, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { openIssues, questionsFor } from "@/lib/hive/answers";
import { stackOf } from "@/lib/hive/events";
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
  const { today } = useDays();
  const root = `/groups/${group.id}`;

  const sites = data.sites
    .map((site) => ({ site: site as SiteRow | null, visits: siteVisits(data, site, today(site.timezone)) }))
    .filter(({ site, visits }) => !site?.archivedAt || visits.length > 0);
  const homeless = siteVisits(data, null, today(group.timezone));
  const groups = homeless.length ? [...sites, { site: null, visits: homeless }] : sites;
  const visits = groups.flatMap((g) => g.visits);
  const attention = visits.filter((v) => v.due.overdueDays > 0 || openIssues(questionsFor(data.questions, v.colony.typeId), data.answers[v.colony.id] ?? []).length > 0);

  return (
    <Screen
      title={group.name}
      link={{ href: `${root}/settings`, label: t("settings") }}
      detail={sites.length > 0 && t("summary", { sites: sites.length, colonies: visits.length, attention: attention.length })}
    >
      <WaitingNotice />
      <AppLink href={`${root}/scan`} className={action()}>
        {t("scan")}
      </AppLink>
      {visits.length > 0 && (
        <AppLink href={`${root}/timing`} className={action({ kind: "plain" })}>
          {t("timing")}
        </AppLink>
      )}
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
            {[...visits]
              .sort((a, b) => data.hive.colonies.indexOf(a.colony) - data.hive.colonies.indexOf(b.colony))
              .map((visit) => (
                <li key={visit.colony.id}>
                  <ColonyRow visit={visit} timezone={site?.timezone ?? group.timezone} href={`${root}/colonies/${visit.colony.id}`} />
                </li>
              ))}
          </ul>
        </section>
      ))}

      <nav aria-label={t("more")} className="grid grid-cols-2 gap-2 pt-2">
        <AppLink href={`${root}/colonies/new`} className={cn(action({ kind: "plain" }), sites.length === 0 && "order-2")}>
          {t("addColony")}
        </AppLink>
        <AppLink href={`${root}/sites/new`} className={action({ kind: "plain" })}>
          {t("addSite")}
        </AppLink>
        <AppLink href={`${root}/assets`} className={cn(action({ kind: "plain" }), "order-3")}>
          {t("assets")}
        </AppLink>
        <AppLink href={`${root}/tags`} className={cn(action({ kind: "plain" }), "order-3")}>
          {t("tags")}
        </AppLink>
        <AppLink href={`${root}/queens`} className={cn(action({ kind: "plain" }), "order-3")}>
          {t("queens")}
        </AppLink>
        <AppLink href={`${root}/members`} className={cn(action({ kind: "plain" }), "order-3")}>
          {t("members")}
        </AppLink>
        <AppLink href={`${root}/settings`} className={cn(action({ kind: "plain" }), "order-3")}>
          {t("settings")}
        </AppLink>
      </nav>
    </Screen>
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
    return asset && drawing ? [{ id: p.id, asset, role: p.role, drawing }] : [];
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
