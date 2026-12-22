import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/test/db";
import { resetEnvCache } from "@/lib/env";

const { currentWeather, parseClimate, parseForecast, refreshForecasts } = await import("./weather");
const { createGroup } = await import("./groups");
const { createSite } = await import("./sites");
const { buildSnapshot } = await import("./snapshot");

const HOUR = 3_600_000;
const now = new Date("2026-12-22T00:00:00Z");
const later = (hours: number) => new Date(now.getTime() + hours * HOUR);

/** Two days by the hour, with rain at 13:00 on the second and at night on the first. */
const forecast = {
  hourly: {
    time: ["2026-12-22", "2026-12-23"].flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, "0")}:00`)),
    temperature_2m: Array.from({ length: 48 }, (_, i) => (i % 24 === 14 ? 26 : i % 24 === 20 ? 40 : 18)),
    precipitation: Array.from({ length: 48 }, (_, i) => (i === 3 ? 9 : i === 37 ? 2.5 : 0)),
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
  it("sums up the hours people inspect in", () => {
    expect(parseForecast(forecast)).toEqual([
      { date: "2026-12-22", high: 26, rain: 0, wind: 22 },
      { date: "2026-12-23", high: 26, rain: 2.5, wind: 22 },
    ]);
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
    expect(asked[0].href).not.toContain(group.id);
    const { sites } = await buildSnapshot(group.id, now);
    expect(sites.map((s) => s.forecast?.days.length)).toEqual([2, 2]);
  });
});
