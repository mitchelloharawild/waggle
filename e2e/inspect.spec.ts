import { expect, test, type Page } from "@playwright/test";
import { fromLocalInput, localDay } from "../src/lib/time";
import { join, seedGroup, type Seeded } from "./seed";

const colonyPath = (seeded: Seeded, name: string) => `/groups/${seeded.groupId}/colonies/${seeded.colonies[name]}`;
const row = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const section = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`), expanded: false });

/** Today in Melbourne, at an hour. */
const atHour = (hour: number) => fromLocalInput(`${localDay(new Date(), "Australia/Melbourne")}T${String(hour).padStart(2, "0")}:00`, "Australia/Melbourne")!;

interface Saved {
  inspectedAt: string;
  answers: { label: string; value: unknown; origin: string; observedAt: string | null }[];
  events: { type: string }[];
}

/** The inspection on screen, as the server stored it. */
async function onServer(page: Page, seeded: Seeded): Promise<Saved> {
  const inspectionId = /inspections\/([^/?]+)/.exec(page.url())![1];
  const input = encodeURIComponent(JSON.stringify({ json: { groupId: seeded.groupId, inspectionId } }));
  const response = await page.request.get(`/api/trpc/inspections.get?input=${input}`);
  expect(response.status()).toBe(200);
  return (await response.json()).result.data.json;
}

test("the colony screen shows what to check, and no empty sensor areas", async ({ page }, info) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.clock.setFixedTime(atHour(9));
  await page.goto(`/t/${seeded.tags["014"]}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banksia");
  await expect(page.getByText("Scanned Deep 014")).toBeVisible();
  const check = page.getByRole("region", { name: "Check today" });
  await expect(check).toContainText("Small hive beetle: medium");
  await expect(check).toContainText("Up from low. First seen");
  await expect(check).toContainText("Varroa test 8 days overdue");
  await expect(page.getByRole("region", { name: "Your note" })).toContainText("Bring a beetle trap for the top box");
  await expect(page.getByText("Good day to inspect")).toBeVisible();
  await expect(page.getByText("9:00 to 19:00, 24 °C")).toBeVisible();
  // It is the test that is overdue, not the inspection.
  await expect(page.getByText(/Inspection .* overdue/)).toHaveCount(0);
  const sensors = page.getByRole("region", { name: "Sensors" });
  await expect(sensors).toContainText("41.2 kg");
  await expect(sensors).toContainText("61%");
  // The graph of a value opens above it and leaves it where it was.
  await expect(page.getByRole("figure")).toHaveCount(0);
  const weight = sensors.getByRole("button", { name: /41.2 kg/ });
  await weight.scrollIntoViewIfNeeded();
  const before = (await weight.boundingBox())!.y;
  await weight.click();
  await expect(page.getByRole("figure")).toContainText("Up 3.4 kg since the last inspection");
  expect(Math.abs((await weight.boundingBox())!.y - before)).toBeLessThan(2);
  await sensors.getByRole("button", { name: /61%/ }).click();
  await expect(page.getByRole("figure")).toHaveCount(1);
  await expect(page.getByRole("figure")).toContainText("Humidity");
  await sensors.getByRole("button", { name: /61%/ }).click();
  await expect(page.getByRole("figure")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("colony.png"), fullPage: true });
  await expect(page.getByRole("link", { name: "Edit hive" })).toHaveAttribute("href", `${colonyPath(seeded, "banksia")}/edit`);

  // In the evening the next good day is another one.
  await page.clock.setFixedTime(atHour(20));
  await page.reload();
  await expect(page.getByText("Next good day: tomorrow")).toBeVisible();
  await expect(page.getByText("Good day to inspect")).toHaveCount(0);

  await page.goto(colonyPath(seeded, "wattle"));
  await expect(sensors).toContainText("34.9 °C");
  await expect(sensors.getByRole("listitem")).toHaveCount(1);
  await page.goto(colonyPath(seeded, "grevillea"));
  await expect(page.getByText("Room to grow: crowded")).toBeVisible();
  await expect(sensors).toHaveCount(0);
});

test("only the quick checklist is open, and a routine visit saves from it", async ({ page }, info) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(colonyPath(seeded, "banksia"));
  await page.getByRole("link", { name: "Start inspection" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Inspect Banksia");
  await expect(page.getByRole("region", { name: "Quick checklist" })).toBeVisible();
  for (const name of ["Pests and diseases", "Brood and food", "Queen and genetics"]) await expect(section(page, name)).toBeVisible();
  await page.screenshot({ path: info.outputPath("inspect.png"), fullPage: true });
  const done = page.getByRole("region", { name: "What you did" });
  for (const name of ["Change boxes", "Treat or trap", "Feed", "Harvest"]) await expect(done.getByRole("button", { name })).toBeVisible();
  await expect(done.getByRole("button", { name: "Colony ended" })).toHaveCount(0);
  await done.getByRole("button", { name: /Queen or colony change/ }).click();
  for (const name of ["New queen", "Swarmed", "Split", "Combine", "Colony ended"]) await expect(done.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("group")).toHaveCount(4);
  await expect(section(page, "Pests and diseases")).toContainText("Small hive beetle medium. Varroa test overdue. Ants low.");

  // Every answer fits on one line, so the buttons keep their height.
  for (const button of await page.getByRole("group").getByRole("button").all()) {
    expect(await button.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length; })).toBe(1);
  }

  await row(page, "Eggs and larvae").getByRole("button", { name: "Yes" }).click();
  await row(page, "Queen cells").getByRole("button", { name: "None" }).click();
  await row(page, "Honey").getByRole("button", { name: "Medium, last time" }).click();
  await expect(row(page, "Honey")).toContainText("✓ Checked");
  await page.getByLabel("Note for next time").last().fill("Check the lid");
  await page.getByRole("button", { name: "Save inspection" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banksia saved");
  await expect(page.getByText("Uploaded.")).toBeVisible();
  await expect(page.getByText("Uploaded. 3 of 4 checked.")).toBeVisible();
  const left = page.getByRole("region", { name: "Still to inspect" });
  await expect(left).toContainText("Home site, 2 of 3 done");
  await expect(left.getByRole("link")).toHaveCount(1);
  await expect(left.getByRole("link", { name: /Sugarbag|Waratah|Grevillea/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Scan next colony" })).toBeInViewport();
  // The test is still overdue, so its past date is not shown as the next one.
  await expect(page.locator("dl > div").filter({ hasText: "Next inspection" })).toContainText("Now, for the varroa test");

  // The flagged pest was never touched, so it is carried and stays open.
  const saved = await onServer(page, seeded);
  const answer = (label: string) => saved.answers.find((a) => a.label === label);
  expect(answer("Small hive beetle")).toMatchObject({ value: "medium", origin: "carried", observedAt: expect.any(String) });
  expect(answer("Honey")).toMatchObject({ value: "medium", origin: "observed" });
  expect(answer("Room to grow")).toMatchObject({ value: "filling", origin: "carried" });
  expect(answer("Wax moth")).toMatchObject({ value: "none", origin: "default" });
  expect(answer("Varroa")).toMatchObject({ value: null, origin: "unchecked" });
  await page.goto(colonyPath(seeded, "banksia"));
  const check = page.getByRole("region", { name: "Check today" });
  await expect(check).toContainText("Small hive beetle: medium");
  // The note of the visit before was not ticked off, so both show.
  const notes = page.getByRole("region", { name: "Your notes" });
  await expect(notes).toContainText("Bring a beetle trap for the top box");
  await expect(notes).toContainText("Check the lid");
});

test("answers what to check from the top of the form, and ticks off the note", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  const check = page.getByRole("region", { name: "Check today" });
  await check.getByRole("button", { name: /^Answer: Varroa test/ }).click();
  await expect(page.getByRole("button", { name: "Wash", exact: true })).toBeInViewport();
  await check.getByRole("button", { name: "Answer: Small hive beetle: medium" }).click();
  await expect(row(page, "Small hive beetle")).toBeInViewport();
  await row(page, "Small hive beetle").getByRole("button", { name: "None" }).click();
  await expect(check).toContainText("✓ Answered");
  await page.getByRole("button", { name: "Done: Bring a beetle trap for the top box" }).click();
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(page.getByText("Uploaded.")).toBeVisible();
  await page.goto(colonyPath(seeded, "banksia"));
  await expect(check).not.toContainText("Small hive beetle");
  await expect(page.getByText("Bring a beetle trap")).toHaveCount(0);
});

test("counts what was checked, and asks before saving nothing", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  const save = page.getByRole("button", { name: "Save inspection" });
  await expect(save).toBeInViewport();
  await expect(page.getByText("0 of 4 checked")).toBeVisible();
  await save.click();
  const ask = page.getByRole("alertdialog", { name: "Nothing is checked yet" });
  await ask.getByRole("button", { name: "Go back" }).click();
  await row(page, "Honey").getByRole("button", { name: "Medium, last time" }).click();
  await expect(page.getByText("1 of 4 checked")).toBeVisible();
  await row(page, "Honey").getByRole("button", { name: "Medium", exact: true }).click();
  await expect(page.getByText("0 of 4 checked")).toBeVisible();
  await save.click();
  await ask.getByRole("button", { name: "Save anyway" }).click();
  await expect(page).toHaveURL(/saved=1$/);
});

test("lists the pests found last time and keeps the others behind the button", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  await section(page, "Pests and diseases").click();
  await expect(row(page, "Small hive beetle").getByRole("button", { name: "Medium, last time" })).toBeVisible();
  await expect(row(page, "Ants").getByRole("button", { name: "Low, last time" })).toBeVisible();
  await expect(page.getByText("Test 8 days overdue", { exact: true })).toBeVisible();
  await expect(row(page, "Wax moth")).toHaveCount(0);
  const more = page.getByRole("button", { name: /Found something else/ });
  await expect(more).toContainText("10 more");
  await more.click();
  await expect(row(page, "Wax moth")).toBeVisible();
  await expect(row(page, "Braula fly")).toBeVisible();

  await row(page, "American foulbrood").getByRole("button", { name: "Suspect" }).click();
  await expect(page.getByText("Contact your state apiary authority about this.")).toBeVisible();

  // A test needs its count, and then offers what else a wash finds.
  await page.getByRole("button", { name: "Wash", exact: true }).click();
  await expect(page.getByText("Without a count, the test is not saved.")).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "More: Mites counted" }).click();
  await expect(page.getByText("1 mite per 100 bees")).toBeVisible();
  await expect(row(page, "Tropilaelaps")).toBeVisible();

  // Nothing was found in this one and its test is recent, so the full list shows at once.
  await page.goto(`${colonyPath(seeded, "waratah")}/inspect`);
  await section(page, "Pests and diseases").click();
  await expect(row(page, "Wax moth")).toBeVisible();
  await expect(page.getByRole("button", { name: /Found something else/ })).toHaveCount(0);
});

test("a draft survives a reload, saves out of reception with the time of the visit, and is then gone", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  const visit = new Date();
  await page.clock.install({ time: visit });
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  await context.setOffline(true);
  await row(page, "Room to grow").getByRole("button", { name: "Crowded" }).click();
  await page.getByLabel("Note for next time").last().fill("Bring a box");
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await page.clock.fastForward("02:00:00");
  await page.reload();
  await expect(row(page, "Room to grow").getByRole("button", { name: "Crowded", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Note for next time").last()).toHaveValue("Bring a box");
  await page.goto(colonyPath(seeded, "banksia"));
  await page.getByRole("link", { name: "Continue inspection" }).click();
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(page.getByText("Saved on this phone. It will upload when you have reception.")).toBeVisible();
  await expect(page.getByText("Filling to crowded")).toBeVisible();
  const savedAt = page.url();

  await page.goto(`${colonyPath(seeded, "banksia")}/history`);
  await expect(page.getByText("Room to grow crowded.")).toBeVisible();
  await expect(page.getByText("Older records need reception.")).toBeVisible();
  await page.goto(colonyPath(seeded, "banksia"));
  await expect(page.getByRole("link", { name: "Start inspection" })).toBeVisible();

  await context.setOffline(false);
  await page.goto(savedAt);
  await expect(page.getByText("Uploaded.")).toBeVisible();
  const { inspectedAt } = await onServer(page, seeded);
  expect(Math.abs(Date.parse(inspectedAt) - visit.getTime())).toBeLessThan(5 * 60_000);
});

test("an edit keeps the original wording, and history reaches back to the start", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`${colonyPath(seeded, "banksia")}/history`);
  await expect(page.getByText("Colony started")).toBeVisible();
  await expect(page.getByText("Changed Deep 007 for Deep 014")).toBeVisible();
  await section(page, "Trends").click();
  await expect(page.getByRole("figure").filter({ hasText: "Frames of brood" })).toBeVisible();

  // The questions are renamed after the inspection was made.
  await page.route("**/api/offline/snapshot", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const q of body.questions) if (q.key === "honey") Object.assign(q, { label: "Stores", options: q.options.map((o: object) => ({ ...o, label: "New" })) });
    await route.fulfill({ response, json: body });
  });
  await page.goto(colonyPath(seeded, "banksia"));
  await page.getByRole("link", { name: "Details" }).click();
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(row(page, "Honey").getByRole("button", { name: "Medium", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Stores")).toHaveCount(0);
  await row(page, "Honey").getByRole("button", { name: "Full" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banksia inspection");
  await expect(page.locator("dl > div").filter({ hasText: "Honey" })).toContainText("Full");
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  await expect(row(page, "Stores")).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("changes chosen in the form are kept in the draft and saved with the inspection", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  await row(page, "Honey").getByRole("button", { name: "Low" }).click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  // Put a change in the stored draft, as the card "What you did" does.
  await page.evaluate(
    (colonyId) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("beekeep");
        open.onsuccess = () => {
          const tx = open.result.transaction(["drafts", "snapshots"], "readwrite");
          const snapshots = tx.objectStore("snapshots").getAll();
          const drafts = tx.objectStore("drafts").getAll();
          drafts.onsuccess = () => {
            const [draft] = drafts.result;
            const asset = snapshots.result[0].hive.assets.find((a: { code: string }) => a.code === "033");
            const { startedAt, inspectionId } = draft.data;
            draft.data.events = [{ clientId: "e2e-box-added-" + inspectionId, type: "box.added", at: startedAt, colonyId, inspectionId, data: { part: { assetId: asset.id } } }];
            tx.objectStore("drafts").put(draft);
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    seeded.colonies.banksia,
  );
  await page.reload();
  await expect(page.getByRole("list", { name: "Changes in this inspection" })).toContainText("Added Ideal 033");
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(page.locator("dl > div").filter({ hasText: "Added" })).toContainText("Ideal 033");
  await expect(page.getByText("Uploaded.")).toBeVisible();
  expect((await onServer(page, seeded)).events).toMatchObject([{ type: "box.added" }]);
  await page.goto(page.url().split("?")[0]);
  await expect(page.getByText("Added Ideal 033")).toBeVisible();
  // The history keeps the change under its inspection.
  await page.goto(`${colonyPath(seeded, "banksia")}/history`);
  const visit = page.locator("li li", { has: page.getByRole("link", { name: /^Inspection/ }) }).first();
  await expect(visit).toContainText("Added Ideal 033");
});
