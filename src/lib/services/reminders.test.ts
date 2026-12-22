import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/test/db";
import { forecastDay } from "@/test/weather";
import type { HiveEventInput } from "@/lib/hive/events";

const push = vi.hoisted(() => vi.fn(async (...args: unknown[]) => ({ args })));
vi.mock("@/lib/integrations/push", () => ({ sendPushToGroup: push }));

const { createGroup } = await import("./groups");
const { recordEvent } = await import("./hive");
const { saveInspection } = await import("./inspections");
const { createTags } = await import("./tags");
const { createSite, updateSite } = await import("./sites");
const { reminderDay, sendSiteReminders } = await import("./reminders");
const { createWebhook } = await import("@/lib/integrations/webhooks");

const TZ = "Australia/Melbourne";
/** 18:05 on Tuesday 22 December in Melbourne. */
const evening = new Date("2026-12-22T07:05:00Z");
const minutes = (n: number) => new Date(evening.getTime() + n * 60_000);
const run = (now: Date) => sendSiteReminders({ since: new Date(now.getTime() - 15 * 60_000), now });
const day = (date: string, rain = 0) => ({ ...forecastDay(date, { temp: 25.6, rain }) });

async function setup(remindersOn = true) {
  await prisma.weather.deleteMany();
  await prisma.weather.create({ data: { cell: "-37.8,145.0", kind: "forecast", fetchedAt: evening, data: [day("2026-12-22", 9), day("2026-12-23"), day("2026-12-24"), day("2026-12-25")] as object[] } });
  const group = await createGroup({ name: "Test", timezone: TZ, members: [{ name: "Ash" }] });
  const site = await createSite(group.id, { name: "Home", timezone: TZ, lat: -37.8136, lon: 144.9631 });
  await updateSite(group.id, site.id, { remindersOn });
  const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId: group.id, key: "langstroth" } });
  const colonyId = `${group.id}-a`;
  const start = {
    clientId: `${group.id}-start`,
    type: "colony.started",
    at: "2026-10-01T01:00:00.000Z",
    colonyId,
    data: {
      colony: { id: colonyId, name: "Banksia", typeId: type.id, siteId: site.id },
      parts: [{ assetId: `${group.id}-box`, asset: { id: `${group.id}-box`, code: "001", kind: "box", typeId: type.id, frames: 8, depth: "deep" } }],
    },
  };
  await recordEvent(start as HiveEventInput, { groupId: group.id, now: evening } as Parameters<typeof recordEvent>[1]);
  await createWebhook(group.id, { name: "Test", url: "https://hooks.example/x", events: ["visit.recommended", "inspection.created", "hive.changed"] });
  return { groupId: group.id, siteId: site.id, colonyId, typeId: type.id };
}
const deliveries = (groupId: string, event: string) => prisma.webhookDelivery.findMany({ where: { event, webhook: { groupId } } });

beforeEach(async () => {
  push.mockClear();
  await prisma.group.deleteMany();
});

describe("when a reminder is sent", () => {
  it("is the evening before, or early that day if the evening was missed", () => {
    expect(reminderDay(minutes(-15), minutes(-6), TZ)).toBeNull();
    expect(reminderDay(minutes(-15), evening, TZ)).toBe("2026-12-23");
    expect(reminderDay(minutes(-60), minutes(12 * 60), TZ)).toBe("2026-12-23");
    expect(reminderDay(minutes(11 * 60), minutes(12 * 60), TZ)).toBeNull();
  });
});

describe("site reminders", () => {
  it("sends one push and one webhook for a site and day", async () => {
    const { groupId, siteId } = await setup();
    const results = await Promise.all([run(evening), run(evening)]);
    results.push(await run(minutes(5)), await run(minutes(60)));
    expect(results.reduce((n, r) => n + r.sent, 0)).toBe(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][1]).toMatchObject({ title: "Good day tomorrow at Home", body: "10:00 to 16:00, 26 °C. Due: Banksia", url: `/groups/${groupId}/timing` });
    const sent = await deliveries(groupId, "visit.recommended");
    expect(sent).toHaveLength(1);
    expect(sent[0].payload).toMatchObject({ data: { site: { id: siteId, name: "Home" }, day: "2026-12-23", forecast: { high: 25.6, wind: 12, from: 10, to: 16 }, colonies: [{ name: "Banksia" }] } });
    expect(JSON.stringify((sent[0].payload as { data: unknown }).data)).not.toContain(`"${groupId}"`);
  });

  it("does not repeat the same colonies the next evening", async () => {
    await setup();
    await run(evening);
    expect((await run(minutes(24 * 60))).sent).toBe(0);
  });

  it("sends nothing when the site has reminders off", async () => {
    await setup(false);
    expect(await run(evening)).toEqual({ sitesChecked: 0, sent: 0 });
    expect(push).not.toHaveBeenCalled();
  });

  it("sends nothing without a forecast or on a wet day", async () => {
    await setup();
    await prisma.weather.updateMany({ data: { data: [day("2026-12-22"), day("2026-12-23", 9)] as object[] } });
    expect((await run(evening)).sent).toBe(0);
    await prisma.weather.deleteMany();
    expect((await run(evening)).sent).toBe(0);
  });
});

describe("webhooks when something is saved", () => {
  it("describes an inspection and a hive change without the group id or a tag token", async () => {
    const { groupId, colonyId, typeId } = await setup();
    const at = "2026-12-21T01:00:00.000Z";
    const honey = await prisma.question.findFirstOrThrow({ where: { groupId, key: "honey" } });
    await saveInspection(
      { clientId: "inspection-1", colonyId, startedAt: at, inspectedAt: at, answers: [{ questionId: honey.id, value: "low", origin: "observed" }] },
      { groupId, now: evening } as Parameters<typeof saveInspection>[1],
    );
    const [{ token }] = await createTags(groupId, { blank: 1 });
    await recordEvent(
      { clientId: "asset-event-1", type: "asset.registered", at, data: { asset: { id: "asset-id-1", code: "009", kind: "box", typeId, frames: 8, depth: "deep" }, token } } as HiveEventInput,
      { groupId, now: evening } as Parameters<typeof recordEvent>[1],
    );
    const [inspection] = await deliveries(groupId, "inspection.created");
    expect(inspection.payload).toMatchObject({ data: { colony: { id: colonyId, name: "Banksia" }, inspection: { answers: [{ key: "honey", question: "Honey", value: "low" }] } } });
    const changes = await deliveries(groupId, "hive.changed");
    expect(changes.map((c) => (c.payload as { data: { event: { type: string } } }).data.event.type)).toContain("asset.registered");
    const all = [inspection, ...changes].map((d) => JSON.stringify(d.payload)).join();
    expect(all).not.toContain(token);
    expect(all).not.toContain(`"groupId"`);
    expect(all).not.toContain(`"${groupId}"`);
  });
});
