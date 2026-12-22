import { expect, test } from "@playwright/test";
import { decode } from "./decode";

/** Uses only the screens, so it also runs against a server with an empty database. */
test("from nothing to a printed tag, a scan and an inspection", async ({ page, baseURL }) => {
  const heading = page.getByRole("heading", { level: 1 });
  await page.goto("/groups/create");
  await page.getByLabel("Group name").fill("New bees");
  await page.getByLabel("Your name").fill("Kim");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByLabel("Site name").fill("Garden");
  await page.getByRole("button", { name: "Next: your first colony" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Banksia");
  await page.getByRole("button", { name: /Langstroth\s*8 frame/ }).click();
  await page.getByRole("button", { name: "Add the colony" }).click();
  await expect(heading).toHaveText("Banksia is ready");

  await page.getByRole("link", { name: "Print or write tags" }).click();
  await page.getByRole("link", { name: "Print labels" }).click();
  await page.getByRole("button", { name: "Choose all" }).click();
  await page.getByRole("button", { name: /^Make \d+ labels$/ }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.emulateMedia({ media: "print" });
  const address = (await decode(page, await page.locator("[data-labels] [data-label]").first().screenshot()))!;
  expect(address.startsWith(`${baseURL}/t/`)).toBe(true);

  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(address);
  await expect(heading).toHaveText("Banksia");
  await page.getByRole("link", { name: "Start inspection" }).click();
  await page.getByRole("group", { name: "Eggs and larvae", exact: true }).getByRole("button", { name: "Yes" }).click();
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(heading).toHaveText("Banksia inspected");
  await expect(page.getByText("Saved and uploaded.")).toBeVisible();
});
