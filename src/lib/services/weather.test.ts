import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/test/db";
import { resetEnvCache } from "@/lib/env";
import type { HiveEventInput } from "@/lib/hive/events";

const { currentWeather, parseClimate, parseForecast, refreshForecasts } = await import("./weather");
const { createGroup } = await import("./groups");
const { recordEvent } = await import("./hive");
const { sendSiteReminders } = await import("./reminders");
const { createSite, updateSite } = await import("./sites");
const { buildSnapshot } = await import("./snapshot");

const HOUR = 3_600_000;
const now = new Date("2026-12-22T00:00:00Z");
const later = (hours: number) => new Date(now.getTime() + hours * HOUR);

/** Two days by the hour, with rain at 13:00 on the second and at night on the first. */
const forecast = {
  daily: { time: ["2026-12-22", "2026-12-23"], sunrise: ["2026-12-22T05:55", "2026-12-23T06:05"], sunset: ["2026-12-22T20:42", "2026-12-23T19:55"] },
  hourly: {
    time: ["2026-12-22", "2026-12-23"].flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`)),
    temperature_2m: Array.from({ length: 48 }, (_, i) => (i % 24 === 14 ? 26 : i % 24 === 20 ? 40 : 18)),
    precipitation: Array.from({ length: 48 }, (_, i) => (i === 3 ? 9 : i === 37 ? 2.5 : 0)),
    precipitation_probability: Array.from({ length: 48 }, (_, i) => (i === 37 ? 85 : 5)),
    wind_speed_10m: Array.from({ length: 48 }, (_, i) => (i % 24 === 15 ? 22 : 5)),
  },
};
const climate = {
  daily: {
    time: Array.from({ length: 12 }, (_, m) => [`2024-${String(m + 1).padStart(2, "0")}-01`, `2025-${String(m + 1).padStart(2, "0")}-01`]).flat(),
    temperature_2m_max: Array.from({ length: 24 }, (_, i) => (i % 2 ? 22 : 20)),
  },
};

let server: Server;
let asked: URL[] = [];
let status = 200;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://local");
    asked.push(url);
    res.statusCode = status;
    res.end(JSON.stringify(url.pathname === "/forecast" ? forecast : climate));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { WEATHER_ENABLED: "true", WEATHER_FORECAST_URL: `${base}/forecast`, WEATHER_CLIMATE_URL: `${base}/climate`, WEATHER_API_KEY: "" });
  resetEnvCache();
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(async () => {
  asked = [];
  status = 200;
  process.env.WEATHER_ENABLED = "true";
  resetEnvCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await prisma.weather.deleteMany();
});

describe("reading the service's answers", () => {
  it("keeps the hours between the sunrise and sunset offsets, with rain counted in the hour it falls", () => {
    const days = parseForecast(forecast);
    expect(days.map((d) => d.date)).toEqual(["2026-12-22", "2026-12-23"]);
    expect(days[0].hours.map((h) => h.hour)).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(days[1].hours.map((h) => h.hour)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(days[0].hours.every((h) => h.rain === 0 && h.chance === 5)).toBe(true);
    expect(days[1].hours.filter((h) => h.rain > 0)).toEqual([{ hour: 12, temp: 18, rain: 2.5, chance: 85, wind: 5 }]);
    expect(days[0].hours.map((h) => h.temp)).toEqual([18, 18, 18, 18, 18, 26, 26, 18, 18, 18, 18]);
    expect(days[0].hours.map((h) => h.wind)).toEqual([5, 5, 5, 5, 5, 5, 22, 22, 5, 5, 5]);
  });
  it("reads a service that gives no chance of rain", () => {
    expect(parseForecast({ ...forecast, hourly: { ...forecast.hourly, precipitation_probability: undefined } })[0].hours[0].chance).toBeNull();
  });
  it("averages the daily highs of each month", () => {
    expect(parseClimate(climate)).toEqual(Array(12).fill(21));
  });
});

describe("weather by cell", () => {
  it("asks once for a cell in 3 hours, then again", async () => {
    await Promise.all([currentWeather("forecast", "-37.8,145.0", now), currentWeather("forecast", "-37.8,145.0", now)]);
    await currentWeather("forecast", "-37.8,145.0", later(2));
    expect(asked).toHaveLength(1);
    await currentWeather("forecast", "-37.8,145.0", later(4));
    expect(asked).toHaveLength(2);
  });

  it("keeps the old copy when the service fails, and waits before asking again", async () => {
    await currentWeather("forecast", "-10.0,10.0", now);
    status = 500;
    expect(await currentWeather("forecast", "-10.0,10.0", later(4))).toHaveLength(2);
    expect(await currentWeather("forecast", "-10.0,10.0", later(4.1))).toHaveLength(2);
    expect(asked).toHaveLength(2);
    expect(await currentWeather("climate", "-10.0,10.0", now)).toBeNull();
  });

  it("asks nothing when weather is turned off", async () => {
    process.env.WEATHER_ENABLED = "false";
    resetEnvCache();
    expect(await currentWeather("forecast", "1.0,1.0", now)).toBeNull();
    expect(await refreshForecasts({ now })).toEqual({ cells: 0 });
    expect(asked).toHaveLength(0);
  });

  it("sends only the rounded location, and one request for sites close together", async () => {
    const group = await createGroup({ name: "Test", timezone: "Australia/Hobart", members: [{ name: "Ash" }] });
    await createSite(group.id, { name: "A", timezone: "Australia/Hobart", lat: -42.8821, lon: 147.3272 });
    await createSite(group.id, { name: "B", timezone: "Australia/Hobart", lat: -42.9013, lon: 147.2904 });
    expect(await refreshForecasts({ groupId: group.id, now })).toEqual({ cells: 1 });
    expect(asked).toHaveLength(1);
    expect(asked[0].searchParams.get("latitude")).toBe("-42.9");
    expect(asked[0].searchParams.get("longitude")).toBe("147.3");
    expect(asked[0].searchParams.get("daily")).toBe("sunrise,sunset");
    expect(asked[0].href).not.toContain(group.id);
    const { sites } = await buildSnapshot(group.id, now);
    expect(sites.map((s) => s.forecast?.days.length)).toEqual([2, 2]);
  });

  it("waits 12 hours in the background, but 3 for a group in use or a reminder", async () => {
    await prisma.group.deleteMany();
    const TZ = "Australia/Hobart";
    const group = await createGroup({ name: "Test", timezone: TZ, members: [{ name: "Ash" }] });
    const site = await createSite(group.id, { name: "A", timezone: TZ, lat: -42.8821, lon: 147.3272 });
    await updateSite(group.id, site.id, { remindersOn: true });
    const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId: group.id, key: "langstroth" } });
    const colonyId = `${group.id}-a`;
    const box = `${group.id}-box`;
    await recordEvent(
      {
        clientId: `${group.id}-start`,
        type: "colony.started",
        at: "2026-10-01T01:00:00.000Z",
        colonyId,
        data: {
          colony: { id: colonyId, name: "Banksia", typeId: type.id, siteId: site.id },
          parts: [{ assetId: box, asset: { id: box, code: "001", kind: "box", typeId: type.id, frames: 8, depth: "deep" } }],
        },
      } as HiveEventInput,
      { groupId: group.id, now } as Parameters<typeof recordEvent>[1],
    );
    // Creating the site may have asked already, at the real time.
    await prisma.weather.deleteMany();
    asked = [];

    // 18:00 in Hobart is 07:00 UTC.
    const evening = new Date("2026-12-22T07:05:00Z");
    const before = (hours: number) => new Date(evening.getTime() - hours * HOUR);
    const remind = (at: Date) => sendSiteReminders({ since: new Date(at.getTime() - HOUR / 4), now: at });

    expect(await refreshForecasts({ now: before(6) })).toEqual({ cells: 1 });
    expect(await refreshForecasts({ now: evening })).toEqual({ cells: 0 });
    await remind(before(1));
    expect(asked).toHaveLength(1);

    await remind(evening);
    expect(asked).toHaveLength(2);
    await prisma.siteReminder.upsert({
      where: { siteId_day: { siteId: site.id, day: "2026-12-23" } },
      create: { siteId: site.id, day: "2026-12-23" },
      update: {},
    });
    const after = (hours: number) => before(-hours);
    await remind(after(4));
    expect(asked).toHaveLength(2);

    expect(await refreshForecasts({ groupId: group.id, now: after(4) })).toEqual({ cells: 1 });
    expect(await refreshForecasts({ now: after(15) })).toEqual({ cells: 0 });
    expect(await refreshForecasts({ now: after(16) })).toEqual({ cells: 1 });
  });
});
