import config from "../../app.config.json";

/** The app's display name: APP_NAME at build time, else app.config.json. Nothing else spells it. */
export const APP_NAME = process.env.APP_NAME || config.name;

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
