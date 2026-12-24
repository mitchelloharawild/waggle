import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import QRCode from "qrcode";
import { writeFile } from "node:fs/promises";
import { decode } from "./decode";
import { fakePrinter, printedLabels, setPrinter } from "./printer";
import { join, saveInspection, seedGroup, type Seeded } from "./seed";

const DAY = 86_400_000;
const colonyPath = (seeded: Seeded, name: string) => `/groups/${seeded.groupId}/colonies/${seeded.colonies[name]}`;
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const row = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

/** Rows of one of the phone's stores. */
const stored = (page: Page, store: "queue" | "snapshots" | "drafts") =>
  page.evaluate(
    (name) =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open("beekeep");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction(name).objectStore(name).getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result);
          };
        };
      }),
    store,
  ) as Promise<never[]>;

/** Put a hive event in the phone's queue, as a screen does. */
const queueEvent = (page: Page, seeded: Seeded, input: object) =>
  page.evaluate(
    ({ groupId, memberId, input }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("beekeep");
        open.onsuccess = () => {
          const tx = open.result.transaction("queue", "readwrite");
          const item = { kind: "event", groupId, actor: { memberId }, input };
          tx.objectStore("queue").add({ groupId, clientId: (input as { clientId: string }).clientId, item, queuedAt: new Date().toISOString(), sentAt: null, refused: null });
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    { groupId: seeded.groupId, memberId: seeded.memberId, input },
  );

interface Hive {
  assets: { id: string; code: string }[];
  tags: { id: string; token: string; assetId: string | null; revokedAt: string | null }[];
  placements: { assetId: string; colonyId: string; toAt: string | null }[];
}

/** What the server holds now. */
async function onServer(request: APIRequestContext, seeded: Seeded): Promise<{ hive: Hive; notices: unknown[] }> {
  const response = await request.post("/api/offline/snapshot", { data: { groupId: seeded.groupId } });
  expect(response.status()).toBe(200);
  return response.json();
}

/** The inspections of a colony on the server. */
async function inspections(request: APIRequestContext, seeded: Seeded, colony: string) {
  const input = encodeURIComponent(JSON.stringify({ json: { groupId: seeded.groupId, colonyId: seeded.colonies[colony], limit: 50 } }));
  const response = await request.get(`/api/trpc/inspections.history?input=${input}`);
  expect(response.status()).toBe(200);
  const { items } = (await response.json()).result.data.json as { items: { kind: string; id: string; inspectedAt: string }[] };
  return items.filter((i) => i.kind === "inspection");
}

/** Send events as another phone does. */
async function fromAnotherPhone(request: APIRequestContext, seeded: Seeded, input: object) {
  const response = await request.post("/api/offline/replay", { data: { items: [{ kind: "event", groupId: seeded.groupId, actor: {}, input }] } });
  expect((await response.json()).results).toMatchObject([{ status: "created" }]);
}

/** A camera that shows a QR code of `text`, in a browser without its own reader. */
async function fakeCamera(page: Page, text: string) {
  await page.addInitScript(
    (src) => {
      delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext("2d")!;
      const picture = new Image();
      picture.src = src;
      setInterval(() => {
        context.fillStyle = "#8a8a7a";
        context.fillRect(0, 0, 640, 480);
        if (picture.complete) context.drawImage(picture, 200, 120, 240, 240);
      }, 50);
      Object.assign(window, {
        showToCamera: (next: string) => (picture.src = next),
        cameraAsked: 0,
      });
      navigator.mediaDevices.getUserMedia = async () => {
        (window as unknown as { cameraAsked: number }).cameraAsked++;
        return canvas.captureStream(20);
      };
    },
    await QRCode.toDataURL(text, { margin: 2, width: 240 }),
  );
}
const show = async (page: Page, text: string) =>
  page.evaluate((src) => (window as unknown as { showToCamera: (s: string) => void }).showToCamera(src), await QRCode.toDataURL(text, { margin: 2, width: 240 }));

test("three weeks later and out of reception, a box never scanned here opens its colony and one inspection arrives", async ({ page, context }) => {
  const seeded = await seedGroup();
  const before = (await inspections(page.request, seeded, "wattle")).length;
  const now = Date.now();
  await page.clock.install({ time: now - 21 * DAY });
  await join(page, seeded);
  await page.clock.setSystemTime(now);
  await context.setOffline(true);

  await page.goto(`/t/${seeded.tags["005"]}`);
  await expect(title(page)).toHaveText("Wattle");
  await page.getByRole("link", { name: "Start inspection" }).click();
  await row(page, "Queen cells").getByRole("button", { name: "Few" }).click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  const [draft] = (await stored(page, "drafts")) as { data: { startedAt: string } }[];
  await page.reload();
  await expect(row(page, "Queen cells").getByRole("button", { name: "Few", exact: true })).toHaveAttribute("aria-pressed", "true");
  await row(page, "Honey").getByRole("button", { name: "Low" }).click();
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(page.getByText("Saved on this phone. It will upload when you have reception.")).toBeVisible();
  await page.reload();
  expect(await inspections(page.request, seeded, "wattle")).toHaveLength(before);

  await context.setOffline(false);
  await expect.poll(() => stored(page, "queue").then((q) => q.length), { timeout: 20_000 }).toBe(0);
  await page.reload();
  await expect(page.getByText("Uploaded.")).toBeVisible();
  const after = await inspections(page.request, seeded, "wattle");
  expect(after).toHaveLength(before + 1);
  expect(after.filter((i) => i.inspectedAt === draft.data.startedAt)).toHaveLength(1);
  expect(Math.abs(Date.parse(draft.data.startedAt) - now)).toBeLessThan(5 * 60_000);
});

test("a storage box added out of reception opens its new colony, also after reconnecting", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  const [snapshot] = (await stored(page, "snapshots")) as { hive: Hive }[];
  const box = snapshot.hive.assets.find((a) => a.code === "031")!;
  await queueEvent(page, seeded, {
    clientId: `e2e-box-${seeded.groupId}`,
    type: "box.added",
    at: new Date().toISOString(),
    colonyId: seeded.colonies.grevillea,
    data: { part: { assetId: box.id } },
  });
  await page.goto(`/t/${seeded.tags["031"]}`);
  await expect(title(page)).toHaveText("Grevillea");
  await expect(page.getByText("Scanned Deep 031")).toBeVisible();

  await context.setOffline(false);
  await expect.poll(() => stored(page, "queue").then((q) => q.length), { timeout: 20_000 }).toBe(0);
  const { hive } = await onServer(page.request, seeded);
  expect(hive.placements.filter((p) => p.assetId === box.id && !p.toAt)).toMatchObject([{ colonyId: seeded.colonies.grevillea }]);
  await page.goto(`/t/${seeded.tags["031"]}`);
  await expect(title(page)).toHaveText("Grevillea");
});

test("inspections kept for 30 days arrive, and a refused one stays with its reason until it is discarded", async ({ page, context }) => {
  const seeded = await seedGroup();
  const now = Date.now();
  const visit = now - 30 * DAY;
  await page.clock.install({ time: visit });
  await join(page, seeded);
  await context.setOffline(true);
  for (const colony of ["waratah", "grevillea"]) {
    await page.goto(`${colonyPath(seeded, colony)}/inspect`);
    await row(page, "Queen cells").getByRole("button", { name: "Few" }).click();
    await page.getByRole("button", { name: "Save inspection" }).click();
    await expect(page.getByText("Saved on this phone. It will upload when you have reception.")).toBeVisible();
  }
  await page.goto(`/groups/${seeded.groupId}/waiting`);
  await expect(page.getByText("Inspection of Waratah")).toBeVisible();

  // Meanwhile another phone records that Grevillea was sold before that visit.
  await fromAnotherPhone(page.request, seeded, {
    clientId: `e2e-sold-${seeded.groupId}`,
    type: "colony.ended",
    at: new Date(visit - 2 * DAY).toISOString(),
    colonyId: seeded.colonies.grevillea,
    data: { reason: "sold", to: "storage" },
  });
  await page.clock.setSystemTime(now);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("heading", { name: "1 change refused" })).toBeVisible();
  await page.goto(`/groups/${seeded.groupId}`);
  await page.screenshot({ path: "test-results/screens/home.png" });
  await page.getByRole("link", { name: "1 change was refused" }).click();
  const card = page.getByRole("region", { name: "Inspection of Grevillea" });
  await expect(card).toContainText("That colony has ended.");
  await expect(page.getByText("Nothing is waiting. Everything is uploaded.")).toBeVisible();
  const arrived = (await inspections(page.request, seeded, "waratah")).filter((i) => Math.abs(Date.parse(i.inspectedAt) - visit) < 5 * 60_000);
  expect(arrived).toHaveLength(1);

  await card.getByRole("button", { name: "Try again" }).click();
  await page.reload();
  await expect(card).toContainText("That colony has ended.");
  await card.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
  await expect(card).toHaveCount(0);
  expect(await stored(page, "queue")).toEqual([]);
});

test("a refused inspection can be put right and sent again", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  await page.goto(`${colonyPath(seeded, "grevillea")}/inspect`);
  await row(page, "Queen cells").getByRole("button", { name: "Few" }).click();
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(title(page)).toHaveText("Grevillea saved");
  await fromAnotherPhone(page.request, seeded, {
    clientId: `e2e-sold-${seeded.groupId}`,
    type: "colony.ended",
    at: new Date(Date.now() - 2 * DAY).toISOString(),
    colonyId: seeded.colonies.grevillea,
    data: { reason: "sold", to: "storage" },
  });
  const before = (await inspections(page.request, seeded, "waratah")).length;
  await context.setOffline(false);
  await page.goto(`/groups/${seeded.groupId}/waiting`);
  const card = page.getByRole("region", { name: "Inspection of Grevillea" });
  await card.getByRole("button", { name: "Edit" }).click();
  await card.getByLabel("Colony").selectOption({ label: "Waratah" });
  await card.getByRole("button", { name: "Save and send" }).click();
  await expect(page.getByText("Nothing is waiting. Everything is uploaded.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /refused/ })).toHaveCount(0);
  await expect.poll(async () => (await inspections(page.request, seeded, "waratah")).length).toBe(before + 1);
});

test("a reload while a change is being sent does not save it twice", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  const before = (await inspections(page.request, seeded, "waratah")).length;
  await page.goto(`${colonyPath(seeded, "waratah")}/inspect`);
  await row(page, "Queen cells").getByRole("button", { name: "Few" }).click();
  // The server gets the request, but its answer never reaches the phone.
  let sent = 0;
  await context.route("**/api/offline/replay", async (route) => {
    await route.fetch();
    sent++;
    // The page may be gone by now.
    await route.abort().catch(() => {});
  });
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect.poll(() => sent).toBeGreaterThan(0);
  expect((await stored(page, "queue")).length).toBe(1);
  await context.unroute("**/api/offline/replay");
  const second = await context.newPage();
  await Promise.all([page.reload(), second.goto(`/groups/${seeded.groupId}`)]);
  await expect.poll(() => stored(page, "queue").then((q) => q.length), { timeout: 20_000 }).toBe(0);
  expect(await inspections(page.request, seeded, "waratah")).toHaveLength(before + 1);
});

test("a page left open while the app is updated keeps its copy, and loads the new version at the next screen", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  // The new version stored a copy that this page cannot read.
  await context.route("**/api/offline/snapshot", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), version: 99 } });
  });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        Object.assign(window, { sameLoad: true });
        const open = indexedDB.open("beekeep");
        open.onsuccess = () => {
          const tx = open.result.transaction("snapshots", "readwrite");
          const all = tx.objectStore("snapshots").getAll();
          all.onsuccess = () => tx.objectStore("snapshots").put({ ...all.result[0], version: 99 });
          tx.oncomplete = () => {
            open.result.close();
            document.dispatchEvent(new Event("visibilitychange"));
            resolve();
          };
        };
      }),
  );
  await page.waitForResponse("**/api/offline/snapshot");
  await expect(page.getByRole("listitem").getByRole("link", { name: "Banksia" })).toBeVisible();
  await context.unrouteAll({ behavior: "ignoreErrors" });
  const loaded = page.waitForEvent("load");
  await page.getByRole("listitem").getByRole("link", { name: "Banksia" }).click();
  await loaded;
  await expect(title(page)).toHaveText("Banksia");
  expect(await page.evaluate(() => "sameLoad" in window)).toBe(false);
});

test("the scanner reads tags with its own decoder, out of reception, and opens nothing else", async ({ page, context, baseURL }) => {
  const seeded = await seedGroup();
  await fakeCamera(page, "https://evil.example/t/abcdefghjkmn");
  await join(page, seeded);
  await context.setOffline(true);
  expect(await page.evaluate(() => (window as unknown as { cameraAsked: number }).cameraAsked)).toBe(0);
  await page.goto(`/groups/${seeded.groupId}/scan`);
  await expect(page.getByRole("status").filter({ hasText: "That is not one of this app's tags." })).toBeVisible();
  await expect(page).toHaveURL(/\/scan$/);
  expect(await page.evaluate(() => (window as unknown as { cameraAsked: number }).cameraAsked)).toBe(1);
  await page.screenshot({ path: "test-results/screens/scan.png" });
  await show(page, `${baseURL}/t/${seeded.tags["014"]}`);
  await expect(title(page)).toHaveText("Banksia");
  await expect(page.getByText("Scanned Deep 014")).toBeVisible();
});

test("a box is scanned into a hive from the gear screens, and the camera starts only then", async ({ page, context, baseURL }) => {
  const seeded = await seedGroup();
  await fakeCamera(page, `${baseURL}/t/${seeded.tags["031"]}`);
  await join(page, seeded);
  await context.setOffline(true);
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect?do=boxes`);
  await page.getByRole("button", { name: "Add box", exact: true }).click();
  const scan = page.getByRole("button", { name: "Scan its tag" });
  await expect(scan).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { cameraAsked: number }).cameraAsked)).toBe(0);
  await scan.click();
  await page.getByRole("button", { name: "Add to inspection" }).click();
  await saveInspection(page);
  await page.goto(`/t/${seeded.tags["031"]}`);
  await expect(title(page)).toHaveText("Banksia");
});

test("without a camera, the number on the part finds it", async ({ page, context }) => {
  const seeded = await seedGroup();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await join(page, seeded);
  await context.setOffline(true);
  await page.goto(`/groups/${seeded.groupId}/scan`);
  await expect(page.getByText("The camera is not allowed.")).toBeVisible();
  await page.getByLabel("Number on the part").fill("999");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByText("No part has the number 999.")).toBeVisible();
  await page.screenshot({ path: "test-results/screens/scan-denied.png", fullPage: true });
  await page.getByLabel("Number on the part").fill("9");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(title(page)).toHaveText("Grevillea");
});

test("a spare box scanned while an inspection is open can be added to that colony", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  await page.goto(`/t/${seeded.tags["033"]}`);
  await expect(page.getByText("Scanned Box 033")).toBeVisible();
  await page.goto(`${colonyPath(seeded, "banksia")}/inspect`);
  await row(page, "Honey").getByRole("button", { name: "Low" }).click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();

  // The phone's own camera app opens the tag in another tab.
  const tab = await context.newPage();
  await tab.goto(`/t/${seeded.tags["033"]}`);
  await expect(tab.getByText("An inspection of Banksia is open. Add Ideal 033 to it?")).toBeVisible();
  await tab.screenshot({ path: "test-results/screens/offer.png" });
  await tab.getByRole("button", { name: "Add to Banksia" }).click();
  await expect(tab.getByRole("list", { name: "Changes in this inspection" })).toContainText("Added Ideal 033");

  // The first tab shows it too, and does not undo it with its next answer.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("list", { name: "Changes in this inspection" })).toContainText("Added Ideal 033");
  await row(page, "Queen cells").getByRole("button", { name: "None" }).click();
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(title(page)).toHaveText("Banksia saved");
  await page.goto(`/t/${seeded.tags["033"]}`);
  await expect(title(page)).toHaveText("Banksia");
  await context.setOffline(false);
  await expect.poll(() => stored(page, "queue").then((q) => q.length), { timeout: 20_000 }).toBe(0);
  const { hive } = await onServer(page.request, seeded);
  const box = hive.assets.find((a) => a.code === "033")!;
  expect(hive.placements.filter((p) => p.assetId === box.id && !p.toAt)).toMatchObject([{ colonyId: seeded.colonies.banksia }]);
});

test("a blank tag is put on a part, or on a new one, out of reception", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  // A second blank tag, and a part without one.
  const created = await page.request.post("/api/trpc/tags.create", { data: { json: { groupId: seeded.groupId, tags: { blank: 1 } } } });
  const [{ token }] = (await created.json()).result.data.json as { token: string }[];
  await page.goto(`/groups/${seeded.groupId}`);
  await expect.poll(async () => ((await stored(page, "snapshots")) as { hive: Hive }[])[0].hive.tags.some((t) => t.token === token)).toBe(true);
  await context.setOffline(true);

  await page.goto(`/t/${seeded.tags.blank}`);
  await expect(title(page)).toHaveText("Blank tag");
  await expect(page.getByText("Every part has a tag.")).toBeVisible();
  await page.getByLabel("Number on the part").fill("14");
  await page.getByRole("button", { name: /Deep 014/ }).click();
  await expect(title(page)).toHaveText("Banksia");

  await page.goto(`/t/${token}`);
  await page.screenshot({ path: "test-results/screens/assign.png", fullPage: true });
  await page.getByRole("link", { name: "It is on a new part" }).click();
  await expect(page.getByLabel("Number", { exact: true })).toHaveValue("063");
  await page.getByRole("button", { name: "Save to storage" }).click();
  await expect(title(page)).toHaveText("Box 063");
  await expect(page).toHaveURL(/\/assets\//);
  const assetId = page.url().split("/").at(-1)!;

  await context.setOffline(false);
  await expect.poll(() => stored(page, "queue").then((q) => q.length), { timeout: 20_000 }).toBe(0);
  const { hive } = await onServer(page.request, seeded);
  expect(hive.tags.find((t) => t.token === token)?.assetId).toBe(assetId);
  expect(hive.assets.find((a) => a.id === assetId)).toMatchObject({ code: "063" });
  expect(hive.tags.find((t) => t.token === seeded.tags.blank)?.assetId).toBe(hive.assets.find((a) => a.code === "014")!.id);
});

test("prints labels whose codes hold the tags' addresses, for chosen parts and new blank tags", async ({ page, baseURL }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/tags`);
  await page.screenshot({ path: "test-results/screens/tags.png" });
  await page.getByLabel("Find a part by its number").fill("014");
  await expect(page.getByRole("region", { name: "All tags" }).getByRole("listitem")).toHaveText([/Deep 014/]);
  await page.goto(`/groups/${seeded.groupId}/settings/group`);
  await page.getByLabel("Phone number").fill("0400 000 000");
  await page.getByLabel("Your beekeeper registration number").fill("V1234");
  await page.screenshot({ path: "test-results/screens/label-settings.png", fullPage: true });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.goto(`/groups/${seeded.groupId}/tags`);
  await page.getByRole("link", { name: "Print labels" }).click();
  await page.getByRole("button", { name: "Choose all" }).click();
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "More: New blank tags" }).click();
  await page.screenshot({ path: "test-results/screens/print-choose.png" });
  await page.getByRole("button", { name: /^Make \d+ labels$/ }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/print.png" });

  const { hive } = await onServer(page.request, seeded);
  const ids = new URL(page.url()).searchParams.get("tags")!.split(",");
  const chosen = ids.map((id) => hive.tags.find((t) => t.id === id)!);
  expect(chosen.filter((t) => !t.assetId)).toHaveLength(2);
  // An A4 page at screen resolution.
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("main")).toBeHidden();
  const labels = page.locator("[data-labels] [data-label]");
  await expect(labels).toHaveCount(ids.length);
  for (const i of ids.keys()) {
    expect(await decode(page, await labels.nth(i).screenshot())).toBe(`${baseURL}/t/${chosen[i].token}`);
  }
  const code = hive.assets.find((a) => a.id === chosen[0].assetId)!.code;
  await expect(labels.first()).toContainText(`No. ${code}`);
  for (const text of ["0400 000 000", "Reg. V1234", /Added \d+ \w+ 20\d\d/]) await expect(labels.first()).toContainText(text);
  await expect(labels.nth(ids.length - 1)).not.toContainText("null");
  const pages = async () => (await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g)!.length;
  expect(await pages()).toBe(Math.ceil(ids.length / 21));
  await page.screenshot({ path: "test-results/screens/sheet.png" });
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Single label" }).click();
  await page.emulateMedia({ media: "print" });
  expect(await pages()).toBe(ids.length);
});

test("a lost tag is replaced: the old one stops working and the new label is ready to print", async ({ page, baseURL }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/tags`);
  await page.getByRole("button", { name: /Deep 014/ }).click();
  await page.getByRole("button", { name: "Write NFC" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(`${baseURL}/t/${seeded.tags["014"]}`);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Replace" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Replace" }).click();
  await expect(title(page)).toHaveText("1 label");
  const label = page.getByRole("region", { name: "Labels" }).locator("[data-label]");
  const fresh = await decode(page, await label.screenshot());
  expect(fresh).toMatch(/\/t\/[0-9a-z]{12}$/);
  await page.goto(`/t/${seeded.tags["014"]}`);
  await expect(title(page)).toHaveText("This tag was replaced");
  await page.goto(new URL(fresh!).pathname);
  await expect(title(page)).toHaveText("Banksia");
});

test("a box that two phones moved shows a notice", async ({ page }) => {
  const seeded = await seedGroup();
  const { hive } = await onServer(page.request, seeded);
  const assetId = hive.assets.find((a) => a.code === "031")!.id;
  for (const [i, colony] of ["banksia", "grevillea"].entries()) {
    await fromAnotherPhone(page.request, seeded, {
      clientId: `e2e-move-${i}-${seeded.groupId}`,
      type: "box.added",
      at: new Date(Date.now() - (2 - i) * 60_000).toISOString(),
      colonyId: seeded.colonies[colony],
      data: { part: { assetId } },
    });
  }
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/waiting`);
  const moved = page.getByRole("region", { name: "Moved by two phones" });
  await expect(moved).toContainText("Deep 031 was put in two hives");
  await expect(moved).toContainText("The later change put it in Grevillea. Another phone had put it in Banksia.");
  await page.screenshot({ path: "test-results/screens/waiting.png", fullPage: true });
});

test("a phone that has not joined learns nothing about a hive from any of its tags", async ({ page }) => {
  const seeded = await seedGroup();
  const bodies: string[] = [];
  page.on("response", async (r) => bodies.push(JSON.stringify(r.headers()) + (await r.text().catch(() => ""))));
  for (const code of ["014", "033", "blank"]) {
    await page.goto(`/t/${seeded.tags[code]}`);
    await expect(title(page)).toHaveText("Join the group first");
    bodies.push(await page.content());
  }
  await page.screenshot({ path: "test-results/screens/join.png" });
  await page.goto("/t/aaaaaaaaaaaa");
  await expect(title(page)).toHaveText("Tag not found");
  const { hive } = await onServer(page.request, seeded);
  const all = bodies.join("\n");
  const asset = (code: string) => hive.assets.find((a) => a.code === code)!.id;
  for (const secret of [seeded.groupId, seeded.memberId, seeded.colonies.banksia, asset("014"), asset("033"), "Banksia", "Demo bees", "Creek site"]) {
    expect(all).not.toContain(secret);
  }
});

test("prints labels on a Phomemo printer, stops when it is lost, and goes on with the rest", async ({ page, baseURL }) => {
  const seeded = await seedGroup();
  await fakePrinter(page);
  await join(page, seeded);
  const { hive } = await onServer(page.request, seeded);
  const tags = ["014", "031", "033"].map((code) => hive.tags.find((t) => t.token === seeded.tags[code])!);
  const blank = hive.tags.find((t) => t.token === seeded.tags.blank)!;
  const all = [...tags, blank];
  await page.goto(`/groups/${seeded.groupId}/tags/print?tags=${all.map((t) => t.id).join(",")}`);
  await page.getByRole("button", { name: "Phomemo printer" }).click();
  await expect(page.getByRole("button", { name: "Print 4 labels" })).toHaveCount(0);
  await setPrinter(page, { behaviour: "cancel" });
  await page.getByRole("button", { name: "Connect printer" }).click();
  await expect(page.getByRole("button", { name: "Connect printer" })).toBeEnabled();
  await setPrinter(page, { behaviour: "taken" });
  await page.getByRole("button", { name: "Connect printer" }).click();
  await expect(page.getByText("The printer could not be opened.")).toBeVisible();
  await setPrinter(page, { behaviour: "works" });
  await page.getByRole("button", { name: "Connect printer" }).or(page.getByRole("button", { name: "Connect again" })).click();
  await expect(page.getByRole("link", { name: "Add them in Settings" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/phomemo.png", fullPage: true });

  await page.getByRole("button", { name: "Print only the first" }).click();
  await expect(page.getByText("1 of 4 sent. Check")).toBeVisible();
  await setPrinter(page, { dies: 2 });
  await page.getByRole("button", { name: "Print the other 3" }).click();
  await expect(page.getByText("The printer stopped answering. 2 of 4 sent.")).toBeVisible();
  await setPrinter(page, { dies: Infinity });
  await page.getByRole("button", { name: "Connect again" }).click();
  await page.getByRole("button", { name: "Print the other 2" }).click();
  await expect(page.getByText("4 of 4 sent.")).toBeVisible();
  const labels = await printedLabels(page);
  expect(labels.map((l) => l.text)).toEqual(all.map((t) => `${baseURL}/t/${t.token}`));
  expect(labels[0]).toMatchObject({ width: 240, height: 160, darkness: 8, speed: 5, paperType: 10 });

  // Another size, turned. The choice and the printer are remembered.
  await page.getByRole("button", { name: /^Printer and label size/ }).click();
  await page.getByLabel("Label size", { exact: true }).selectOption({ label: "40 × 30 mm" });
  await page.getByRole("checkbox", { name: /^Turn the label/ }).click();
  await page.getByLabel("Darkness").fill("99");
  await page.getByLabel("Darkness").fill("12");
  await page.screenshot({ path: "test-results/screens/phomemo-setup.png", fullPage: true });
  await page.reload();
  await expect(page.getByText("Phomemo M110, 40 × 30 mm")).toBeVisible();
  await page.getByRole("button", { name: /^Connect/ }).first().click();
  await page.getByRole("button", { name: "Print 4 labels" }).click();
  await expect(page.getByText("4 of 4 sent.")).toBeVisible();
  const [turned] = await printedLabels(page);
  expect(turned).toMatchObject({ width: 320, height: 240, darkness: 12, text: `${baseURL}/t/${tags[0].token}` });

  // A label wider than the print head, turned: no row is longer than the head's 384 dots.
  await page.getByRole("button", { name: /^Printer and label size/ }).click();
  await page.getByLabel("Label size", { exact: true }).selectOption({ label: "50 × 70 mm" });
  await page.getByRole("button", { name: /^Print all 4/ }).click();
  await expect(page.getByText("4 of 4 sent.")).toBeVisible();
  const long = (await printedLabels(page)).at(-4);
  expect(long).toMatchObject({ width: 384, height: 559, text: `${baseURL}/t/${tags[0].token}` });
});

test("a run on a Phomemo printer can be stopped, and one part's label is printed from its own screen", async ({ page, baseURL }) => {
  const seeded = await seedGroup();
  await fakePrinter(page, { slow: 400 });
  await join(page, seeded);
  const { hive } = await onServer(page.request, seeded);
  await page.goto(`/groups/${seeded.groupId}/assets/${hive.assets.find((a) => a.code === "031")!.id}`);
  await page.getByRole("link", { name: "Print label" }).click();
  await page.getByRole("button", { name: "Phomemo printer" }).click();
  await page.getByRole("button", { name: "Connect printer" }).click();
  await page.getByRole("button", { name: "Print 1 label" }).click();
  await expect(page.getByText("1 of 1 sent.")).toBeVisible();
  expect((await printedLabels(page))[0].text).toBe(`${baseURL}/t/${seeded.tags["031"]}`);

  const ids = hive.tags.filter((t) => !t.revokedAt).slice(0, 5).map((t) => t.id);
  await page.goto(`/groups/${seeded.groupId}/tags/print?tags=${ids.join(",")}`);
  await page.getByRole("button", { name: /^Connect/ }).first().click();
  await page.getByRole("button", { name: "Print 5 labels" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/^Stopped\. \d of 5 sent\.$/)).toBeVisible();
  expect((await printedLabels(page)).length).toBeLessThan(5);
});

test("without Web Serial, paper is offered and the screen says where a Phomemo printer works", async ({ page }) => {
  const seeded = await seedGroup();
  await page.addInitScript(() => void delete (Navigator.prototype as { serial?: unknown }).serial);
  await join(page, seeded);
  const { hive } = await onServer(page.request, seeded);
  await page.goto(`/groups/${seeded.groupId}/tags/print?tags=${hive.tags.find((t) => !t.revokedAt)!.id}`);
  await expect(page.getByText("Printing straight to a Phomemo label printer works in Chrome or Edge")).toBeVisible();
  await expect(page.getByRole("button", { name: "Phomemo printer" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible();
});

test("a Phomemo label holds the contact details where they fit, and says so where they do not", async ({ page }) => {
  const seeded = await seedGroup();
  await fakePrinter(page);
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/settings/group`);
  await page.getByLabel("Phone number").fill("0400 000 000");
  await page.getByLabel("Your beekeeper registration number").fill("V1234");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  const { hive } = await onServer(page.request, seeded);
  const ids = ["014", "blank"].map((code) => hive.tags.find((t) => t.token === seeded.tags[code])!.id);
  await page.goto(`/groups/${seeded.groupId}/tags/print?tags=${ids.join(",")}`);
  await page.getByRole("button", { name: "Phomemo printer" }).click();
  const tooSmall = page.getByText("no room for your phone or registration number");
  await expect(tooSmall).toBeVisible();
  await page.getByRole("button", { name: /^Printer and label size/ }).click();
  const canvases = page.locator("canvas[data-label]");
  for (const [name, turn] of [["30 × 20 mm", false], ["40 × 30 mm", false], ["50 × 70 mm", false], ["50 × 70 mm", true]] as const) {
    await page.getByLabel("Label size", { exact: true }).selectOption({ label: name });
    await page.getByRole("checkbox", { name: /^Turn the label/ }).setChecked(turn);
    await expect(tooSmall).toHaveCount(name === "30 × 20 mm" ? 1 : 0);
    // Drawn anew: no longer one plain colour.
    await expect.poll(() => canvases.first().evaluate((c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v) => v === 0))).toBe(true);
    for (const [i, kind] of ["", "-blank"].entries()) {
      const png = await canvases.nth(i).evaluate((c: HTMLCanvasElement) => c.toDataURL().split(",")[1]);
      await writeFile(`test-results/screens/label-${name.replace(/\W+/g, "-")}${turn ? "turned" : ""}${kind}.png`, Buffer.from(png, "base64"));
    }
  }
});
