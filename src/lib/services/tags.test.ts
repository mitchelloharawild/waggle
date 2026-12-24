import { describe, expect, it } from "vitest";
import { prisma } from "@/test/db";
import { matchGroupByFingerprint } from "@/lib/tags";

const { createGroup, updateGroup } = await import("./groups");
const { createTags, printableTags, resolveTag, revokeTag, rotateTag } = await import("./tags");

const setup = async () => {
  const group = await createGroup({ name: "Secret bees", timezone: "UTC", members: [{ name: "Ash" }] });
  const [tag] = await createTags(group.id, { blank: 1 });
  return { group, tag };
};

describe("a scan by a phone that has not joined", () => {
  it("learns only a fingerprint that members can match", async () => {
    const { group, tag } = await setup();
    const seen = await resolveTag(tag.token);
    expect(Object.keys(seen).sort()).toEqual(["fingerprint", "groupId"]);
    expect(seen.groupId).toBeNull();
    expect(JSON.stringify(seen)).not.toContain(group.id);
    expect(matchGroupByFingerprint(seen.fingerprint, ["another-group", group.id])).toBe(group.id);
  });

  it("does not learn what is printed on the group's labels", async () => {
    const { group, tag } = await setup();
    await updateGroup(group.id, { contactPhone: "0400 000 000", registration: "V1234" });
    const seen = JSON.stringify(await resolveTag(tag.token));
    expect(seen).not.toContain("0400");
    expect(seen).not.toContain("V1234");
  });

  it("gets the group only when the group allows joining by scanning", async () => {
    const { group, tag } = await setup();
    await prisma.group.update({ where: { id: group.id }, data: { joinFromTag: true } });
    expect((await resolveTag(tag.token)).groupId).toBe(group.id);
  });

  it("gets nothing from a revoked, replaced or unknown tag", async () => {
    const { group, tag } = await setup();
    const fresh = await rotateTag(group.id, tag.id);
    await expect(resolveTag(tag.token)).rejects.toMatchObject({ code: expect.stringMatching(/NOT_FOUND|FORBIDDEN/) });
    await revokeTag(group.id, fresh.id);
    await expect(resolveTag(fresh.token)).rejects.toMatchObject({ reason: "TAG_REVOKED" });
    await expect(resolveTag("aaaaaaaaaaaa")).rejects.toMatchObject({ reason: "TAG_NOT_FOUND" });
  });
});

describe("labels to print", () => {
  it("say since when a part is known, which may be long before it was entered", async () => {
    const { group } = await setup();
    const type = await prisma.hiveType.findFirstOrThrow({ where: { groupId: group.id } });
    const add = (code: string) => prisma.asset.create({ data: { groupId: group.id, code, kind: "box", typeId: type.id } });
    const [fresh, old] = [await add("1"), await add("2")];
    const fromAt = new Date("2023-09-14T00:00:00Z");
    const colony = await prisma.colony.create({ data: { groupId: group.id, name: "A", typeId: type.id, startedAt: fromAt } });
    await prisma.placement.create({ data: { assetId: old.id, colonyId: colony.id, position: 0, fromAt } });
    await createTags(group.id, { assetIds: [fresh.id, old.id] });
    await createTags(group.id, { blank: 1, qr: false, nfc: true });
    const labels = await printableTags(group.id);
    expect(labels).toHaveLength(3);
    expect(Object.fromEntries(labels.map((l) => [l.asset?.code ?? "blank", l.asset?.since ?? null]))).toEqual({ "1": fresh.createdAt, "2": fromAt, blank: null });
  });

  it("have the phone and registration number the group gives, and none when emptied", async () => {
    const { group } = await setup();
    expect(await updateGroup(group.id, { contactPhone: " 0400 000 000 ", registration: "V1234" })).toMatchObject({ contactPhone: "0400 000 000", registration: "V1234" });
    expect(await updateGroup(group.id, { contactPhone: " " })).toMatchObject({ contactPhone: null, registration: "V1234" });
  });
});
