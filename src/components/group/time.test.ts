import { describe, expect, it } from "vitest";
import { compactDuration, initials, shortDeviceId } from "./time";

const MIN = 60_000;

describe("compactDuration", () => {
  it("picks one unit", () => {
    expect(compactDuration(10_000)).toEqual({ value: 1, unit: "minute" });
    expect(compactDuration(45 * MIN)).toEqual({ value: 45, unit: "minute" });
    expect(compactDuration(-200 * MIN)).toEqual({ value: 3, unit: "hour" });
    expect(compactDuration(26 * 60 * MIN)).toEqual({ value: 1, unit: "day" });
    expect(compactDuration(13 * 24 * 60 * MIN)).toEqual({ value: 13, unit: "day" });
    expect(compactDuration(22 * 24 * 60 * MIN)).toEqual({ value: 3, unit: "week" });
  });
});

describe("misc", () => {
  it("shortens device ids", () => {
    expect(shortDeviceId("0f3a9b2c-1111-4222-8333-444455556666")).toBe("0f3a9b");
    expect(shortDeviceId(null)).toBeNull();
  });
  it("makes initials", () => {
    expect(initials("alex")).toBe("AL");
    expect(initials("Mary Jane Watson")).toBe("MJ");
    expect(initials("  ")).toBe("?");
    expect(initials("Zoë")).toBe("ZO");
  });
});
