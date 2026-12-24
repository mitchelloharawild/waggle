import { expect, test, type Page } from "@playwright/test";
import type { Snapshot } from "../src/lib/hive/types";
import { join, seedGroup, type Seeded } from "./seed";

const open = (page: Page, seeded: Seeded, path: string) => page.goto(`/groups/${seeded.groupId}/${path}`);

/** The server's copy of the group. */
async function snapshot(page: Page, groupId: string): Promise<Snapshot> {
  const response = await page.request.post("/api/offline/snapshot", { data: { groupId } });
  return (await response.json()) as Snapshot;
}

/** The codes of the parts in a colony's hive, from the bottom up. */
function hiveOf(data: Snapshot, name: string) {
  const colony = data.hive.colonies.find((c) => c.name === name)!;
  return data.hive.placements
    .filter((p) => p.colonyId === colony?.id && !p.toAt)
    .sort((a, b) => a.position - b.position)
    .map((p) => data.hive.assets.find((a) => a.id === p.assetId)!.code);
}
const queenOf = (data: Snapshot, name: string) => {
  const colony = data.hive.colonies.find((c) => c.name === name)!;
  const reign = data.hive.reigns.find((r) => r.colonyId === colony.id && !r.toAt);
  return data.hive.queens.find((q) => q.id === reign?.queenId)?.name;
};

/** Wait for the message that a change is kept on the phone. */
const savedOffline = (page: Page) => expect(page.getByText("Saved on this phone.").first()).toBeVisible();

test.describe("without reception", () => {
  let seeded: Seeded;
  test.beforeEach(async ({ page, context }) => {
    seeded = await seedGroup();
    await join(page, seeded);
    await context.setOffline(true);
  });

  test("splits a colony that keeps its queen", async ({ page, context }) => {
    await open(page, seeded, `colonies/${seeded.colonies.banksia}/split`);
    await page.getByLabel("New colony's name").fill("Hakea");
    await page.getByRole("checkbox", { name: /Box 027/ }).check();
    await page.getByRole("button", { name: "Banksia" }).click();
    await expect(page.getByText("After the split")).toBeVisible();
    await page.getByRole("button", { name: "Split the colony" }).click();
    await savedOffline(page);
    await open(page, seeded, `colonies/${seeded.colonies.banksia}/change`);
    await expect(page.getByRole("figure")).toContainText("Box 014");
    await expect(page.getByRole("figure")).not.toContainText("Box 027");
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Hakea")).toEqual(["063", "027", "064"]);
    const data = await snapshot(page, seeded.groupId);
    expect(hiveOf(data, "Banksia")).toEqual(["018", "014", "041"]);
    expect([queenOf(data, "Banksia"), queenOf(data, "Hakea")]).toEqual(["Banksia 2025", undefined]);
  });

  test("splits a colony whose queen moves, into a box from storage", async ({ page, context }) => {
    await open(page, seeded, `colonies/${seeded.colonies.banksia}/split`);
    await page.getByLabel("New colony's name").fill("Hakea");
    await page.getByRole("button", { name: "Add box" }).click();
    await page.getByRole("button", { name: /Box 031/ }).click();
    await page.getByRole("button", { name: "Hakea", exact: true }).click();
    await page.getByRole("button", { name: "Split the colony" }).click();
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Hakea")).toEqual(["063", "031", "064"]);
    const data = await snapshot(page, seeded.groupId);
    expect([queenOf(data, "Banksia"), queenOf(data, "Hakea")]).toEqual([undefined, "Banksia 2025"]);
  });

  test("combines two colonies and keeps the chosen queen", async ({ page, context }) => {
    await open(page, seeded, `colonies/${seeded.colonies.grevillea}/combine`);
    await page.getByLabel("Which colony do they join?").selectOption("Banksia");
    await page.getByRole("button", { name: /Grevillea 2026, from Grevillea/ }).click();
    await expect(page.getByText("do not sit flush")).toBeVisible();
    await page.getByRole("button", { name: "Combine them" }).click();
    await savedOffline(page);
    await expect(page).toHaveURL(new RegExp(`/colonies/${seeded.colonies.banksia}$`));
    await context.setOffline(false);
    await expect.poll(async () => queenOf(await snapshot(page, seeded.groupId), "Banksia")).toBe("Grevillea 2026");
    const data = await snapshot(page, seeded.groupId);
    expect(hiveOf(data, "Banksia")).toEqual(["018", "014", "027", "009", "041"]);
    expect(data.hive.colonies.find((c) => c.name === "Grevillea")).toMatchObject({ endReason: "combined", combinedIntoId: seeded.colonies.banksia });
  });

  test("moves a nuc to an 8 frame deep", async ({ page, context }) => {
    await open(page, seeded, `colonies/${seeded.colonies.grevillea}/move`);
    for (const [kind, code] of [["base", "046"], ["box", "031"], ["lid", "044"]]) {
      await page.getByRole("button", { name: `Add ${kind}` }).click();
      await page.getByRole("button", { name: new RegExp(`${code}`) }).click();
    }
    await expect(page.getByText("✓ Base 046, Box 031, Lid 044 chosen")).toBeVisible();
    await page.getByRole("button", { name: "Move the bees" }).click();
    await savedOffline(page);
    // The new box now scans to the colony, still without reception.
    await page.goto(`/t/${seeded.tags["031"]}`);
    await expect(page).toHaveURL(new RegExp(`/colonies/${seeded.colonies.grevillea}`));
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Grevillea")).toEqual(["046", "031", "044"]);
    const data = await snapshot(page, seeded.groupId);
    expect(data.hive.assets.filter((a) => ["009", "010", "011"].includes(a.code)).map((a) => a.status)).toEqual(["storage", "storage", "storage"]);
    expect(queenOf(data, "Grevillea")).toBe("Grevillea 2026");
  });

  test("registers a box, then adds it to a hive from its own screen", async ({ page, context }) => {
    await open(page, seeded, "assets/new");
    await expect(page.getByLabel("Number", { exact: true })).toHaveValue("063");
    await page.getByRole("button", { name: "Save to storage" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Box 063");
    await page.getByRole("button", { name: "Add to a colony" }).click();
    await page.getByRole("link", { name: /Banksia/ }).click();
    await page.getByRole("button", { name: "Between Ideal 027 and Deep 014" }).click();
    await page.getByRole("button", { name: "Add it" }).click();
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Banksia")).toEqual(["018", "014", "063", "027", "041"]);
  });

  test("ends a colony and releases its boxes", async ({ page, context }) => {
    await open(page, seeded, `colonies/${seeded.colonies.waratah}/end`);
    await page.getByRole("button", { name: "Died" }).click();
    await page.getByRole("button", { name: "End Waratah" }).click();
    await savedOffline(page);
    await expect(page).toHaveURL(new RegExp(`/groups/${seeded.groupId}$`));
    await expect(page.getByText("Waratah")).toHaveCount(0);
    await context.setOffline(false);
    await expect.poll(async () => (await snapshot(page, seeded.groupId)).hive.colonies.find((c) => c.name === "Waratah")?.endReason).toBe("died");
    const data = await snapshot(page, seeded.groupId);
    expect(data.hive.assets.filter((a) => ["060", "061", "062"].includes(a.code)).map((a) => a.status)).toEqual(["cleaning", "cleaning", "cleaning"]);
  });

  test("takes out the box above the excluder and asks where it goes", async ({ page, context }) => {
    await open(page, seeded, `colonies/${seeded.colonies.banksia}/remove`);
    await page.getByRole("button", { name: /Box 027/ }).click();
    await expect(page.getByText("Where does the queen excluder go?")).toBeVisible();
    await page.getByRole("button", { name: "Between Deep 014 and Base 018" }).click();
    await page.getByRole("button", { name: "Take it out" }).click();
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Banksia")).toEqual(["018", "014", "041"]);
    const { hive } = await snapshot(page, seeded.groupId);
    const excluder = hive.excluders.find((e) => e.colonyId === seeded.colonies.banksia && !e.toAt)!;
    const above = hive.placements.find((p) => p.id === excluder.belowPlacementId)!;
    expect(hive.assets.find((a) => a.id === above.assetId)?.code).toBe("014");
  });
});

test("a queen reared from another colony's eggs is listed under that colony's queen", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await open(page, seeded, `colonies/${seeded.colonies.banksia}/requeen`);
  await page.getByRole("button", { name: "Reared from another colony's eggs or queen cell" }).click();
  await page.getByLabel("Whose eggs or queen cell?").selectOption("Wattle");
  await expect(page.getByLabel("Mother")).toHaveValue(seeded.colonies.qw);
  await page.getByLabel("Name", { exact: true }).fill("Wattle's daughter");
  await page.getByRole("button", { name: "Save the new queen" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await open(page, seeded, `queens/${seeded.colonies.qw}`);
  const line = page.getByRole("list").filter({ hasText: "Wattle's daughter" }).getByRole("listitem");
  await expect(line).toHaveText([/^Wattle 2025/, /^Wattle's daughter.*Banksia.*Still laying/]);
  await line.nth(1).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wattle's daughter");
  await expect(page.getByRole("listitem").first()).toContainText("Wattle 2025");
});

test("a new user gets from nothing to a first inspection", async ({ page }) => {
  await page.goto("/groups/create");
  await page.getByLabel("Group name").fill("New bees");
  await page.getByLabel("Your name").fill("Kim");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByLabel("Site name").fill("Garden");
  await page.getByRole("button", { name: "Next: your first colony" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Banksia");
  await expect(page.getByLabel("Site", { exact: true })).toHaveText(/Garden/);
  await page.getByRole("button", { name: /Langstroth\s*8 frame/ }).click();
  await expect(page.getByText("Box 002")).toBeVisible();
  await page.getByRole("button", { name: "Add the colony" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banksia is ready");
  await page.getByRole("link", { name: "Start the first inspection" }).click();
  await expect(page).toHaveURL(/\/colonies\/[^/]+\/inspect$/);
});

test("a part's screen shows where it has been, and records cleaning", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`/t/${seeded.tags["022"]}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Box 022");
  await expect(page.getByText(/Chalkbrood low in/)).toBeVisible();
  await expect(page.getByText(/Scorched \d/)).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Record cleaning" }).click();
  await page.getByRole("button", { name: "Scraped" }).click();
  await page.getByRole("button", { name: "Save the cleaning" }).click();
  await expect(page.getByText(/Scraped \d/)).toBeVisible();
  await page.getByRole("button", { name: "Retire", exact: true }).click();
  await expect(page.locator("header")).toContainText("Retired since");
  await page.getByRole("button", { name: "Back to storage" }).click();
  await expect(page.locator("header")).toContainText("In storage since");
});

test("a nuc is one part unless its lid comes off, also when split into", async ({ page }, info) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await open(page, seeded, "colonies/new");
  await page.getByLabel("Name", { exact: true }).fill("Corflute");
  await page.getByRole("button", { name: /^Nuc/ }).click();
  await expect(page.getByRole("button", { name: /^Leave out/ })).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("nuc-new.png"), fullPage: true });
  await page.getByRole("button", { name: "Add the colony" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Corflute");
  await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Corflute")).toHaveLength(1);
  await page.screenshot({ path: info.outputPath("nuc-colony.png"), fullPage: true });

  await open(page, seeded, `colonies/${seeded.colonies.banksia}/split`);
  await expect(page.getByRole("button", { name: /^Leave out/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Add box" }).click();
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByLabel("Hive type").selectOption({ label: "Nuc" });
  await page.getByRole("button", { name: "Use this part" }).click();
  await expect(page.getByRole("button", { name: /^Leave out/ })).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("nuc-split.png"), fullPage: true });
});

test("the hive picker draws every built-in type", async ({ page }, info) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await open(page, seeded, "colonies/new");
  const picker = page.getByRole("region", { name: "Choose a hive" });
  for (const name of ["Nuc", "Langstroth", "Flow", "Warré", "Top bar", "Long hive", "Sugarbag", "Custom"]) {
    await expect(picker.getByRole("button", { name: new RegExp(`^${name}`) }).first().locator("svg")).toBeVisible();
  }
  await picker.screenshot({ path: info.outputPath("hive-types.png") });
});

test("a change made in the inspection form can be undone, and is saved after the inspection", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  await open(page, seeded, `colonies/${seeded.colonies.banksia}/inspect`);
  await page.getByRole("button", { name: /Changes to the hive/ }).click();
  const recorded = page.getByRole("list", { name: "Changes in this inspection" });
  for (const code of ["033", "031"]) {
    await page.getByRole("button", { name: "Add box", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(code) }).click();
    await page.getByRole("region", { name: "Add box" }).getByRole("button", { name: "Add it" }).click();
    await expect(recorded).toContainText(code);
  }
  await recorded.getByRole("button", { name: /Undo.*031/ }).click();
  await expect(recorded).not.toContainText("031");
  await page.getByRole("button", { name: "Save inspection" }).click();
  await context.setOffline(false);
  await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Banksia")).toEqual(["018", "014", "027", "033", "041"]);
  const { inspections, hive } = await snapshot(page, seeded.groupId);
  expect(inspections[seeded.colonies.banksia]).toBeTruthy();
  expect(hive.placements.filter((p) => p.colonyId === seeded.colonies.banksia && hive.assets.find((a) => a.id === p.assetId)?.code === "031")).toEqual([]);
});
