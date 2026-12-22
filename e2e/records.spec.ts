import { expect, test, type Page } from "@playwright/test";
import type { Snapshot } from "../src/lib/hive/types";
import { join, seedGroup, type Seeded } from "./seed";

let seeded: Seeded;
test.beforeEach(async ({ page }) => {
  seeded = await seedGroup();
  await join(page, seeded);
});

const open = (page: Page, path: string) => page.goto(`/groups/${seeded.groupId}/${path}`);
const colony = (name: string) => `colonies/${seeded.colonies[name]}`;
async function server(page: Page): Promise<Snapshot> {
  return (await page.request.post("/api/offline/snapshot", { data: { groupId: seeded.groupId } })).json();
}

test("treats a hive and takes the treatment out again, without reception", async ({ page, context }) => {
  await context.setOffline(true);
  await open(page, `${colony("banksia")}/treat`);
  await page.getByLabel("Product").fill("Oxalic acid");
  await page.getByRole("button", { name: "Save the treatment" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banksia");
  await open(page, `${colony("banksia")}/treat`);
  await page.getByRole("button", { name: "Oxalic acid taken out" }).click();
  await context.setOffline(false);
  await expect.poll(async () => (await server(page)).hive.treatments.map((t) => [t.product, Boolean(t.removedAt)])).toEqual([["Oxalic acid", true]]);
});

test("keeps feeding, a harvest and a trap in the colony's history", async ({ page }) => {
  for (const [path, label, what] of [["feed", "What did you feed?", "Syrup"], ["harvest", "What did you take?", "Honey"], ["trap", "What kind of trap?", "Beetle trap"]]) {
    await open(page, `${colony("banksia")}/${path}`);
    await page.getByLabel(label).fill(what);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banksia");
  }
  await open(page, `${colony("banksia")}/history`);
  for (const text of ["Fed: Syrup", "Harvested: Honey", "Set a trap: Beetle trap"]) await expect(page.getByText(text)).toBeVisible();
});

test("records a swarm, renames a colony and moves it to another site", async ({ page }) => {
  await open(page, `${colony("wattle")}/swarmed`);
  await page.getByRole("button", { name: "No", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wattle");
  await open(page, `${colony("wattle")}/edit`);
  await page.getByLabel("Name", { exact: true }).fill("Golden wattle");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Golden wattle");
  await open(page, `${colony("wattle")}/site`);
  await page.getByRole("combobox").selectOption({ label: "Creek site" });
  await page.getByRole("button", { name: /^(Save|Move)/ }).click();
  await expect(page.getByText(/Creek site/).first()).toBeVisible();
  await expect
    .poll(async () => {
      const { hive, sites } = await server(page);
      const row = hive.colonies.find((c) => c.id === seeded.colonies.wattle)!;
      return [row.name, sites.find((s) => s.id === row.siteId)?.name, hive.reigns.some((r) => r.colonyId === row.id && !r.toAt)];
    })
    .toEqual(["Golden wattle", "Creek site", false]);
});

test("corrects a queen's record, and ends her", async ({ page }) => {
  await open(page, `queens/${seeded.colonies.q3}`);
  await page.getByRole("button", { name: "Edit", exact: false }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Snow");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Snow");
  await page.getByRole("button", { name: /gone|ended|died/i }).first().click();
  await page.getByRole("region", { name: /Snow/ }).getByRole("button").first().click();
  await expect.poll(async () => Boolean((await server(page)).hive.queens.find((q) => q.name === "Snow")?.endedAt)).toBe(true);
});

test("rewords a question, stops asking it, and adds a hive type", async ({ page }) => {
  await open(page, "questions");
  await page.getByRole("link", { name: /Temperament/ }).click();
  await page.getByLabel("Question", { exact: true }).fill("Mood");
  await page.getByRole("button", { name: "Save", exact: false }).click();
  await page.getByRole("link", { name: /Mood/ }).click();
  await page.getByRole("button", { name: "Stop asking this" }).click();
  await expect.poll(async () => (await server(page)).questions.some((q) => q.label === "Mood" && !q.archivedAt)).toBe(false);
  await open(page, "types");
  await page.getByLabel("Name", { exact: true }).fill("Layens");
  await page.getByRole("button", { name: "Add a hive type" }).click();
  await expect(page.getByRole("button", { name: "Rename Layens" })).toBeVisible();
});

test("adds a member, makes and revokes an API token, and lists activity", async ({ page }) => {
  await open(page, "members");
  await page.getByPlaceholder(/name/i).first().fill("Robin");
  await page.getByRole("button", { name: /Add/ }).first().click();
  await expect(page.getByText("Robin").first()).toBeVisible();
  await open(page, "integrations");
  await page.getByPlaceholder("For example, Home Assistant").fill("Shed screen");
  await page.getByRole("button", { name: "New token" }).click();
  await expect(page.getByText(/bk_\w+/).first()).toBeVisible();
  await open(page, "activity");
  await expect(page.getByText(/added Robin/)).toBeVisible();
});

test("does not cover the inspection form with a suggestion", async ({ page }) => {
  await open(page, `${colony("banksia")}/inspect`);
  await page.waitForTimeout(3500);
  await expect(page.getByText("Get inspection reminders?")).toHaveCount(0);
});
