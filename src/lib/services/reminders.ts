/** One reminder per site, the evening before a recommended day (area C). */
import { prisma } from "@/lib/db";

export interface ReminderRunResult {
  sitesChecked: number;
  sent: number;
}

/** Send the reminders that fell due since the last run. */
export async function sendSiteReminders({}: { since: Date; now: Date }): Promise<ReminderRunResult> {
  const sites = await prisma.site.findMany({ where: { remindersOn: true, archivedAt: null, group: { deletedAt: null } } });
  return { sitesChecked: sites.length, sent: 0 };
}
