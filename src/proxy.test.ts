import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";

const statuses = (path: string, times: number, ip: string) =>
  Array.from({ length: times }, () => proxy(new NextRequest(`http://localhost/api/trpc/${path}`, { headers: { "x-forwarded-for": ip } })).status);

describe("limits on batched requests", () => {
  it("counts every group created in a batch", () => {
    expect(statuses(Array(5).fill("groups.create").join(","), 3, "10.0.0.1")).toEqual([200, 200, 429]);
  });

  it("applies the import limit beside a cheaper call", () => {
    expect(statuses("tags.resolve,groups.import", 11, "10.0.0.2").at(-1)).toBe(429);
  });
});
