import { expect, test } from "@playwright/test";
import { session } from "./env";
import { watchConsole } from "./helpers";

test.describe("reports", () => {
  test.use({ storageState: session("admin") });

  test("a report is chosen by category and period, downloads as a PDF or a workbook, and is listed", async ({ page }) => {
    const console = watchConsole(page);
    await page.goto("/en/reports");
    await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
    await expect(page.getByText("Reports available")).toBeVisible();

    // The period: last month, as a quick choice.
    await page.getByRole("combobox", { name: "Period" }).click();
    await page.getByRole("option", { name: "Last month" }).click();

    await page.getByRole("button", { name: /^Service desk/ }).click();
    const sheet = page.getByRole("dialog", { name: "Service desk" });
    await expect(sheet.locator("[data-report]")).toHaveCount(5);
    const pdf = page.waitForEvent("download");
    await sheet.getByRole("link", { name: "Service desk tickets as a PDF" }).click();
    const file = await pdf;
    expect(file.suggestedFilename()).toMatch(/^Service desk tickets \d{4}-\d{2}-01 to \d{4}-\d{2}-\d{2}\.pdf$/);
    const xlsx = page.waitForEvent("download");
    await sheet.getByRole("link", { name: "Changes as an Excel workbook" }).click();
    expect((await xlsx).suggestedFilename()).toMatch(/^Changes .*\.xlsx$/);
    await page.keyboard.press("Escape");

    // Both are listed under Recent reports (others' too, made meanwhile).
    const recent = page.locator("[data-recent-reports]");
    await expect(recent.getByRole("row").filter({ hasText: "Changes" }).first()).toBeVisible({ timeout: 10_000 });
    await expect(recent.getByRole("row").filter({ hasText: "Service desk tickets" }).first()).toBeVisible();

    // Chosen dates: a start after the end is refused.
    await page.getByRole("combobox", { name: "Period" }).click();
    await page.getByRole("option", { name: "Choose the dates" }).click();
    await page.getByLabel("From", { exact: true }).fill("2026-09-30");
    await page.getByLabel("To", { exact: true }).fill("2026-09-01");
    await expect(page.getByText("Choose a start date on or before the end date.")).toBeVisible();
    console.assertClean();
  });

  test("an Executive makes them too, Team performance included", async ({ browser }) => {
    const context = await browser.newContext({ storageState: session("executive") });
    const page = await context.newPage();
    await page.goto("/en/reports");
    await page.getByRole("button", { name: /^Management/ }).click();
    await expect(page.getByRole("dialog").locator("[data-report=team]")).toBeVisible();
    const res = await page.request.get("/api/reports/summary?from=2026-01-01&to=2026-03-31&format=pdf");
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toBe("application/pdf");
    await context.close();

    // IT staff have no Team performance report.
    const staff = await browser.newContext({ storageState: session("it") });
    expect((await staff.request.get("/api/reports/team?from=2026-01-01&to=2026-03-31&format=pdf")).status()).toBe(403);
    await staff.close();
  });
});
