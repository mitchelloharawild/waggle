import { expect, test, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { join, seedGroup } from "./seed";

const timing = (page: Page) => page.locator('a[href$="/timing"]');
const add = async (page: Page, what: "colony" | "site") => {
  await page.getByRole("button", { name: "Add a colony or site" }).click();
  await page.getByRole("link", { name: `Add a ${what}` }).click();
};

/** A stand-in for the weather service, at the address in playwright.config.ts. It fails south of 60 degrees. */
let service: Server;
let asked: URL[] = [];
const hour = (i: number) => new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + i * 3_600_000).toISOString().slice(0, 16);

test.beforeAll(async () => {
  service = createServer((req, res) => {
    const url = new URL(req.url!, "http://local");
    asked.push(url);
    if (Number(url.searchParams.get("latitude")) < -60) return void res.writeHead(500).end();
    const months = Array.from({ length: 12 }, (_, m) => m);
    const hours = Array.from({ length: 7 * 24 }, (_, i) => i);
    const days = hours.filter((i) => i % 24 === 0).map((i) => hour(i).slice(0, 10));
    const body =
      url.pathname === "/forecast"
        ? { daily: { time: days, sunrise: days.map((d) => `${d}T06:00`), sunset: days.map((d) => `${d}T20:00`) }, hourly: { time: hours.map(hour), temperature_2m: hours.map(() => 24), precipitation: hours.map(() => 0), precipitation_probability: hours.map(() => 20), wind_speed_10m: hours.map(() => 10) } }
        : { daily: { time: months.map((m) => `2025-${String(m + 1).padStart(2, "0")}-01`), temperature_2m_max: [26, 26, 24, 20, 17, 14, 13.5, 15, 17, 20, 22, 24] } };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => service.listen(Number(process.env.E2E_PORT ?? 3100) + 1, "127.0.0.1", resolve));
});
test.afterAll(() => new Promise<void>((resolve) => service.close(() => resolve())));
test.beforeEach(() => {
  asked = [];
});

/** The row of a colony, not the card above that names it. */
const colony = (page: Page, name: string) => page.getByRole("listitem").getByRole("link", { name: new RegExp(`^${name}|\\b${name}\\b`) });

test("lists every colony by site, with the ways to everything else", async ({ page }) => {
  await join(page, await seedGroup());
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByText(/2 sites, 5 colonies/)).toBeVisible();
  for (const site of ["Home site", "Creek site"]) await expect(page.getByRole("heading", { level: 2, name: site })).toBeVisible();
  await expect(colony(page, "Grevillea")).toContainText(/Crowded, \d+ days overdue/);
  for (const name of ["Scan a tag", "Settings"]) await expect(page.getByRole("link", { name, exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Scan a tag" })).toBeInViewport();
  await expect(timing(page)).toContainText(/Banksia.* need a visit/);
  await expect(page.getByRole("link", { name: /^Equipment/ })).toBeVisible();
  for (const name of ["Tags", "Queens", "Members"]) await expect(page.getByRole("link", { name })).toHaveCount(0);
});

test("puts the hives of a site in the order they stand, on the site's own screen", async ({ page, context }) => {
  await join(page, await seedGroup());
  const listed = () => page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Home site" }) }).locator("li strong:first-child").allTextContents();
  await expect.poll(async () => (await listed()).length).toBeGreaterThan(2);
  const before = await listed();
  await expect(page.getByRole("button", { name: /^Move / })).toHaveCount(0);
  await page.getByRole("link", { name: "Edit Home site" }).or(page.getByRole("link", { name: /Home site/ })).first().click();
  const order = page.getByRole("list", { name: "Order of the hives" });
  const rows = () => order.locator("li strong").allTextContents();
  expect(await rows()).toEqual(before);

  // The arrows, with the focus kept for the next press.
  const [first, second, ...rest] = before;
  await order.getByRole("button", { name: `Move ${first} down` }).click();
  expect(await rows()).toEqual([second, first, ...rest]);
  await expect(order.getByRole("button", { name: `Move ${first} down` })).toBeFocused();
  await expect(page.getByText(`${first} is number 2 of ${before.length}`)).toBeAttached();
  await expect(order.getByRole("button", { name: `Move ${second} up` })).toBeDisabled();

  // A finger drags the last to the top.
  const last = rest.at(-1)!;
  await order.scrollIntoViewIfNeeded();
  const middle = async (name: string) => {
    const at = (await order.getByText(name, { exact: true }).boundingBox())!;
    return { x: Math.round(at.x + at.width / 2), y: Math.round(at.y + at.height / 2) };
  };
  const [from, to] = [await middle(last), await middle(second)];
  const touch = await context.newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  await send("touchStart", [from]);
  await page.waitForTimeout(400);
  for (let i = 1; i <= 10; i++) await send("touchMove", [{ x: from.x, y: from.y + ((to.y - from.y) * i) / 10 }]);
  await page.screenshot({ path: "test-results/screens/hive-order.png", fullPage: true });
  await send("touchEnd", []);
  const after = [last, second, first, ...rest.slice(0, -1)];
  expect(await rows()).toEqual(after);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(listed).toEqual(after);
  await page.reload();
  await expect.poll(listed).toEqual(after);
});

test("adds a colony from the end of the list, at the first site unless another is chosen", async ({ page }) => {
  await join(page, await seedGroup());
  await add(page, "colony");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New colony");
  await expect(page.getByLabel("Site").locator("option:checked")).toHaveText("Home site");
});

test("reaches queens from their colony, and tags and hive types from the equipment", async ({ page }) => {
  await join(page, await seedGroup());
  const heading = page.getByRole("heading", { level: 1 });
  await colony(page, "Banksia").click();
  await page.getByRole("link", { name: /^Banksia 2025/ }).click();
  await expect(heading).toHaveText("Banksia 2025");
  await page.getByRole("link", { name: "Banksia", exact: true }).click();
  await expect(heading).toHaveText("Banksia");
  await page.getByRole("link", { name: "All colonies" }).click();
  for (const [name, title] of [["Manage tags", "Tags"], ["Hive types", "Hive types"]]) {
    await page.getByRole("link", { name: /^Equipment/ }).click();
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await expect(heading).toHaveText(title);
    await page.getByRole("link", { name: "Equipment", exact: true }).click();
    await page.getByRole("link", { name: "All colonies" }).click();
  }
});

test("opens every page of the settings", async ({ page }) => {
  await join(page, await seedGroup());
  await page.getByRole("link", { name: "Settings" }).click();
  for (const name of ["Members", "Share group", "Activity", "Questions", "Notifications", "Name and labels", "Access", "Integrations", "Export or delete", "Move or back up"]) {
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
  }
});

test("joining by tag is saved on its own page and keeps the label details", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/settings/group`);
  await page.getByLabel("Phone number").fill("0400 000 000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
  await page.goto(`/groups/${seeded.groupId}/settings/access`);
  const joinByTag = page.getByRole("switch", { name: "Join by scanning a tag" });
  const before = await joinByTag.isChecked();
  await joinByTag.click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.reload();
  await expect(joinByTag).toBeChecked({ checked: !before });
  await expect(page.getByRole("heading", { name: "Settings PIN" })).toBeVisible();
  await page.screenshot({ path: "test-results/screens/access-settings.png", fullPage: true });
  await page.goto(`/groups/${seeded.groupId}/settings/group`);
  await expect(page.getByLabel("Phone number")).toHaveValue("0400 000 000");
});

test("an archived site can still be opened from the settings", async ({ page }) => {
  await join(page, await seedGroup());
  await add(page, "site");
  await page.getByLabel("Name").fill("Orchard");
  await page.getByRole("button", { name: "Next: seasons" }).click();
  await page.getByRole("button", { name: "Save site" }).click();
  await page.getByRole("link", { name: "Edit Orchard" }).click();
  await page.getByRole("button", { name: "Archive this site" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demo bees");
  await expect(page.getByRole("heading", { level: 2, name: "Orchard" })).toHaveCount(0);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Orchard" }).click();
  await expect(page.getByRole("button", { name: "Restore this site" })).toBeVisible();
});

test("shows a varroa test that is due where no mites were found, and asks nobody but the server", async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(baseURL!)) elsewhere.push(r.url());
  });
  await join(page, await seedGroup());
  await timing(page).click();
  await expect(colony(page, "Banksia")).toContainText(/Varroa test \d+ days overdue/);
  await expect(page.getByRole("list", { name: "Forecast for Home site" }).getByRole("listitem")).toHaveCount(7);
  await expect(page.getByRole("list", { name: "Forecast for Home site" }).getByRole("listitem").last()).toContainText("8–14");
  await expect(page.getByRole("link", { name: "Open-Meteo.com" })).toHaveAttribute("href", "https://open-meteo.com/");
  expect(elsewhere).toEqual([]);
});

test("adds a site from the phone's location, rounded before it is sent", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -41.43712, longitude: 147.13849 });
  await page.addInitScript(() => {
    const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...args) => {
      document.documentElement.dataset.located = "yes";
      original(...args);
    };
  });
  const seeded = await seedGroup();
  await join(page, seeded);
  const sent: string[] = [];
  page.on("request", (r) => sent.push(r.url() + (r.postData() ?? "")));

  await add(page, "site");
  await page.getByLabel("Name").fill("Orchard");
  await expect(page.locator("html")).not.toHaveAttribute("data-located", "yes");
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(page.getByLabel("Latitude")).toHaveValue("-41.4");
  await expect(page.getByLabel("Longitude")).toHaveValue("147.1");
  await page.getByRole("button", { name: "Next: seasons" }).click();
  await expect(page.getByText("Worked out from this site's usual temperatures.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Winter rest" })).toContainText("Jun to Jul");
  await page.getByRole("button", { name: "Save site" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Orchard" })).toBeVisible();

  expect(sent.join("\n")).not.toMatch(/41\.43|147\.13/);
  const mine = asked.filter((u) => u.searchParams.get("latitude") === "-41.4");
  for (const url of asked) expect(`${url.searchParams.get("latitude")},${url.searchParams.get("longitude")}`).toMatch(/^-?\d+\.\d,-?\d+\.\d$/);
  expect(mine.every((u) => u.searchParams.get("longitude") === "147.1")).toBe(true);
  expect(asked.map((u) => u.href).join()).not.toContain(seeded.groupId);
});

test("shows due dates when there is no weather", async ({ page }) => {
  await join(page, await seedGroup());
  await page.getByRole("link", { name: "Edit Home site" }).click();
  await page.getByLabel("Latitude").fill("-70.04");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await timing(page).click();
  await expect(page.getByText("No forecast right now. Due dates still show.")).toBeVisible();
  await expect(colony(page, "Banksia")).toContainText(/Varroa test \d+ days overdue/);
  await expect(page.getByRole("list", { name: "Forecast for Home site" })).toHaveCount(0);
});

test("asks a question limited to one hive type only there", async ({ page }) => {
  await join(page, await seedGroup());
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("link", { name: /^Questions/ }).click();
  await page.getByRole("link", { name: "Add a question" }).click();
  await page.getByLabel("Question", { exact: true }).fill("Flow frames working");
  await page.getByLabel("Answer 1").fill("Yes");
  await page.getByLabel("Answer 2").fill("No");
  await page.getByRole("button", { name: "Only some" }).click();
  await page.getByRole("button", { name: "Flow", exact: true }).click();
  await page.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Questions");
  await page.getByRole("button", { name: "Flow", exact: true }).click();
  await expect(page.getByRole("link", { name: /Flow frames working/ })).toBeVisible();
  await page.getByRole("button", { name: "Langstroth", exact: true }).click();
  await expect(page.getByRole("link", { name: /Honey/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Flow frames working/ })).toHaveCount(0);
});

test("keeps the new order of pests", async ({ page }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await page.goto(`/groups/${seeded.groupId}/questions`);
  const pests = page.locator("section", { has: page.getByRole("heading", { name: "Pests and diseases" }) });
  const names = () => pests.getByRole("listitem").locator("strong").allTextContents();
  await expect(pests.getByRole("listitem").first()).toBeVisible();
  const before = await names();
  await page.getByRole("button", { name: "Change the order" }).click();
  await pests.getByRole("button", { name: `Move down: ${before[0]}`, exact: true }).click();
  await page.getByRole("button", { name: "Save the order" }).click();
  await expect(page.getByRole("button", { name: "Change the order" })).toBeVisible();
  await page.reload();
  await expect(pests.getByRole("listitem").first()).toBeVisible();
  expect(await names()).toEqual([before[1], before[0], ...before.slice(2)]);
});

test("changes a site's timing, and only with reception", async ({ page, context }) => {
  const seeded = await seedGroup();
  await join(page, seeded);
  await timing(page).click();
  await page.getByRole("link", { name: "Change timing: Home site" }).click();
  const flow = page.getByRole("group", { name: "Honey flow" });
  await expect(flow).toContainText("3 weeks");
  await flow.getByRole("button", { name: "Less: Honey flow" }).click();
  await page.getByRole("switch", { name: /Remind the evening before/ }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await page.reload();
  await expect(flow).toContainText("2 weeks");
  await expect(page.getByRole("switch", { name: /Remind the evening before/ })).toBeChecked();

  await context.setOffline(true);
  await expect(page.getByText("Changing this needs reception.")).toBeVisible();
  await flow.getByRole("button", { name: "Less: Honey flow" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
});
