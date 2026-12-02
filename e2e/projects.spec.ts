import { expect, test } from "@playwright/test";
import { session } from "./env";
import { choose, unique, watchConsole } from "./helpers";

// An Admin plans a project in phases and gives its tasks; the member does theirs in My work; the
// phase and the project move on as tasks are confirmed. Only those on a project see it.

test.use({ storageState: session("admin") });

test("a project in phases: its tasks are Team tasks on a timeline, done by the member and confirmed", async ({ page, browser }, info) => {
  const console = watchConsole(page);
  const name = unique(info, "Wi-Fi refresh");
  await page.goto("/en/projects");
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Project", { exact: true }).fill(name);
  await choose(page, "Status", "Active");
  await dialog.getByLabel("Start date").fill("2026-12-01");
  await dialog.getByLabel("Due date").fill("2027-01-19");
  // The usual phases, to change: one renamed, one removed, one added.
  const phases = dialog.locator("[data-starting-phases]");
  await expect(phases.getByRole("textbox")).toHaveCount(5);
  await expect(phases.getByRole("textbox").first()).toHaveValue("Planning");
  await phases.getByLabel("Phase 5").fill("Go-live");
  await phases.getByRole("button", { name: "Remove Procurement" }).click();
  await phases.getByRole("button", { name: "Add phase" }).click();
  await phases.getByLabel("Phase 5").fill("Training");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/en\/projects\/\d+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  const timeline = page.locator("[data-timeline]");
  for (const phase of ["Planning", "Implementation", "Testing", "Go-live", "Training"]) await expect(timeline.getByRole("region", { name: phase })).toBeVisible();
  await expect(timeline.getByRole("region", { name: "Procurement" })).toHaveCount(0);

  // A task in Planning: the form starts in that phase, with its dates.
  const planning = timeline.getByRole("region", { name: "Planning" });
  await planning.getByRole("button", { name: "Add a task to Planning" }).click();
  const taskDialog = page.getByRole("dialog", { name: "New task" });
  await taskDialog.getByLabel("Title").fill("Site survey");
  await taskDialog.getByRole("combobox", { name: "For" }).click();
  await page.getByRole("option", { name: "Omar Haddad", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(taskDialog.getByRole("combobox", { name: "Phase" })).toContainText("Planning");
  // Due after the phase ends: refused on the field.
  await taskDialog.getByLabel(/^Due/).fill("2027-01-15");
  await taskDialog.getByRole("button", { name: "Save" }).click();
  await expect(taskDialog.getByText("The task's dates must fall within its phase's dates.")).toBeVisible();
  await taskDialog.getByLabel(/^Due/).fill("2026-12-05");
  await taskDialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Task saved.")).toBeVisible();
  await expect(planning).toContainText("Site survey");
  await expect(planning).toContainText("0 of 1 tasks confirmed");

  // Omar: the project is his to see; the task is in My work, with its project and phase.
  const member = await browser.newContext({ storageState: session("it") });
  const mine = await member.newPage();
  await mine.goto("/en/projects");
  await expect(mine.getByRole("row").filter({ hasText: name })).toBeVisible();
  await expect(mine.getByRole("button", { name: "New project" })).toHaveCount(0);
  await mine.goto("/en/my-work");
  const card = mine.locator("[data-task]").filter({ hasText: "Site survey" }).filter({ hasText: `${name} · Planning` });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Site survey", exact: true }).click();
  const sheet = mine.locator("[data-task-sheet]");
  await sheet.getByRole("button", { name: "Mark done" }).click();
  await sheet.getByRole("button", { name: "Mark done" }).click();
  await expect(sheet).toContainText("marked it done");
  await member.close();

  // The Admin confirms it from the project: the phase is finished.
  await page.reload();
  await planning.getByRole("button", { name: "Site survey", exact: true }).click();
  const adminSheet = page.locator("[data-task-sheet]");
  await adminSheet.getByRole("button", { name: "Confirm" }).click();
  await expect(adminSheet).toContainText("confirmed it was done");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(planning).toContainText("1 of 1 tasks confirmed");
  await expect(planning).toContainText("Finished");
  console.assertClean();
});

test("a project is seen only by the Admins and those on it; only an Admin changes it", async ({ page, browser }, info) => {
  const name = unique(info, "Hidden project");
  const made = await page.request.post("/api/projects", { data: { name, status: "planned", phases: ["Planning"] } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = (await made.json()) as { id: number };

  const itAdmin = await browser.newContext({ storageState: session("itAdmin") });
  const other = await itAdmin.newPage();
  expect((await other.request.get(`/api/projects/${id}`)).status()).toBe(404);
  expect((await other.request.post("/api/projects", { data: { name: "Mine", status: "planned" } })).status()).toBe(403);
  await other.goto("/en/projects");
  await expect(other.getByRole("button", { name: "New project" })).toHaveCount(0);
  await expect(other.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  await itAdmin.close();
});
