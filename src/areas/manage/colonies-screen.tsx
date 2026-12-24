"use client";

/** The group's home: every colony by site, and the ways to everything else. */
import { CalendarDaysIcon, PackageIcon, PlusIcon, ScanLineIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { untagged } from "@/areas/tags/parts";
import { WaitingNotice } from "@/areas/tags/waiting-notice";
import { AppLink } from "@/components/app/navigation";
import { useGroup } from "@/components/group/group-context";
import { action, Card, LinkRow, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { openIssues, questionsFor } from "@/lib/hive/answers";
import { inSiteOrder } from "@/lib/hive/site-order";
import type { SiteRow } from "@/lib/hive/types";
import { siteVisits, type ColonyVisit } from "@/lib/hive/visits";
import { addDays } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ColonyRow } from "./colony-row";
import { useDays } from "./text";

/** Most colonies named on the card at the top. */
const NAMED = 3;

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
      wide={groups.length > 1}
      side={{ href: `${root}/settings`, label: t("settings") }}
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

      <div className={cn("flex flex-col gap-3.5", groups.length > 1 && "lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6")}>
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
            <ul className="flex flex-col gap-2.5">
              {inSiteOrder(data.hive.colonies, site?.colonyOrder)
                .flatMap((colony) => visits.find((v) => v.colony.id === colony.id) ?? [])
                .map((visit) => (
                  <li key={visit.colony.id}>
                    <ColonyRow visit={visit} />
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>

      <AddRow root={root} />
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

/** The next day worth a trip and who needs it, leading to the forecast and due dates. */
function NextVisits({ visits, href }: { visits: ColonyVisit[]; href: string }) {
  const t = useTranslations("manage.home");
  const format = useFormatter();
  const { today, weekday } = useDays();
  const { data } = useHive();
  const timezoneOf = (v: ColonyVisit) => data.sites.find((s) => s.id === v.colony.siteId)?.timezone ?? data.group.timezone;
  const days = visits.flatMap((v) => (v.recommendation?.kind === "day" ? [{ date: v.recommendation.date, today: today(timezoneOf(v)), visit: v }] : []));
  const next = days.toSorted((a, b) => a.date.localeCompare(b.date))[0];
  const overdue = visits.filter((v) => v.due.overdueDays > 0);
  const who = overdue.length > 0 ? overdue : days.filter((d) => d.date === next?.date).map((d) => d.visit);
  const names = who.slice(0, who.length > NAMED ? NAMED - 1 : NAMED).map((v) => v.colony.name);
  const listed = format.list(who.length > names.length ? [...names, t("othersToo", { count: who.length - names.length })] : names);
  const when = next && (next.date === next.today ? "today" : next.date === addDays(next.today, 1) ? "tomorrow" : "later");
  return (
    <Card className="py-1">
      <LinkRow
        href={href}
        label={next && when ? t("goodDay", { when, day: weekday(next.date, "long") }) : t("timing")}
        hint={who.length > 0 ? t("needVisit", { names: listed, count: who.length }) : t("timingHint")}
        icon={<CalendarDaysIcon aria-hidden className="size-6 flex-none" />}
      />
    </Card>
  );
}

/** One row at the end for both, so that they do not stand between the colonies. */
function AddRow({ root }: { root: string }) {
  const t = useTranslations("manage.home");
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={action({ kind: "plain" })}>
        <PlusIcon aria-hidden className={cn("size-5", open && "rotate-45")} />
        {t("add")}
      </button>
      {open && (
        <div className="flex gap-2.5">
          <AppLink href={`${root}/colonies/new`} className={action({ kind: "plain", className: "flex-1" })}>
            {t("addColony")}
          </AppLink>
          <AppLink href={`${root}/sites/new`} className={action({ kind: "plain", className: "flex-1" })}>
            {t("addSite")}
          </AppLink>
        </div>
      )}
    </div>
  );
}
