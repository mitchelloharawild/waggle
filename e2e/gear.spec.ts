import { expect, test, type Page } from "@playwright/test";
import type { Snapshot } from "../src/lib/hive/types";
import { join, openChange, saveInspection, seedGroup, type Seeded } from "./seed";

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
    await openChange(page, seeded, "banksia", "split");
    await page.getByLabel("New colony's name").fill("Hakea");
    await page.getByRole("checkbox", { name: /Box 027/ }).check();
    await page.getByRole("button", { name: "Banksia" }).click();
    await expect(page.getByText("After the split")).toBeVisible();
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
    await savedOffline(page);
    await open(page, seeded, `colonies/${seeded.colonies.banksia}/edit`);
    await expect(page.getByRole("button", { name: "Box 014" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Box 027" })).toHaveCount(0);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Hakea")).toEqual(["063", "027", "064"]);
    const data = await snapshot(page, seeded.groupId);
    expect(hiveOf(data, "Banksia")).toEqual(["018", "014", "041"]);
    expect([queenOf(data, "Banksia"), queenOf(data, "Hakea")]).toEqual(["Banksia 2025", undefined]);
  });

  test("splits a colony whose queen moves, into a box from storage", async ({ page, context }) => {
    await openChange(page, seeded, "banksia", "split");
    await page.getByLabel("New colony's name").fill("Hakea");
    await page.getByRole("button", { name: "Add box" }).click();
    await page.getByRole("button", { name: /Box 031/ }).click();
    await page.getByRole("button", { name: "Hakea", exact: true }).click();
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Hakea")).toEqual(["063", "031", "064"]);
    const data = await snapshot(page, seeded.groupId);
    expect([queenOf(data, "Banksia"), queenOf(data, "Hakea")]).toEqual([undefined, "Banksia 2025"]);
  });

  test("combines two colonies and keeps the chosen queen", async ({ page, context }) => {
    await openChange(page, seeded, "grevillea", "combine");
    await page.getByLabel("Which colony do they join?").selectOption("Banksia");
    await page.getByRole("button", { name: /Grevillea 2026, from Grevillea/ }).click();
    await expect(page.getByText("do not sit flush")).toBeVisible();
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => queenOf(await snapshot(page, seeded.groupId), "Banksia")).toBe("Grevillea 2026");
    const data = await snapshot(page, seeded.groupId);
    expect(hiveOf(data, "Banksia")).toEqual(["018", "014", "027", "009", "041"]);
    expect(data.hive.colonies.find((c) => c.name === "Grevillea")).toMatchObject({ endReason: "combined", combinedIntoId: seeded.colonies.banksia });
  });

  test("moves a nuc to an 8 frame deep", async ({ page, context }) => {
    await openChange(page, seeded, "grevillea", "boxes");
    await page.getByRole("button", { name: "Move the bees to a new hive" }).click();
    for (const [kind, code] of [["base", "046"], ["box", "031"], ["lid", "044"]]) {
      await page.getByRole("button", { name: `Add ${kind}` }).click();
      await page.getByRole("button", { name: new RegExp(`${code}`) }).click();
    }
    await expect(page.getByText("✓ Base 046, Box 031, Lid 044 chosen")).toBeVisible();
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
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
    await expect(page.getByRole("button", { name: "Box 063" })).toBeVisible();
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Banksia")).toEqual(["018", "014", "027", "063", "041"]);
  });

  test("ends a colony and releases its boxes", async ({ page, context }) => {
    await openChange(page, seeded, "waratah", "end");
    await page.getByRole("button", { name: "Died" }).click();
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
    await savedOffline(page);
    await open(page, seeded, "");
    await expect(page.getByRole("listitem").getByRole("link", { name: /Banksia/ })).toBeVisible();
    await expect(page.getByText("Waratah")).toHaveCount(0);
    await context.setOffline(false);
    await expect.poll(async () => (await snapshot(page, seeded.groupId)).hive.colonies.find((c) => c.name === "Waratah")?.endReason).toBe("died");
    const data = await snapshot(page, seeded.groupId);
    expect(data.hive.assets.filter((a) => ["060", "061", "062"].includes(a.code)).map((a) => a.status)).toEqual(["cleaning", "cleaning", "cleaning"]);
  });

  test("sells a colony only with the new beekeeper's registration number", async ({ page, context }, info) => {
    await openChange(page, seeded, "waratah", "end");
    await page.getByRole("button", { name: "Sold" }).click();
    const end = page.getByRole("button", { name: "Add to inspection" });
    await expect(end).toBeDisabled();
    await page.getByLabel("New beekeeper's registration number").fill("V1234");
    await expect(page.getByRole("button", { name: "Went along" })).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: info.outputPath("sold.png"), fullPage: true });
    await end.click();
    await saveInspection(page);
    const saved = page.getByRole("main");
    await expect(saved).toContainText("New beekeeper's registration: V1234");
    await expect(saved).not.toContainText("Next inspection");
    await open(page, seeded, `colonies/${seeded.colonies.waratah}`);
    await expect(page.getByText("New beekeeper's registration: V1234")).toBeVisible();
    await open(page, seeded, `colonies/${seeded.colonies.waratah}/history`);
    await expect(page.getByText("Sold, to beekeeper V1234")).toBeVisible();
    await context.setOffline(false);
    await expect.poll(async () => (await snapshot(page, seeded.groupId)).hive.colonies.find((c) => c.name === "Waratah")).toMatchObject({ endReason: "sold", newKeeperRegistration: "V1234" });
  });

  test("takes out the box above the excluder, which goes too", async ({ page, context }, info) => {
    await openChange(page, seeded, "banksia", "boxes");
    await page.getByRole("button", { name: "Box 027" }).click();
    await page.getByRole("button", { name: "Cleaning" }).click();
    await page.screenshot({ path: info.outputPath("change-boxes.png"), fullPage: true });
    await page.getByRole("button", { name: "Take out Box 027" }).click();
    await expect(page.getByRole("button", { name: "Queen excluder" })).toHaveCount(0);
    await page.getByRole("button", { name: "Add to inspection" }).click();
    await saveInspection(page);
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Banksia")).toEqual(["018", "014", "041"]);
    const { hive } = await snapshot(page, seeded.groupId);
    expect(hive.excluders.filter((e) => e.colonyId === seeded.colonies.banksia && !e.toAt)).toEqual([]);
    expect(hive.assets.find((a) => a.code === "027")?.status).toBe("cleaning");
  });

  test("edits a hive by holding and dragging, and leaves the page in place", async ({ page, context }, info) => {
    await open(page, seeded, `colonies/${seeded.colonies.banksia}/edit`);
    const box = (name: string) => page.getByRole("button", { name, exact: true });
    await page.screenshot({ path: info.outputPath("edit-hive.png"), fullPage: true });
    const middle = async (name: string) => {
      const at = (await box(name).boundingBox())!;
      return { x: Math.round(at.x + at.width / 2), y: Math.round(at.y + at.height / 2) };
    };
    const touch = await context.newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const from = await middle("Box 014");
    const to = await middle("Box 027");
    await send("touchStart", [from]);
    await page.waitForTimeout(400);
    for (let i = 1; i <= 10; i++) await send("touchMove", [{ x: from.x, y: from.y + ((to.y - from.y) * i) / 10 }]);
    await page.screenshot({ path: info.outputPath("dragging.png"), fullPage: true });
    await send("touchEnd", []);
    expect((await middle("Box 014")).y).toBeLessThan((await middle("Box 027")).y);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Keys do the same.
    await box("Box 014").press("ArrowDown");
    await expect(box("Box 014")).toBeFocused();
    expect((await middle("Box 014")).y).toBeGreaterThan((await middle("Box 027")).y);
    await box("Box 014").press("ArrowUp");
    await box("Box 027").click();
    await page.getByLabel("Number", { exact: true }).fill("127");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await savedOffline(page);
    await context.setOffline(false);
    await expect.poll(async () => hiveOf(await snapshot(page, seeded.groupId), "Banksia")).toEqual(["018", "127", "014", "041"]);
    const { hive } = await snapshot(page, seeded.groupId);
    const excluder = hive.excluders.find((e) => e.colonyId === seeded.colonies.banksia && !e.toAt)!;
    expect(hive.assets.find((a) => a.id === hive.placements.find((p) => p.id === excluder.belowPlacementId)?.assetId)?.code).toBe("014");
  });
});

test("a queen reared from another colony's eggs is listed under that colony's queen", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await openChange(page, seeded, "banksia", "requeen");
  await page.getByRole("button", { name: "Reared from another colony's eggs or queen cell" }).click();
  await page.getByLabel("Whose eggs or queen cell?").selectOption("Wattle");
  await expect(page.getByLabel("Mother")).toHaveValue(seeded.colonies.qw);
  await page.getByLabel("Name", { exact: true }).fill("Wattle's daughter");
  await page.getByRole("button", { name: "Add to inspection" }).click();
  await saveInspection(page);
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

  await openChange(page, seeded, "banksia", "split");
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
  for (const name of ["Nuc", "Mating nuc", "Langstroth", "Flow", "Warré", "Top bar", "Long hive", "Sugarbag", "Custom"]) {
    await expect(picker.getByRole("button", { name: new RegExp(`^${name}`) }).first().locator("svg")).toBeVisible();
  }
  await picker.screenshot({ path: info.outputPath("hive-types.png") });
});

test("a change made in the inspection form can be undone, and is saved after the inspection", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  await open(page, seeded, `colonies/${seeded.colonies.banksia}/inspect`);
  const recorded = page.getByRole("list", { name: "Changes in this inspection" });
  for (const code of ["033", "031"]) {
    await page.getByRole("button", { name: "Change boxes" }).click();
    await page.getByRole("button", { name: "Add box", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(code) }).click();
    await page.getByRole("button", { name: "Add to inspection" }).click();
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
