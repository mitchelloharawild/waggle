import { expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import "@/test/db";

const { createGroup } = await import("./groups");
const { replaySubmission } = await import("./replay");
const hive = await import("./hive");

it("refuses what the database will never take, and asks again after other failures", async () => {
  const group = await createGroup({ name: "Bees", timezone: "UTC", members: [{ name: "Ash" }] });
  const item = { kind: "event", groupId: group.id, actor: {}, input: { clientId: "item-one", type: "queen.recorded", at: new Date().toISOString(), data: {} } };
  const input = { ...item, input: { ...item.input, data: { queen: { id: "queen-one", name: "Queen", origin: "unknown" } } } };
  vi.spyOn(console, "error").mockImplementation(() => {});
  const record = vi.spyOn(hive, "recordEvent");
  const known = (code: string) => new Prisma.PrismaClientKnownRequestError("no", { code, clientVersion: "7" });
  record.mockRejectedValueOnce(known("P2003"));
  expect(await replaySubmission(input)).toMatchObject({ status: "refused", reason: "INVALID_ITEM" });
  record.mockRejectedValueOnce(known("P1001"));
  expect(await replaySubmission(input)).toMatchObject({ status: "retry" });
  record.mockRestore();
  expect(await replaySubmission(input)).toMatchObject({ status: "created" });
  expect(await replaySubmission(input)).toMatchObject({ status: "duplicate" });
  expect(await replaySubmission(item)).toMatchObject({ status: "refused", reason: "INVALID_ITEM" });
});
