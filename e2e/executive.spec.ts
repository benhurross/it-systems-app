import { expect, test, type Browser } from "@playwright/test";
import { session, type Role } from "./env";
import { choose, unique, watchConsole } from "./helpers";

async function as(browser: Browser, role: Role) {
  const context = await browser.newContext({ storageState: session(role) });
  return { page: await context.newPage(), close: () => context.close() };
}

// An Executive sees what an Admin sees but Settings, changes nothing there, and raises their own
// requests like anyone else. They are never given tickets or tasks.

test.describe("an Executive", () => {
  test.use({ storageState: session("executive") });

  test("sees IT and Team Management, but not Settings or My work", async ({ page }) => {
    const console = watchConsole(page);
    await page.goto("/en");
    const nav = page.locator("[data-sidebar=sidebar]");
    await expect(nav.getByRole("link", { name: "Assets" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Team Management" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "My requests" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "My work" })).toHaveCount(0);
    await page.goto("/en/settings");
    await expect(page.getByRole("heading", { name: "Not available" })).toBeVisible();
    await page.goto("/en/assets/import");
    await expect(page.getByRole("heading", { name: "Not available" })).toBeVisible();
    console.assertClean();
  });

  test("reads records but is offered nothing to change", async ({ page }) => {
    const console = watchConsole(page);
    await page.goto("/en/assets/inventory");
    await expect(page.getByRole("heading", { name: "Assets" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add asset" })).toHaveCount(0);
    await page.getByRole("row").filter({ has: page.getByRole("cell") }).first().getByRole("link").first().click();
    await expect(page).toHaveURL(/\/assets\/\d+$/);
    await expect(page.getByRole("button", { name: "Open in CMDB" }).or(page.getByRole("link", { name: "Open in CMDB" }))).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

    // A record opened in its dialog shows its values, with nothing to save.
    await page.goto("/en/risk/vulnerabilities");
    await page.getByRole("row").filter({ has: page.getByRole("cell") }).first().getByRole("button").first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toHaveCount(0);
    await expect(dialog.getByRole("textbox").first()).toBeDisabled();
    await dialog.getByRole("button", { name: "Close" }).first().click();
    console.assertClean();
  });

  test("is refused any change through the API, but may read", async ({ page }) => {
    expect((await page.request.get("/api/assets")).ok()).toBe(true);
    expect((await page.request.get("/api/team/tasks")).ok()).toBe(true);
    expect((await page.request.post("/api/vendors", { data: { name: "Refused Vendor" } })).status()).toBe(403);
    const [risk] = (await (await page.request.get("/api/risks")).json()) as { id: number }[];
    expect((await page.request.delete(`/api/risks/${risk.id}`)).status()).toBe(403);
    // Someone else's ticket: seen, but not changed or commented on.
    const tickets = (await (await page.request.get("/api/tickets")).json()) as { id: number }[];
    const mine = (await (await page.request.get("/api/tickets?mine=1")).json()) as { id: number }[];
    const theirs = tickets.find((t) => !mine.some((m) => m.id === t.id))!;
    expect((await page.request.get(`/api/tickets/${theirs.id}`)).ok()).toBe(true);
    expect((await page.request.patch(`/api/tickets/${theirs.id}`, { data: { priority: "high" } })).ok()).toBe(false);
    expect((await page.request.post(`/api/tickets/${theirs.id}/comments`, { data: { body: "Refused" } })).ok()).toBe(false);
    expect((await page.request.get("/api/settings/users")).status()).toBe(403);
  });

  test("raises a request of their own, which lists only theirs, and is never given work", async ({ page, browser }, info) => {
    const console = watchConsole(page);
    const subject = unique(info, "Board room screen");
    await page.goto("/en/requests");
    await page.getByRole("button", { name: "New request" }).last().click();
    await page.getByRole("radio", { name: /I need something/ }).click();
    await choose(page, "Issue type", "Other request");
    await choose(page, "Location", "Jeddah Head Office");
    await page.getByLabel("Subject").fill(subject);
    await page.getByLabel("What is happening?").fill("A screen for the board meeting, please.");
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByRole("heading", { name: subject })).toBeVisible();
    const id = Number(page.url().split("/").pop());
    // Their own: they may comment on it.
    expect((await page.request.post(`/api/tickets/${id}/comments`, { data: { body: "Thank you." } })).ok()).toBe(true);

    await page.goto("/en/requests");
    await expect(page.getByRole("row", { name: new RegExp(subject) })).toBeVisible();
    const mine = (await (await page.request.get("/api/tickets?mine=1")).json()) as { requesterName: string }[];
    expect(new Set(mine.map((t) => t.requesterName)).size).toBe(1);

    // IT cannot give them the ticket: they are not among the staff.
    const it = await as(browser, "it");
    const staff = (await (await it.page.request.get("/api/staff")).json()) as { role: string }[];
    expect(staff.length).toBeGreaterThan(0);
    expect(staff.some((s) => s.role === "executive")).toBe(false);
    await it.close();
    console.assertClean();
  });
});

test.describe("giving the Executive role", () => {
  test("is an Admin's alone", async ({ browser }) => {
    const itAdmin = await as(browser, "itAdmin");
    const users = (await (await itAdmin.page.request.get("/api/settings/users")).json()) as { id: string; email: string }[];
    const helpdesk = users.find((u) => u.email === "it@applus.test")!;
    expect((await itAdmin.page.request.patch(`/api/settings/users/${helpdesk.id}`, { data: { role: "executive" } })).status()).toBe(403);
    await itAdmin.close();
  });
});
