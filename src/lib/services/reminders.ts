/** One reminder per site, the evening before a day worth visiting it. */
import { createTranslator } from "next-intl";
import { Prisma } from "@/generated/prisma/client";
import { withAppName } from "@/lib/app-name";
import { prisma } from "@/lib/db";
import { emitEvent } from "@/lib/events";
import { judgeDay } from "@/lib/hive/schedule";
import { siteVisits } from "@/lib/hive/visits";
import { sendExternalNotice } from "@/lib/integrations/notify";
import { sendPushToGroup } from "@/lib/integrations/push";
import { buildSnapshot } from "@/lib/services/snapshot";
import { refreshForecasts } from "@/lib/services/weather";
import { addDays, daysBetween, localDay, localHour } from "@/lib/time";
import manage from "../../../messages/en/manage.json";

/** Local hour from which tomorrow's visit is announced. */
const EVENING_HOUR = 18;
/** Until this hour a missed reminder is still sent for the same day. */
const MORNING_HOUR = 9;
/** The same colonies are not brought up again sooner than this. */
const REPEAT_DAYS = 3;

export interface ReminderRunResult {
  sitesChecked: number;
  sent: number;
}

/** The day a reminder sent now would be about, or null at other times of day. */
export function reminderDay(since: Date, now: Date, timezone: string): string | null {
  const today = localDay(now, timezone);
  const hour = localHour(now, timezone);
  if (hour >= EVENING_HOUR) return addDays(today, 1);
  const missed = localDay(since, timezone) < today && localHour(since, timezone) < EVENING_HOUR;
  return hour < MORNING_HOUR && missed ? today : null;
}

/** Send the reminders that fell due since the last run. */
export async function sendSiteReminders({ since, now }: { since: Date; now: Date }): Promise<ReminderRunResult> {
  const sites = await prisma.site.findMany({
    where: { remindersOn: true, archivedAt: null, group: { deletedAt: null } },
    select: { id: true, name: true, groupId: true, timezone: true },
  });
  const due = sites.flatMap((site) => {
    const day = reminderDay(since, now, site.timezone);
    return day ? [{ site, day }] : [];
  });
  await refreshBefore(due, now);
  let sent = 0;
  for (const { site, day } of due) {
    try {
      if (await remindSite(site, day, now)) sent++;
    } catch (err) {
      console.error("[reminders] a site failed", err);
    }
  }
  return { sitesChecked: sites.length, sent };
}

/** Fetch the old forecasts of the sites not reminded yet. If that fails, the stored ones do. */
async function refreshBefore(due: { site: { id: string }; day: string }[], now: Date): Promise<void> {
  if (due.length === 0) return;
  try {
    const last = await prisma.siteReminder.groupBy({ by: ["siteId"], where: { siteId: { in: due.map((d) => d.site.id) } }, _max: { day: true } });
    const lastDay = new Map(last.map((r) => [r.siteId, r._max.day ?? ""]));
    const siteIds = due.filter((d) => (lastDay.get(d.site.id) ?? "") < d.day).map((d) => d.site.id);
    if (siteIds.length > 0) await refreshForecasts({ siteIds, now });
  } catch (err) {
    console.error("[reminders] could not refresh the forecasts", err);
  }
}

/** Send one site's reminder for a day, unless it was sent or there is nothing to visit. */
async function remindSite(site: { id: string; name: string; groupId: string }, day: string, now: Date): Promise<boolean> {
  const last = await prisma.siteReminder.findFirst({ where: { siteId: site.id }, orderBy: { day: "desc" } });
  if (last && last.day >= day) return false;

  const data = await buildSnapshot(site.groupId, now);
  const row = data.sites.find((s) => s.id === site.id);
  const forecast = row?.forecast?.days.find((d) => d.date === day);
  if (!row || !forecast) return false;
  const { from, to, high, wind } = judgeDay(forecast, row.goodDay);
  if (from === null || to === null) return false;
  // Seen from that day, so a good day today does not hide one tomorrow.
  const visits = siteVisits(data, site, day).filter((v) => v.recommendation?.kind === "day" && v.recommendation.date === day);
  const repeats = last && daysBetween(last.day, day) < REPEAT_DAYS;
  if (visits.length === 0 || (repeats && visits.every((v) => v.due.reason === "never" || v.due.date! <= last.day))) return false;

  // The unique row makes sure two runs at once send one reminder.
  try {
    await prisma.siteReminder.create({ data: { siteId: site.id, day, sentAt: now } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    throw err;
  }

  const colonies = visits.map((v) => ({ id: v.colony.id, name: v.colony.name, due: v.due.date!, reason: v.due.reason, varroaTest: v.testDue }));
  await emitEvent("visit.recommended", {
    group: data.group,
    data: { site: { id: site.id, name: site.name }, day, forecast: { high, wind, from, to }, colonies },
  });
  const t = createTranslator({ locale: "en", messages: withAppName({ manage }), namespace: "manage.reminder" });
  const notice = {
    title: t(day > localDay(now, row.timezone) ? "tomorrow" : "today", { site: site.name }),
    body: t("body", { from, to, high: Math.round(high), count: colonies.length, colonies: colonies.map((c) => c.name).join(", ") }),
    url: `/groups/${site.groupId}/timing`,
    tag: `visit-${site.id}`,
  };
  await sendPushToGroup(site.groupId, notice, { ttlSeconds: 12 * 3600 });
  await sendExternalNotice({ ...notice, groupName: data.group.name });
  return true;
}
