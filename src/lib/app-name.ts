/** The app's display name, put in by next.config.ts, scripts/build-sw.mjs and vitest.config.mts: APP_NAME when building, else app.config.json. */
export const APP_NAME = process.env.APP_NAME!;

/** Stands for the app name in messages/ and docs/. */
export const APP_NAME_TOKEN = "%APP%";

/** Replace the name token in every string of a message tree. */
export function withAppName<T>(value: T): T {
  if (typeof value === "string") return value.replaceAll(APP_NAME_TOKEN, APP_NAME) as T;
  if (Array.isArray(value)) return value.map(withAppName) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withAppName(v)])) as T;
  }
  return value;
}
