import { expect, test, type Page } from "@playwright/test";
import { join, seedGroup } from "./seed";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const question = (page: Page) => page.getByRole("alertdialog");
const answer = (page: Page, name: string) => question(page).getByRole("button", { name }).click();
const name = (page: Page) => page.getByLabel("Name", { exact: true });

/** Open Banksia's record from the list of colonies, so there are screens to go back to. */
async function editBanksia(page: Page) {
  await join(page, await seedGroup());
  await page.getByRole("listitem").getByRole("link", { name: "Banksia" }).first().click();
  await expect(heading(page)).toHaveText("Banksia");
  await page.getByRole("link", { name: "Edit hive" }).click();
  await expect(heading(page)).toHaveText("Edit hive");
}

test("asks to save a hive when its page is left by a link", async ({ page }) => {
  await editBanksia(page);
  await name(page).fill("Hakea");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(question(page)).toContainText("Save your changes?");
  await page.screenshot({ path: "test-results/screens/unsaved.png" });
  await answer(page, "Keep editing");
  await expect(question(page)).toHaveCount(0);
  await expect(name(page)).toHaveValue("Hakea");
  await page.getByRole("link", { name: "Cancel" }).click();
  await answer(page, "Save changes");
  await expect(heading(page)).toHaveText("Hakea");
});

test("asks when the back button is pressed, and goes back as far once answered", async ({ page }) => {
  await editBanksia(page);
  const edit = page.url();
  await name(page).fill("Hakea");
  await page.evaluate(() => history.back());
  await expect(question(page)).toBeVisible();
  expect(page.url()).toBe(edit);
  await answer(page, "Keep editing");
  await expect(name(page)).toHaveValue("Hakea");

  await page.evaluate(() => history.go(-2));
  await expect(question(page)).toBeVisible();
  await answer(page, "Leave without saving");
  await expect(heading(page)).toHaveText("Demo bees");
  await page.evaluate(() => history.forward());
  await expect(heading(page)).toHaveText("Banksia");
  await page.evaluate(() => history.forward());
  await expect(name(page)).toHaveValue("Banksia");

  // Reloading keeps the place in line.
  await page.reload();
  await name(page).fill("Hakea");
  await page.evaluate(() => history.back());
  await answer(page, "Save changes");
  await expect(heading(page)).toHaveText("Hakea");
});

test("does not ask when nothing changed, and offers no saving when it cannot be saved", async ({ page }) => {
  await editBanksia(page);
  await name(page).fill("Hakea");
  await name(page).fill("Banksia");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(heading(page)).toHaveText("Banksia");
  await page.getByRole("link", { name: "Edit hive" }).click();
  await name(page).fill("");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(question(page)).toContainText("cannot be saved yet");
  await expect(question(page).getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await answer(page, "Leave without saving");
  await expect(heading(page)).toHaveText("Banksia");
});

test("saving a hive with its own button asks nothing, and closing the page does", async ({ page }) => {
  await editBanksia(page);
  await name(page).fill("Hakea");
  const asked = page.waitForEvent("dialog");
  const reloaded = page.reload();
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.accept();
  await reloaded;
  await name(page).fill("Hakea");
  await page.getByRole("button", { name: "Save", exact: false }).last().click();
  await expect(heading(page)).toHaveText("Hakea");
  await expect(question(page)).toHaveCount(0);
});

test("asks in the settings, and saves there before moving on", async ({ page }) => {
  await join(page, await seedGroup());
  await page.getByRole("link", { name: "Settings" }).click();
  const row = page.getByRole("link", { name: /^Name and labels/ });
  await row.click();
  await page.getByLabel("Name", { exact: true }).fill("Our bees");
  await page.getByRole("link", { name: "Settings" }).click();
  await answer(page, "Save changes");
  await expect(heading(page)).toHaveText("Settings");
  await row.click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Our bees");
});

test("asks before a queen being edited is closed", async ({ page }) => {
  await join(page, await seedGroup());
  await page.getByRole("listitem").getByRole("link", { name: "Banksia" }).first().click();
  await page.getByRole("link", { name: /^Banksia 2025/ }).click();
  await page.getByRole("button", { name: "Edit", exact: false }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Queenie");
  await page.getByRole("button", { name: "Cancel" }).click();
  await answer(page, "Save changes");
  await expect(heading(page)).toHaveText("Queenie");
});
