import { describe, expect, it } from "vitest";
import { prisma } from "@/test/db";
import { matchGroupByFingerprint } from "@/lib/tags";

const { createGroup } = await import("./groups");
const { createTags, resolveTag, revokeTag, rotateTag } = await import("./tags");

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
