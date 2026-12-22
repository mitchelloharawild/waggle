import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import appConfig from "./app.config.json" with { type: "json" };

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    environment: "node",
    // Make Date-dependent defaults deterministic where a test forgets `now`.
    env: { TZ: "UTC", APP_NAME: appConfig.name },
  },
});
