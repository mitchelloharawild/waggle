import { describe, expect, it } from "vitest";
import { parseWebhookEvents, serializeWebhookEvents } from "./events";

describe("webhook event lists", () => {
  it("round-trips and drops unknown or duplicate types", () => {
    expect(parseWebhookEvents("inspection.created, hive.changed,bogus,hive.changed")).toEqual(["inspection.created", "hive.changed"]);
    expect(parseWebhookEvents("")).toEqual([]);
    expect(parseWebhookEvents(null)).toEqual([]);
    expect(serializeWebhookEvents(["visit.recommended", "visit.recommended", "inspection.created"])).toBe("visit.recommended,inspection.created");
  });
});
