import { expect, it } from "vitest";
import { prisma } from "@/test/db";

const { createGroup } = await import("./groups");
const { createSite, updateSite } = await import("./sites");

it("keeps the order of a site's own hives, each once, and leaves it when something else changes", async () => {
  const group = await createGroup({ name: "Bees", timezone: "UTC" });
  const [site, other] = [await createSite(group.id, { name: "Home", timezone: "UTC" }), await createSite(group.id, { name: "Creek", timezone: "UTC" })];
  const { id: typeId } = await prisma.hiveType.findFirstOrThrow({ where: { groupId: group.id } });
  const add = async (name: string, siteId: string) => (await prisma.colony.create({ data: { groupId: group.id, name, siteId, typeId, startedAt: new Date() } })).id;
  const [a, b, elsewhere] = [await add("A", site.id), await add("B", site.id), await add("C", other.id)];
  const order = async () => (await prisma.site.findUniqueOrThrow({ where: { id: site.id } })).colonyOrder;
  expect(await order()).toBeNull();
  await updateSite(group.id, site.id, { colonyOrder: [b, elsewhere, a, b, "gone"] });
  expect(await order()).toEqual([b, a]);
  await updateSite(group.id, site.id, { name: "House" });
  expect(await order()).toEqual([b, a]);
});
