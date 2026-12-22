import { expect, test } from "@playwright/test";
import { join, seedGroup } from "./seed";

test("a queen reared after a split keeps her mother when the first colony ends, also without reception", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  const base = `/groups/${seeded.groupId}`;
  const heading = page.getByRole("heading", { level: 1 });

  await page.goto(`${base}/colonies/${seeded.colonies.banksia}/split`);
  await page.getByLabel("New colony's name").fill("Hakea");
  await page.getByRole("checkbox", { name: /Box 027/ }).check();
  await page.getByRole("button", { name: "Banksia" }).click();
  await page.getByRole("button", { name: "Split the colony" }).click();
  // The screen moves on once the split is stored on the phone.
  await expect(page).not.toHaveURL(/\/split$/);

  await page.goto(base);
  await page.getByRole("link", { name: /Hakea/ }).click();
  await expect(heading).toHaveText("Hakea");
  const hakea = new URL(page.url()).pathname;
  await page.goto(`${hakea}/requeen`);
  await page.getByRole("button", { name: "Reared here" }).click();
  await expect(page.getByLabel("Mother")).toHaveValue(seeded.colonies.q2);
  await page.getByLabel("Name", { exact: true }).fill("Hakea's own");
  await page.getByRole("button", { name: "Save the new queen" }).click();
  await expect(heading).toHaveText("Hakea");

  await page.goto(`${base}/colonies/${seeded.colonies.banksia}/end`);
  await page.getByRole("button", { name: "Died" }).click();
  await page.getByRole("button", { name: "End Banksia" }).click();
  await expect(page).toHaveURL(new RegExp(`${base}$`));
  await expect(page.getByRole("link", { name: /Banksia/ })).toHaveCount(0);

  await context.setOffline(true);
  await page.goto(`${base}/queens`);
  await page.getByRole("link", { name: /Hakea's own/ }).click();
  await expect(heading).toHaveText("Hakea's own");
  const line = page.getByRole("list").first().getByRole("listitem");
  await expect(line.nth(0)).toContainText("Acacia 2024");
  await expect(line.nth(1)).toContainText("Banksia 2025");
  await expect(line.filter({ hasText: "Hakea's own" })).toBeVisible();
});
