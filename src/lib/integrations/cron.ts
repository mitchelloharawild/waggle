/**
 * Jobs run every few minutes, by /api/cron/tick or in-process in the Docker
 * image: forecasts, site reminders, webhook deliveries and purging deleted groups.
 * The last run is kept in SystemState, so a late run catches up.
 */
import { prisma } from "@/lib/db";
import { removeGroupPhotos } from "@/lib/services/photos";
import { sendSiteReminders, type ReminderRunResult } from "@/lib/services/reminders";
import { refreshForecasts } from "@/lib/services/weather";
import { processDueDeliveries, type DeliveryRunResult } from "@/lib/integrations/webhooks";

/** Minimum look-back window: covers a 5-minute schedule with slack for late runs. */
export const MIN_LOOKBACK_MS = 15 * 60_000;
/** Maximum look-back window (after downtime we don't notify about older transitions). */
export const MAX_LOOKBACK_MS = 24 * 60 * 60_000;
/** SystemState key holding the ISO time of the last successful tick. */
export const LAST_TICK_KEY = "cron.lastTickAt";
/** Soft-deleted groups are purged after this long. */
export const PURGE_AFTER_MS = 30 * 24 * 60 * 60_000;
/** Finished webhook deliveries are pruned after this long. */
const DELIVERY_RETENTION_MS = 30 * 24 * 60 * 60_000;
/** Reminder records are pruned after this long. */
const REMINDER_RETENTION_MS = 90 * 24 * 60 * 60_000;

/** Result of runCronTick(). */
export interface CronTickResult {
  since: string;
  now: string;
  forecasts: { cells: number };
  reminders: ReminderRunResult;
  deliveries: DeliveryRunResult;
  purged: { groups: number; deliveries: number; reminders: number };
  durationMs: number;
}

/** Fallback when the database can't be read/written (same process only). */
let lastRunAt: Date | undefined;

/**
 * Run all periodic jobs once. `since` defaults to the previous successful
 * run (persisted in SystemState), clamped to [15 min, 24 h] ago, so a missed
 * tick is caught up and overlapping windows are harmless.
 */
export async function runCronTick(opts: { now?: Date; since?: Date } = {}): Promise<CronTickResult> {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const since = opts.since ?? lookbackSince(now, await readLastTick());

  const forecasts = await refreshForecasts({ now }).catch((err) => {
    console.error("[cron] could not refresh the forecasts", err);
    return { cells: 0 };
  });
  const reminders = await sendSiteReminders({ since, now });
  // Only a run that sent its reminders moves the window forward.
  await writeLastTick(now);
  const deliveries = await processDueDeliveries({ now: new Date() });
  const purged = await purgeExpired(now);

  return {
    since: since.toISOString(),
    now: now.toISOString(),
    forecasts,
    reminders,
    deliveries,
    purged,
    durationMs: Date.now() - started,
  };
}

/** Start of the look-back window: the previous tick, clamped to [MIN_LOOKBACK_MS, MAX_LOOKBACK_MS] before `now`. */
export function lookbackSince(now: Date, previous: Date | null | undefined): Date {
  const prev = previous?.getTime() ?? now.getTime();
  const lookback = Math.min(Math.max(now.getTime() - prev, MIN_LOOKBACK_MS), MAX_LOOKBACK_MS);
  return new Date(now.getTime() - lookback);
}

async function readLastTick(): Promise<Date | undefined> {
  try {
    const row = await prisma.systemState.findUnique({ where: { key: LAST_TICK_KEY } });
    const at = row ? new Date(row.value) : undefined;
    return at && !Number.isNaN(at.getTime()) ? at : lastRunAt;
  } catch (err) {
    console.error("[cron] could not read the last tick time", err);
    return lastRunAt;
  }
}

async function writeLastTick(now: Date): Promise<void> {
  lastRunAt = now;
  try {
    await prisma.systemState.upsert({
      where: { key: LAST_TICK_KEY },
      create: { key: LAST_TICK_KEY, value: now.toISOString() },
      update: { value: now.toISOString() },
    });
  } catch (err) {
    console.error("[cron] could not save the last tick time", err);
  }
}

/** Hard-delete groups soft-deleted more than 30 days ago (cascades to everything in them). */
export async function purgeDeletedGroups(now = new Date()): Promise<number> {
  const groups = await prisma.group.findMany({ where: { deletedAt: { lt: new Date(now.getTime() - PURGE_AFTER_MS) } }, select: { id: true } });
  let purged = 0;
  for (const { id } of groups) {
    try {
      // Files first: if this fails, the next run still finds the group.
      await removeGroupPhotos(id);
      await prisma.group.deleteMany({ where: { id } });
      purged++;
    } catch (e) {
      console.error("[cron] a group could not be purged", e);
    }
  }
  return purged;
}

/** Step 3: purge expired groups, finished deliveries and old notices. */
export async function purgeExpired(now = new Date()) {
  const groups = await purgeDeletedGroups(now);
  const cutoff = new Date(now.getTime() - DELIVERY_RETENTION_MS);
  const deliveries = await prisma.webhookDelivery.deleteMany({
    where: { OR: [{ deliveredAt: { lt: cutoff } }, { failedAt: { lt: cutoff } }] },
  });
  const reminders = await prisma.siteReminder.deleteMany({ where: { sentAt: { lt: new Date(now.getTime() - REMINDER_RETENTION_MS) } } });
  return { groups, deliveries: deliveries.count, reminders: reminders.count };
}
