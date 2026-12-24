import { expect, test } from "@playwright/test";
import { join, seedGroup } from "./seed";

test("opens a group online, then any of its tags out of reception", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  await page.goto(`/t/${seeded.tags["014"]}`);
  await expect(page).toHaveURL(new RegExp(`/groups/${seeded.groupId}/colonies/${seeded.colonies.banksia}`));
  await page.goto(`/groups/${seeded.groupId}`);
  await expect(page.getByRole("listitem").getByRole("link", { name: "Banksia" })).toBeVisible();
});

test("shows nothing about a colony to a device that has not joined", async ({ page }) => {
  const { groupId, tags } = await seedGroup();
  const bodies: string[] = [];
  page.on("response", async (r) => bodies.push(await r.text().catch(() => "")));
  await page.goto(`/t/${tags["014"]}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join the group first");
  const all = bodies.join("\n") + (await page.content());
  for (const secret of [groupId, "Banksia", "Demo bees"]) expect(all).not.toContain(secret);
});
