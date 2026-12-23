import { expect, test, type BrowserContext } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PHOTOS_DIR } from "../playwright.config";
import { join, seedGroup } from "./seed";

/** A phone's picture, with a location. */
const picture = async (background: string) => ({
  name: "hive.jpg",
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width: 3000, height: 2000, channels: 3, background } })
    .withExif({ IFD0: { Copyright: "SECRETNAME" }, IFD3: { GPSLatitudeRef: "S", GPSLatitude: "42/1 52/1 0/1" } })
    .jpeg()
    .toBuffer(),
});
const files = (groupId: string) => {
  try {
    return readdirSync(path.join(PHOTOS_DIR, groupId)).filter((f) => !f.includes(".thumb"));
  } catch {
    return [];
  }
};
/** Paths of writes the server accepted, in order, from the page or the service worker. */
function record(context: BrowserContext) {
  const calls: string[] = [];
  context.on("response", (r) => {
    const { pathname } = new URL(r.url());
    if (r.request().method() === "POST" && /replay|photos/.test(pathname) && r.ok()) calls.push(pathname);
  });
  return calls;
}

test("two photos added out of reception arrive once each, after their inspection, without a location", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.setOffline(true);
  await page.goto(`/groups/${seeded.groupId}/colonies/${seeded.colonies.wattle}/inspect`);
  const input = page.locator('input[type="file"]').last();
  await input.setInputFiles([await picture("#c80"), await picture("#08c")]);
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(2);
  // The draft and its photos survive a reload.
  await page.reload();
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(2);
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(page.getByRole("status").first()).toContainText("inspected");
  const calls = record(context);
  await context.setOffline(false);
  await expect.poll(() => files(seeded.groupId).length, { timeout: 30_000 }).toBe(2);
  await expect.poll(() => calls).toEqual(["/api/offline/replay", "/api/photos", "/api/photos"]);
  for (const file of files(seeded.groupId)) {
    const stored = await sharp(readFileSync(path.join(PHOTOS_DIR, seeded.groupId, file))).metadata();
    expect(stored).toMatchObject({ format: "webp", width: 1600, height: 1067 });
    expect(stored).not.toHaveProperty("exif");
  }

  // The saved inspection shows them, and out of reception still has the small copies.
  const id = new URL(page.url()).pathname.split("/").at(-1);
  await page.goto(`/groups/${seeded.groupId}/inspections/${id}`);
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(2);
  await expect(page.getByText("Not sent yet")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const open = indexedDB.open("beekeep");
    open.onsuccess = () => { const all = open.result.transaction("photos").objectStore("photos").count(); all.onsuccess = () => { open.result.close(); resolve(all.result); }; };
  }))).toBe(0);
  await context.setOffline(true);
  await page.reload();
  await expect.poll(() => page.getByRole("list", { name: "Photos" }).locator("img").evaluateAll((l) => (l as HTMLImageElement[]).map((i) => i.naturalWidth))).toEqual([240, 240]);
  await context.setOffline(false);

  // Deleting one out of reception removes its file later.
  await page.reload();
  await page.getByRole("button", { name: "Photo 1" }).click();
  await expect.poll(() => page.getByRole("dialog").locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Delete photo" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);
  expect(files(seeded.groupId)).toHaveLength(2);
  await context.setOffline(false);
  await expect.poll(() => files(seeded.groupId).length, { timeout: 30_000 }).toBe(1);
});

test("an inspection arrives when its photo is refused, and the photo stays with its reason", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await context.route("**/api/photos", (route) => route.fulfill({ status: 400, json: { error: { code: "PHOTO_INVALID" } } }));
  await page.goto(`/groups/${seeded.groupId}/colonies/${seeded.colonies.wattle}/inspect`);
  await page.locator('input[type="file"]').last().setInputFiles(await picture("#c80"));
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);
  const calls = record(context);
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect.poll(() => calls).toEqual(["/api/offline/replay"]);
  await page.goto(`/groups/${seeded.groupId}/waiting`);
  await expect(page.getByText("not a picture that can be read")).toBeVisible();
  await expect(page.getByText("Nothing is waiting")).toBeVisible();
});

test("a file that is not a picture is refused with a clear message", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/queens/${seeded.colonies.qw}`);
  await page.locator('input[type="file"]').setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a picture") });
  await expect(page.getByText("This file is not a picture that can be read.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Photos" })).toHaveCount(0);
});

test("nothing about photos shows when they are turned off", async ({ page }) => {
  const seeded = await seedGroup();
  // The snapshot of a server with PHOTOS_ENABLED=false (src/lib/services/photos.test.ts).
  await page.route("**/api/offline/snapshot", async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, photos: undefined } });
  });
  await join(page, seeded);
  const base = `/groups/${seeded.groupId}`;
  for (const address of [`/colonies/${seeded.colonies.wattle}/inspect`, `/colonies/${seeded.colonies.wattle}/history`, `/queens/${seeded.colonies.qw}`, "/settings", "/settings/data"]) {
    await page.goto(base + address);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator("body")).not.toContainText(/photo/i);
  }
});

test("an unfinished inspection of a colony that ended can be discarded with its photos", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  const base = `/groups/${seeded.groupId}`;
  await page.goto(`${base}/colonies/${seeded.colonies.wattle}/inspect`);
  await page.locator('input[type="file"]').last().setInputFiles(await picture("#c80"));
  await expect(page.getByText("Not sent yet")).toBeVisible();
  await page.goto(`${base}/waiting`);
  await expect(page.getByText("Nothing is waiting")).toBeVisible();
  // As if another phone had ended it.
  await page.evaluate((id) => new Promise<void>((resolve) => {
    const open = indexedDB.open("beekeep");
    open.onsuccess = () => {
      const tx = open.result.transaction("drafts", "readwrite");
      const all = tx.objectStore("drafts").getAll();
      all.onsuccess = () => tx.objectStore("drafts").put({ ...all.result[0], data: { ...all.result[0].data, colonyId: id } });
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }), seeded.colonies.acacia);
  await page.goto(base);
  await page.getByRole("link", { name: /1 unfinished inspection cannot be saved/ }).click();
  await expect(page.getByRole("heading", { name: /Unfinished inspection of Acacia/ })).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { name: /Unfinished inspection/ })).toHaveCount(0);
  await page.goto(`${base}/colonies/${seeded.colonies.wattle}/inspect`);
  await expect(page.getByText("Not sent yet")).toHaveCount(0);
});
