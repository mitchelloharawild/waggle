import { defineConfig } from "@playwright/test";

/** Browser checks at phone size, against a production build (npm run build first). */
const port = Number(process.env.E2E_PORT ?? 3100);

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
    env: { BASE_URL: `http://localhost:${port}`, RATE_LIMIT_ENABLED: "false", WEATHER_ENABLED: "false" },
  },
});
