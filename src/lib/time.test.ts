import { describe, expect, it } from "vitest";
import { addDays, daysBetween, fromLocalInput, localDay, monthOf, toLocalInput } from "./time";

describe("days", () => {
  it("uses the day at the site, not in UTC", () => {
    expect(localDay("2026-12-21T20:30:00Z", "Australia/Hobart")).toBe("2026-12-22");
    expect(localDay("2026-12-21T20:30:00Z", "UTC")).toBe("2026-12-21");
  });
  it("counts across months, years and clock changes", () => {
    expect(addDays("2026-12-22", 14)).toBe("2027-01-05");
    expect(daysBetween("2026-09-30", "2026-10-10")).toBe(10);
    expect(monthOf("2026-12-22")).toBe(12);
  });
});

describe("local input values", () => {
  const tz = "Australia/Sydney";
  it("round-trips in the group timezone", () => {
    const instant = new Date("2026-03-01T22:30:00Z"); // 09:30 AEDT on 2 March
    expect(toLocalInput(instant, tz)).toBe("2026-03-02T09:30");
    expect(fromLocalInput("2026-03-02T09:30", tz)?.toISOString()).toBe(instant.toISOString());
  });
  it("rejects junk", () => {
    expect(fromLocalInput("", tz)).toBeNull();
    expect(fromLocalInput("tomorrow", tz)).toBeNull();
  });
});
