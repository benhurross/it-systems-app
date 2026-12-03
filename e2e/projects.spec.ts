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
  // The tasks open as a board; the phases are on the timeline.
  await expect(page.locator("[data-project-board]")).toBeVisible();
  await page.getByRole("radio", { name: "Timeline" }).click();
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
  await page.getByRole("radio", { name: "Timeline" }).click();
  await planning.getByRole("button", { name: "Site survey", exact: true }).click();
  const adminSheet = page.locator("[data-task-sheet]");
  await adminSheet.getByRole("button", { name: "Confirm" }).click();
  await expect(adminSheet).toContainText("confirmed it was done");
  await page.keyboard.press("Escape");
  await page.reload();
  // On the board it is done and confirmed; on the timeline its phase is finished.
  await expect(page.locator("[data-project-board] [data-column='done']")).toContainText("Site survey");
  await page.getByRole("radio", { name: "Timeline" }).click();
  await expect(planning).toContainText("1 of 1 tasks confirmed");
  await expect(planning).toContainText("Finished");

  // Its sections, in brief on the page, open in a panel from the side.
  const deliverablesTile = page.locator("[data-tile='deliverables']");
  await expect(deliverablesTile).toContainText("None listed yet");
  await deliverablesTile.click();
  const deliverables = page.getByRole("dialog", { name: "Deliverables" });
  for (const title of ["Access points installed", "Coverage report"]) {
    await deliverables.getByRole("button", { name: "Add deliverable" }).click();
    const add = page.getByRole("dialog", { name: "Add deliverable" });
    await add.getByLabel("Deliverable").fill(title);
    await add.getByRole("button", { name: "Save" }).click();
    await expect(add).toBeHidden();
  }
  await deliverables.getByRole("checkbox", { name: "Access points installed delivered" }).click();
  await expect(deliverables).toContainText("1 of 2 delivered");
  await page.keyboard.press("Escape");
  await expect(deliverablesTile).toContainText("1 of 2 delivered");

  const risksTile = page.locator("[data-tile='risks']");
  await expect(risksTile).toContainText("None open");
  await risksTile.click();
  const risks = page.getByRole("dialog", { name: "Risks and issues" });
  await risks.getByRole("button", { name: "Add risk" }).click();
  const risk = page.getByRole("dialog", { name: "Add risk" });
  await risk.getByLabel("Risk or issue").fill("Ceiling access needs a permit");
  await choose(page, "Level", "High");
  await risk.getByRole("button", { name: "Save" }).click();
  await expect(risk).toBeHidden();
  await expect(risks).toContainText("Ceiling access needs a permit");
  await page.keyboard.press("Escape");
  await expect(risksTile).toContainText("1 open");
  await expect(risksTile).toContainText("High");
  await expect(page.locator("[data-tile='people']")).toContainText("1 person");

  // Printed, it is the full report: every section, not the tiles.
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const report = page.locator("[data-project-print]");
  await expect(report.first()).toBeVisible();
  await expect(report.locator("[data-section='deliverables']")).toContainText("Coverage report");
  await expect(report.locator("[data-section='risks']")).toContainText("Ceiling access needs a permit");
  await expect(page.locator("[data-tiles]")).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(report).toHaveCount(0);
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

test("an evaluation: its owner writes the scope, scores the areas and records the recommendation; those on it post updates", async ({ page, browser }, info) => {
  const console = watchConsole(page);
  const name = unique(info, "Remote support tool evaluation");
  // Omar (IT staff) owns it; the Admin starts it.
  const [omar] = ((await (await page.request.get("/api/team/assignees")).json()) as { id: string; name: string }[]).filter((p) => p.name === "Omar Haddad");
  const made = await page.request.post("/api/projects", { data: { name, status: "active", type: "evaluation", ownerId: omar.id, phases: ["Planning"] } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id } = (await made.json()) as { id: number };

  const owner = await browser.newContext({ storageState: session("it") });
  const mine = await owner.newPage();
  const ownerConsole = watchConsole(mine);
  await mine.goto(`/en/projects/${id}`);
  await expect(mine.getByRole("heading", { name })).toBeVisible();
  // The owner changes it, but neither deletes it nor gives its tasks.
  await expect(mine.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  await expect(mine.getByRole("button", { name: "Add task" })).toHaveCount(0);
  await mine.getByRole("button", { name: "Edit" }).click();
  const dialog = mine.getByRole("dialog");
  await dialog.getByLabel("Purpose").fill("Choose a remote support tool for the service desk.");
  await dialog.getByLabel("In scope").fill("Unattended access\nSession recording");
  await dialog.getByLabel("Out of scope").fill("Mobile devices");
  await choose(mine, "Health", "At risk");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  // The page shows it in brief; each section opens in a panel from the side.
  await expect(mine.locator("[data-tile='purpose']")).toContainText("Choose a remote support tool for the service desk.");
  await expect(mine.locator("[data-tile='scope']")).toContainText("2 in scope · 1 out");
  await expect(mine.getByText("At risk", { exact: true })).toBeVisible();
  await mine.locator("[data-tile='scope']").click();
  const scope = mine.getByRole("dialog", { name: "Project scope" });
  await expect(scope).toContainText("Unattended access");
  await expect(scope).toContainText("Session recording");
  await expect(scope).toContainText("Mobile devices");
  await mine.keyboard.press("Escape");
  await expect(scope).toBeHidden();

  // Two areas, weighted and scored: (3x4 + 1x2) / 4 = 3.5 of 5, 70%.
  await expect(mine.locator("[data-tile='evaluation']")).toContainText("Not scored yet");
  await mine.locator("[data-tile='evaluation']").click();
  const evaluation = mine.locator("[data-section='evaluation']");
  for (const [area, weight, score] of [["Security", "×3 (important)", "4 – Good"], ["Price", "×1 (minor)", "2 – Weak"]] as const) {
    await evaluation.getByRole("button", { name: "Add area" }).click();
    const item = mine.getByRole("dialog", { name: "Add area" });
    await item.getByLabel("Area").fill(area);
    await item.getByLabel("What to review").fill(`How it does on ${area.toLowerCase()}`);
    await choose(mine, "Weight", weight);
    await choose(mine, "Score", score);
    await item.getByRole("button", { name: "Save" }).click();
    await expect(item).toBeHidden();
  }
  await expect(evaluation.locator("[data-score]")).toHaveText("Score 3.5 of 5 (70%)");
  await evaluation.getByRole("button", { name: "Record the recommendation" }).click();
  const decide = mine.getByRole("dialog", { name: "Recommendation" });
  await choose(mine, "Recommendation", "Adopt with conditions");
  await decide.getByLabel("Why (and any conditions)").fill("If the licence price holds");
  await decide.getByRole("button", { name: "Save" }).click();
  await expect(evaluation.locator("[data-recommendation]")).toContainText("Adopt with conditions");
  await mine.keyboard.press("Escape");
  await expect(evaluation).toBeHidden();
  await expect(mine.locator("[data-tile='evaluation']")).toContainText("3.5 of 5 (70%)");
  await expect(mine.locator("[data-tile='evaluation']")).toContainText("Adopt with conditions");
  // The decision is the latest news, under the summary.
  await expect(mine.locator("[data-latest-update='decision']")).toContainText("Recommendation: adopt with conditions. If the licence price holds");

  // An update from the owner, shown with the newest first.
  await mine.getByRole("button", { name: "All updates (1)" }).click();
  const updates = mine.getByRole("dialog", { name: "Updates and decisions" });
  await updates.getByLabel("New update").fill("Vendor demo booked for Sunday");
  await updates.getByRole("button", { name: "Post" }).click();
  await expect(updates.locator("[data-update]").first()).toContainText("Vendor demo booked for Sunday");
  await mine.keyboard.press("Escape");
  await expect(mine.locator("[data-latest-update='update']")).toContainText("Vendor demo booked for Sunday");
  ownerConsole.assertClean();
  await owner.close();

  // The list shows its type and score.
  await page.goto("/en/projects");
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Evaluation · 70%");
  console.assertClean();
});
