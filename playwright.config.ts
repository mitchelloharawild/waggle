import { defineConfig } from "@playwright/test";
import os from "node:os";
import path from "node:path";

/** Browser checks at phone size, against a production build (npm run build first). */
const port = Number(process.env.E2E_PORT ?? 3100);
/** Where e2e/manage.spec.ts runs a stand-in for the weather service. Without it there is no weather. */
const weather = `http://127.0.0.1:${port + 1}`;
/** Where the server under test keeps photos. */
export const PHOTOS_DIR = path.join(os.tmpdir(), `beekeep-e2e-photos-${port}`);

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    channel: "chrome",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    timezoneId: "Australia/Melbourne",
    locale: "en-AU",
  },
  webServer: {
    command: `npx next start -p ${port}`,
    url: `http://localhost:${port}/api/health/liveness`,
    reuseExistingServer: true,
    env: {
      BASE_URL: `http://localhost:${port}`,
      RATE_LIMIT_ENABLED: "false",
      PHOTOS_ENABLED: "true",
      PHOTOS_DIR,
      WEATHER_ENABLED: "true",
      WEATHER_FORECAST_URL: `${weather}/forecast`,
      WEATHER_CLIMATE_URL: `${weather}/climate`,
    },
  },
});
