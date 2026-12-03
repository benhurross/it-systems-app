import { expect, test } from "@playwright/test";
import { session } from "./env";
import { unique, watchConsole } from "./helpers";

// A task given by the manager rings the member's bell; opening it goes to the task and reads it;
// "Mark all as read" clears the count.

test.use({ storageState: session("admin") });

test("the bell lists what happened to you, opens it and marks it read", async ({ page, browser }, info) => {
  const title = unique(info, "Check the UPS batteries");
  for (const what of [title, `${title} (spare)`]) {
    await page.goto("/en/team?tab=board");
    await page.getByRole("button", { name: "New task" }).click();
    const dialog = page.getByRole("dialog", { name: "New task" });
    await dialog.getByLabel("Title").fill(what);
    await dialog.getByRole("combobox", { name: "For" }).click();
    await page.getByRole("option", { name: "Omar Haddad", exact: true }).click();
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Task saved.")).toBeVisible();
  }

  const member = await browser.newContext({ storageState: session("it") });
  const omar = await member.newPage();
  const console = watchConsole(omar);
  await omar.goto("/en/home");
  const bell = omar.locator("[data-notification-bell]");
  await expect(bell).toHaveAccessibleName(/Notifications, \d+ unread/);
  await bell.click();
  const panel = omar.getByRole("dialog", { name: "Notifications" });
  const item = panel.getByRole("link").filter({ hasText: `Sara Al-Harbi gave you a task: ${title}` }).filter({ hasNotText: "(spare)" });
  await expect(item).toContainText("Unread");
  await item.click();
  await expect(omar).toHaveURL(/\/en\/my-work\?task=\d+/);
  await expect(omar.locator("[data-task-sheet]")).toContainText(title);

  // Read now; the spare one, and any others, go with one click.
  await omar.keyboard.press("Escape");
  await bell.click();
  await expect(item).not.toContainText("Unread");
  await panel.getByRole("button", { name: "Mark all as read" }).click();
  await expect(bell).toHaveAccessibleName("Notifications, none unread");
  await expect(panel.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
  console.assertClean();
  await member.close();
});
