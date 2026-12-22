import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/test/db";
import type { HiveEventInput } from "@/lib/hive/events";

vi.mock("@/lib/integrations/listeners", () => ({}));

const { createGroup } = await import("@/lib/services/groups");
const { recordEvent } = await import("@/lib/services/hive");
const { createApiToken } = await import("./tokens");
const colonies = await import("@/app/api/v1/groups/[gid]/colonies/route");
const colony = await import("@/app/api/v1/groups/[gid]/colonies/[colonyId]/route");
const inspections = await import("@/app/api/v1/groups/[gid]/inspections/route");

async function setup() {
  const group = await createGroup({ name: "Test", timezone: "Australia/Hobart", members: [{ name: "Ash" }] });
  const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId: group.id, key: "langstroth" } });
  const colonyId = `${group.id}-a`;
  const event = {
    clientId: `${group.id}-start`,
    type: "colony.started",
    at: new Date(Date.now() - 100 * 86_400_000).toISOString(),
    colonyId,
    data: {
      colony: { id: colonyId, name: "Banksia", typeId: type.id, siteId: null },
      parts: [{ assetId: `${group.id}-box`, asset: { id: `${group.id}-box`, code: "001", kind: "box", typeId: type.id, frames: 8, depth: "deep" } }],
    },
  };
  await recordEvent(event as HiveEventInput, { groupId: group.id });
  const { token } = await createApiToken(group.id, "Script");
  const call = async (handler: (req: Request, ctx: never) => Promise<Response>, path: string, body?: unknown, bearer: string = token) => {
    const res = await handler(
      new Request(`http://local/api/v1/groups/${group.id}/${path}`, {
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      }),
      { params: Promise.resolve({ gid: group.id, colonyId: path.split("/")[1] }) } as never,
    );
    return { status: res.status, body: await res.json() };
  };
  return { group, colonyId, call };
}

describe("REST colonies and inspections", () => {
  it("lists colonies and shows one", async () => {
    const { colonyId, call } = await setup();
    const list = await call(colonies.GET as never, "colonies");
    expect(list.body.colonies).toMatchObject([{ id: colonyId, name: "Banksia", lastInspectedAt: null, due: { reason: "never" } }]);
    const one = await call(colony.GET as never, `colonies/${colonyId}`);
    expect(one.body.colony.parts).toMatchObject([{ code: "001", kind: "box" }]);
    expect((await call(colony.GET as never, "colonies/nope")).status).toBe(404);
  });

  it("records an inspection once and lists it", async () => {
    const { group, colonyId, call } = await setup();
    const body = { id: "script-0001", colonyId, member: "ash", answers: { honey: "low", varroa: { test: { method: "wash", count: 3, sampled: 300 } } } };
    const first = await call(inspections.POST as never, "inspections", body);
    expect(first).toMatchObject({ status: 201, body: { inspection: { member: { name: "Ash" }, colony: { id: colonyId } } } });
    expect((await call(inspections.POST as never, "inspections", body)).status).toBe(200);
    const { body: list } = await call(inspections.GET as never, "inspections?limit=5");
    expect(list.inspections).toHaveLength(1);
    const varroa = list.inspections[0].answers.find((a: { key: string }) => a.key === "varroa");
    expect(varroa.value.test.rate).toBe(1);
    expect(JSON.stringify(list)).not.toContain(`"${group.id}"`);
  });

  it("refuses unknown answers, questions and tokens of another group", async () => {
    const [one, two] = [await setup(), await setup()];
    const { colonyId, call } = one;
    expect((await call(inspections.POST as never, "inspections", { colonyId, answers: { honey: "lots" } })).status).toBe(400);
    expect((await call(inspections.POST as never, "inspections", { colonyId, answers: { nonsense: "low" } })).status).toBe(400);
    expect((await call(inspections.POST as never, "inspections", { colonyId: two.colonyId, answers: {} })).status).toBe(404);
    expect((await call(colonies.GET as never, "colonies", undefined, "nope")).status).toBe(401);
  });
});
