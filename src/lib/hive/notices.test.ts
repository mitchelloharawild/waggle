import { expect, it } from "vitest";
import { currentNotices } from "./notices";

it("shows a notice for 14 days", () => {
  const notice = { id: "n", type: "placement.conflict" as const, at: "2026-12-01T00:00:00.000Z", data: { assetId: "a", keptColonyId: "b", otherColonyId: "c" } };
  expect(currentNotices([notice], new Date("2026-12-14T23:00:00.000Z"))).toHaveLength(1);
  expect(currentNotices([notice], new Date("2026-12-15T01:00:00.000Z"))).toHaveLength(0);
});
