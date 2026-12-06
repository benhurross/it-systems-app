import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { session } from "./env";
import { unique, watchConsole } from "./helpers";

// IT watch the company website: a page is added and approved; when spam appears on it, the page
// shows the alert with what changed and a saved copy, the bell rings, and the alert is acknowledged.

test.use({ storageState: session("admin") });

const PAGE = (words: string) =>
  `<!doctype html><html><head><title>Northwind Logistics</title></head><body><main><h1>Moving goods since 1998</h1><p>${words}</p></main></body></html>`;

test("a watched page is approved, then a hack on it is alerted, shown and acknowledged", async ({ page, browser }, info) => {
  const console = watchConsole(page);
  let html = PAGE("Warehousing and freight across the Kingdom.");
  const site = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html));
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  const name = unique(info, "Home page");

  await page.goto("/en/website");
  await page.getByRole("button", { name: "Add page" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add page" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Address").fill(url);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  const card = page.locator("[data-watched-page]").filter({ hasText: name });
  await card.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText("Checked: Not approved yet.")).toBeVisible();
  await expect(card).toContainText("Check that the page looks right, then approve it.");
  await card.getByRole("button", { name: "Approve as the new normal" }).click();
  await expect(card.getByText("OK", { exact: true })).toBeVisible();
  await expect(card).toContainText("Nothing wrong.");

  // Hacked: a spam line appears.
  html = PAGE("Best online slots and casino bonus.");
  await card.getByRole("button", { name: "Check now" }).click();
  await expect(card.getByText("Alert", { exact: true })).toBeVisible();
  const words = card.locator("[data-site-alert='bad_words']");
  await expect(words).toContainText("Critical");
  await expect(words).toContainText("Found on the page: casino, online slots.");
  const changed = card.locator("[data-site-alert='content_changed']");
  await expect(changed).toContainText("1 line added and 1 removed since the approved copy.");
  await expect(changed).toContainText("Best online slots and casino bonus.");

  // The copy it kept, as text.
  await words.getByRole("button", { name: "Saved copy" }).click();
  const copy = page.getByRole("dialog", { name: "Saved copy" });
  await expect(copy).toContainText("Best online slots and casino bonus.");
  await page.keyboard.press("Escape");

  // The bell rings for the IT Admins too, and leads here.
  const other = await browser.newContext({ storageState: session("itAdmin") });
  const itAdmin = await other.newPage();
  await itAdmin.goto("/en/home");
  await itAdmin.locator("[data-notification-bell]").click();
  const note = itAdmin.getByRole("dialog", { name: "Notifications" }).getByRole("link").filter({ hasText: `Website alert on ${name}: Words that do not belong` });
  await note.click();
  await expect(itAdmin).toHaveURL(/\/en\/website\?page=\d+/);
  await other.close();

  await words.getByRole("button", { name: "Acknowledge" }).click();
  await expect(words).toContainText("acknowledged by Sara Al-Harbi");

  // IT staff see it, but neither add pages nor approve them.
  const staff = await browser.newContext({ storageState: session("it") });
  const omar = await staff.newPage();
  await omar.goto("/en/website");
  await expect(omar.locator("[data-watched-page]").filter({ hasText: name })).toBeVisible();
  await expect(omar.getByRole("button", { name: "Add page" })).toHaveCount(0);
  await expect(omar.getByRole("button", { name: "Approve as the new normal" })).toHaveCount(0);
  expect((await omar.request.post("/api/website", { data: { name: "Mine", url: "https://example.com" } })).status()).toBe(403);
  await staff.close();

  // Its settings: on, every 5 minutes, with the words to look for.
  await page.getByRole("button", { name: "Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings.getByLabel("Check every (minutes)")).toHaveValue("5");
  await expect(settings.getByLabel("Words that must never be on the site")).toHaveValue(/casino/);
  await page.keyboard.press("Escape");

  // Done with it.
  await card.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(card).toHaveCount(0);
  await new Promise((resolve) => site.close(resolve));
  console.assertClean();
});
