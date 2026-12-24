import { expect, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export interface Seeded {
  groupId: string;
  memberId: string;
  /** Colony and queen ids by their short names in prisma/seed.ts. */
  colonies: Record<string, string>;
  /** Tag tokens by the number printed on the part; "blank" for the blank tag. */
  tags: Record<string, string>;
}

/** Make a new demo group in the database of the server under test. */
export async function seedGroup(): Promise<Seeded> {
  // Seeds running side by side can conflict in Postgres, so start again a few times.
  for (let attempt = 1; ; attempt++) {
    try {
      const { stdout } = await promisify(execFile)("npx", ["tsx", "prisma/seed.ts", "--json"], { env: process.env });
      return JSON.parse(stdout.trim().split("\n").at(-1)!) as Seeded;
    } catch (e) {
      if (attempt === 3 || !/P2034|TransactionWriteConflict/.test(String(e))) throw e;
    }
  }
}

/** Open one change in a colony's inspection form. */
export const openChange = (page: Page, seeded: Seeded, colony: string, change: string) => page.goto(`/groups/${seeded.groupId}/colonies/${seeded.colonies[colony]}/inspect?do=${change}`);

/** Save the inspection the changes were recorded in. */
export async function saveInspection(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save inspection" }).click();
  await expect(page).toHaveURL(/\/inspections\/[^/]+\?saved=1$/);
}

/** Open a group as a member and wait until the app is ready for use without reception. */
export async function join(page: Page, seeded: Seeded): Promise<void> {
  await page.goto(`/groups/${seeded.groupId}?as=${seeded.memberId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demo bees");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/shell", { ignoreSearch: true })))).toBe(true);
}
