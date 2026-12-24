/** Forecasts and yearly averages from Open-Meteo, stored by rounded location. Only the server calls it. */
import { z } from "zod";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { inspectHours, type WeatherDay } from "@/lib/hive/schedule";
import { rateLimitEnabled, SlidingWindowRateLimiter } from "@/lib/rate-limit";
import { addDays } from "@/lib/time";
import { weatherCell } from "@/lib/weather";

export type WeatherKind = "forecast" | "climate";
interface WeatherData {
  forecast: WeatherDay[];
  /** Average daily high of each month, January first. */
  climate: number[];
}

const HOUR = 3_600_000;
const MAX_AGE_MS: Record<WeatherKind, number> = { forecast: 3 * HOUR, climate: 365 * 24 * HOUR };
/** Forecasts nobody is waiting for are left this long. */
const BACKGROUND_AGE_MS = 12 * HOUR;
const FORECAST_DAYS = 7;
const CLIMATE_YEARS = 10;
/** The archive lags a few days behind. */
const ARCHIVE_LAG_DAYS = 10;
const TIMEOUT_MS = 10_000;
/** A failed cell is left alone this long. */
const RETRY_MS = 10 * 60_000;
/** Keeps the background fetches of a tick every 5 minutes under 10,000 calls a day, the free limit. */
const MAX_CELLS_PER_TICK = 30;
/** Locations never looked up before, per client. */
const NEW_LOCATIONS = { name: "location", limit: 20, windowMs: HOUR };

const failedAt = new Map<string, number>();
const running = new Map<string, Promise<unknown>>();
const limiter = new SlidingWindowRateLimiter();

const numbers = z.array(z.number().nullable());
const forecastSchema = z.object({
  daily: z.object({ time: z.array(z.string()), sunrise: z.array(z.string()), sunset: z.array(z.string()) }),
  hourly: z.object({ time: z.array(z.string()), temperature_2m: numbers, precipitation: numbers, precipitation_probability: numbers.optional(), wind_speed_10m: numbers }),
});
const dailySchema = z.object({ daily: z.object({ time: z.array(z.string()), temperature_2m_max: numbers }) });

const round = (n: number) => Math.round(n * 10) / 10;

/** Each day's hours between a while after sunrise and a while before sunset. The service counts rain over the hour before its time. */
export function parseForecast(body: unknown): WeatherDay[] {
  const { daily, hourly } = forecastSchema.parse(body);
  const open = new Map(
    daily.time.map((date, i) => {
      const [sunrise, sunset] = [daily.sunrise[i], daily.sunset[i]].map((t) => (Date.parse(`${t}Z`) - Date.parse(date)) / HOUR);
      return [date, inspectHours(sunrise, sunset)];
    }),
  );
  const days = new Map<string, WeatherDay>();
  hourly.time.forEach((time, i) => {
    const date = time.slice(0, 10);
    const hour = Number(time.slice(11, 13));
    const hours = open.get(date);
    if (!hours || hour < hours.from || hour >= hours.to) return;
    const temps = hourly.temperature_2m.slice(i, i + 2);
    const winds = hourly.wind_speed_10m.slice(i, i + 2);
    const rain = hourly.precipitation[i + 1];
    if (rain == null || temps.length < 2 || winds.length < 2 || temps.includes(null) || winds.includes(null)) return;
    const day = days.get(date) ?? { date, hours: [] };
    day.hours.push({
      hour,
      temp: round(Math.max(...(temps as number[]))),
      rain: round(rain),
      chance: hourly.precipitation_probability?.[i + 1] ?? null,
      wind: round(Math.max(...(winds as number[]))),
    });
    days.set(date, day);
  });
  return [...days.values()];
}

/** Average the daily highs of each month. */
export function parseClimate(body: unknown): number[] {
  const { daily } = dailySchema.parse(body);
  const months = Array.from({ length: 12 }, () => ({ sum: 0, count: 0 }));
  daily.time.forEach((day, i) => {
    const high = daily.temperature_2m_max[i];
    if (high == null) return;
    const month = months[Number(day.slice(5, 7)) - 1];
    month.sum += high;
    month.count++;
  });
  if (months.some((m) => m.count === 0)) throw new Error("No temperatures for some months");
  return months.map((m) => round(m.sum / m.count));
}

/** Ask the service about one cell. */
async function askService(kind: WeatherKind, cell: string, now: Date): Promise<WeatherData[WeatherKind]> {
  const e = env();
  const [latitude, longitude] = cell.split(",");
  const until = addDays(now.toISOString().slice(0, 10), -ARCHIVE_LAG_DAYS);
  const url = new URL(kind === "forecast" ? e.WEATHER_FORECAST_URL : e.WEATHER_CLIMATE_URL);
  const query: Record<string, string> = {
    latitude,
    longitude,
    timezone: "auto",
    ...(kind === "forecast"
      ? { hourly: "temperature_2m,precipitation,precipitation_probability,wind_speed_10m", daily: "sunrise,sunset", forecast_days: String(FORECAST_DAYS) }
      : { daily: "temperature_2m_max", start_date: `${Number(until.slice(0, 4)) - CLIMATE_YEARS}${until.slice(4).replace("02-29", "02-28")}`, end_date: until }),
    ...(e.WEATHER_API_KEY ? { apikey: e.WEATHER_API_KEY } : {}),
  };
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return kind === "forecast" ? parseForecast(body) : parseClimate(body);
}

/**
 * The weather of a cell, fetched when the stored copy is missing or too old.
 * When the service fails or is turned off, the old copy or null. Never throws.
 */
export async function currentWeather<K extends WeatherKind>(kind: K, cell: string, now = new Date()): Promise<WeatherData[K] | null> {
  const key = `${kind}:${cell}`;
  let stored: WeatherData[K] | null = null;
  try {
    const row = await prisma.weather.findUnique({ where: { cell_kind: { cell, kind } } });
    stored = (row?.data as unknown as WeatherData[K]) ?? null;
    if (row && now.getTime() - row.fetchedAt.getTime() < MAX_AGE_MS[kind]) return stored;
    if (!env().WEATHER_ENABLED || now.getTime() - (failedAt.get(key) ?? -Infinity) < RETRY_MS) return stored;

    let job = running.get(key) as Promise<WeatherData[K]> | undefined;
    if (!job) {
      job = askService(kind, cell, now).then(async (data) => {
        const values = { data: data as object[] | number[], fetchedAt: now };
        await prisma.weather.upsert({ where: { cell_kind: { cell, kind } }, create: { cell, kind, ...values }, update: values });
        return data as WeatherData[K];
      });
      running.set(key, job);
      void job.finally(() => running.delete(key)).catch(() => {});
    }
    const fresh = await job;
    failedAt.delete(key);
    return fresh;
  } catch (err) {
    if (failedAt.size > 1000) failedAt.clear();
    failedAt.set(key, now.getTime());
    console.warn(`[weather] no ${kind}:`, (err as Error).message);
    return stored;
  }
}

/**
 * Fetch the forecasts that are too old: over 3 hours for a group in use or for
 * sites about to be reminded, over 12 for every site with a living colony.
 */
export async function refreshForecasts(opts: { groupId?: string; siteIds?: string[]; now?: Date } = {}): Promise<{ cells: number }> {
  if (!env().WEATHER_ENABLED) return { cells: 0 };
  const now = opts.now ?? new Date();
  const maxAge = opts.groupId || opts.siteIds ? MAX_AGE_MS.forecast : BACKGROUND_AGE_MS;
  const sites = await prisma.site.findMany({
    where: {
      lat: { not: null },
      lon: { not: null },
      archivedAt: null,
      group: { deletedAt: null },
      ...(opts.siteIds ? { id: { in: opts.siteIds } } : {}),
      ...(opts.groupId ? { groupId: opts.groupId } : { colonies: { some: { endedAt: null } } }),
    },
    select: { lat: true, lon: true },
  });
  const cells = [...new Set(sites.map((s) => weatherCell(s.lat!, s.lon!)))];
  if (cells.length === 0) return { cells: 0 };
  const rows = await prisma.weather.findMany({ where: { kind: "forecast", cell: { in: cells } }, select: { cell: true, fetchedAt: true } });
  const fetched = new Map(rows.map((r) => [r.cell, r.fetchedAt.getTime()]));
  const stale = cells
    .filter((c) => now.getTime() - (fetched.get(c) ?? 0) >= maxAge)
    .filter((c) => now.getTime() - (failedAt.get(`forecast:${c}`) ?? -Infinity) >= RETRY_MS)
    .sort((a, b) => (fetched.get(a) ?? 0) - (fetched.get(b) ?? 0))
    // Every reminder needs its forecast now; the others can wait for the next tick.
    .slice(0, opts.siteIds ? undefined : MAX_CELLS_PER_TICK);
  const queue = [...stale];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let cell = queue.shift(); cell; cell = queue.shift()) await currentWeather("forecast", cell, now);
    }),
  );
  return { cells: stale.length };
}

/** Limit how many places one client can add that were never looked up before. */
export async function assertLocationsAllowed(client: string, places: { lat: number; lon: number }[]): Promise<void> {
  if (!env().WEATHER_ENABLED || !rateLimitEnabled()) return;
  const cells = [...new Set(places.map((p) => weatherCell(p.lat, p.lon)))];
  const known = await prisma.weather.findMany({ where: { cell: { in: cells } }, select: { cell: true }, distinct: ["cell"] });
  const unknown = cells.length - known.length;
  if (unknown === 0) return;
  if (unknown > NEW_LOCATIONS.limit) throw new DomainError("BAD_REQUEST", "TOO_MANY_PLACES");
  const result = limiter.hit(NEW_LOCATIONS, client, Date.now(), unknown);
  if (!result.allowed) throw new DomainError("TOO_MANY_REQUESTS", "LOCATION_LIMIT", undefined, result.retryAfterSeconds);
}
