import { expect, test, type TestInfo } from "@playwright/test";
import { session } from "./env";
import { choose, unique, watchConsole, xlsxFile } from "./helpers";

/** Browsers run side by side, so each places its risk in a square no other test uses. */
const square = (info: TestInfo) =>
  [
    { likelihood: "5 - Almost certain", impact: "1 - Negligible", cell: "Likelihood 5, impact 1" },
    { likelihood: "1 - Rare", impact: "5 - Severe", cell: "Likelihood 1, impact 5" },
    { likelihood: "1 - Rare", impact: "1 - Negligible", cell: "Likelihood 1, impact 1" },
  ][["chromium", "firefox", "webkit"].indexOf(info.project.name)];

test.use({ storageState: session("it") });

test("a new risk lands on the heatmap and leaves it once closed", async ({ page }, info) => {
  const console = watchConsole(page);
  const title = unique(info, "Courier loses backup tapes");
  const { likelihood, impact, cell } = square(info);
  await page.goto("/en/risk");
  await expect(page).toHaveURL(/\/en\/risk\/register$/);
  await expect(page.getByRole("button", { name: `${cell}. Open risks: 0` })).toBeVisible();

  await page.getByRole("button", { name: "Log risk" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Risk", { exact: true }).fill(title);
  await choose(page, "Category", "Business continuity");
  await choose(page, "Likelihood", likelihood);
  await choose(page, "Impact", impact);
  await dialog.getByLabel("Description").fill("Tapes travel off site with a courier and are not encrypted.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: new RegExp(`^${cell}\\. Open risks: 1 `) }).click();
  await expect(page.getByText(`Showing ${cell.toLowerCase()}`)).toBeVisible();
  const rows = page.getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(title);

  await rows.first().getByRole("button", { name: title }).click();
  await choose(page, "Status", "Closed");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${cell}\\. Open risks: 0 `) })).toBeVisible();
  console.assertClean();
});

test("vulnerabilities past their deadline are flagged overdue", async ({ page }, info) => {
  const title = unique(info, "Old SSH version on the NVR");
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await page.goto("/en/risk/vulnerabilities");
  await page.getByRole("button", { name: "Log vulnerability" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Vulnerability", { exact: true }).fill(title);
  await choose(page, "Severity", "High");
  await dialog.getByLabel("Fix by").fill(yesterday);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("switch", { name: "Overdue only" }).click();
  const rows = page.getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(rows.filter({ hasText: title })).toContainText("Overdue");
  await expect(rows.filter({ hasNotText: "Overdue" })).toHaveCount(0);
});

test.describe("patch management", () => {
  test.use({ storageState: session("it") });

  test("a patch log is imported from Excel, then a check is logged, changed and deleted", async ({ page }, info) => {
    const console = watchConsole(page);
    const tag = unique(info, "Mail Server");
    const head = ["Check Date", "Server Name", "Updates Found", "KB / Update Details", "Backup Verified", "Patch Status", "Reboot Required", "Post-Patch Check", "Evidence"];
    const file = xlsxFile("patch-log.xlsx", [
      head,
      ["2026-09-03", tag, "Yes", "Security Intelligence Update – KB2267602", "Pending", "Pending", "Pending", "Pending", "Screenshot – 03-Sep-2026"],
      ["2026-09-10", `${tag} B`, "Yes", "KB5126052; KB5124008", "N/A", "Completed", "Yes", "Healthy", "Restart required"],
      ["", `${tag} C`, "No", "No updates available", "N/A", "Up to Date", "No", "Healthy", "Screenshot"],
    ]);

    await page.goto("/en/risk/vulnerabilities");
    await page.getByRole("link", { name: "Patch management" }).click();
    await expect(page).toHaveURL(/\/en\/risk\/patches$/);
    await page.getByRole("button", { name: "Import from Excel" }).click();
    const dialog = page.getByRole("dialog", { name: "Import from Excel" });
    await dialog.getByLabel("Patch log (.xlsx)").setInputFiles(file);
    await dialog.getByRole("button", { name: "Check the file" }).click();
    await expect(dialog.locator("[data-import-plan]")).toContainText("3 checks to add.");
    await dialog.getByRole("button", { name: "Import 3 checks" }).click();
    await expect(page.getByText("3 checks imported.")).toBeVisible();
    const row = (server: string) => page.getByRole("row").filter({ has: page.getByRole("button", { name: server, exact: true }) });
    await expect(row(tag)).toContainText("Pending");
    await expect(row(`${tag} B`)).toContainText("Completed");
    // The blank date took the one above it.
    await expect(row(`${tag} C`)).toContainText("10 Sept 2026");
    // Again: nothing new.
    await page.getByRole("button", { name: "Import from Excel" }).click();
    await dialog.getByLabel("Patch log (.xlsx)").setInputFiles(file);
    await dialog.getByRole("button", { name: "Check the file" }).click();
    await expect(dialog.locator("[data-import-plan]")).toContainText("Nothing new to add.");
    await expect(dialog.locator("[data-import-plan]")).toContainText("3 are already here and will be left out.");
    await page.keyboard.press("Escape");

    // The pending one is patched: changed in its form.
    await row(tag).getByRole("button", { name: tag, exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit patch check" });
    await choose(page, "Patch status", "Completed");
    await choose(page, "Post-patch check", "Healthy");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toBeHidden();
    await expect(row(tag)).toContainText("Completed");
    await expect(row(tag)).toContainText("Healthy");

    // Logged by hand, then deleted.
    await page.getByRole("button", { name: "Log patch check" }).click();
    const add = page.getByRole("dialog", { name: "Log patch check" });
    await add.getByLabel("Server", { exact: true }).fill(`${tag} D`);
    await add.getByLabel("KB / update details").fill("KB5000001");
    await add.getByRole("button", { name: "Save" }).click();
    await expect(add).toBeHidden();
    await row(`${tag} D`).getByRole("button", { name: `${tag} D`, exact: true }).click();
    await page.getByRole("dialog", { name: "Edit patch check" }).getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(row(`${tag} D`)).toHaveCount(0);
    console.assertClean();
  });
});
