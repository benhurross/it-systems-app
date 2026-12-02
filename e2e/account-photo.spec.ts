import { expect, test } from "@playwright/test";
import { session } from "./env";
import { png, signedOut, signIn, unique, watchConsole } from "./helpers";

// Each test changes the photo of an account of its own, so the shared accounts keep their initials.
test.use({ storageState: session("admin") });

const PASSWORD = "Photo-Test-Pass-12";

test("a person adds a photo to their name badge, places it in the circle, and removes it again", async ({ page: admin, browser }, info) => {
  const name = unique(info, "Photo Person");
  const email = `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@applus.test`;
  const made = await admin.request.post("/api/settings/users", { data: { name, email, password: PASSWORD, role: "it_staff", employeeId: null } });
  expect(made.ok(), await made.text()).toBe(true);

  const context = await signedOut(browser);
  const page = await context.newPage();
  await signIn(page, email, PASSWORD);
  await expect(page).not.toHaveURL(/sign-in/);
  const console = watchConsole(page);
  const badge = page.getByRole("button", { name });
  // Initials until there is a photo.
  await expect(badge).toContainText("PP");
  await expect(badge.locator("img")).toHaveCount(0);

  await badge.click();
  await page.getByRole("menuitem", { name: "Change photo" }).click();
  const dialog = page.getByRole("dialog", { name: "Your photo" });
  await expect(dialog.getByRole("button", { name: "Save photo" })).toBeDisabled();
  // A wide photo: it is cropped to the circle, moved with the keyboard and zoomed.
  await dialog.getByLabel("Choose a photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png(600, 400)) });
  const frame = dialog.getByRole("group", { name: /Photo position/ });
  await frame.focus();
  await page.keyboard.press("ArrowRight");
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await dialog.getByRole("button", { name: "Save photo" }).click();
  await expect(page.getByText("Your photo is saved.")).toBeVisible();
  await expect(dialog).toBeHidden();

  const photo = badge.locator("img");
  await expect(photo).toHaveAttribute("src", /^\/api\/users\/[^/]+\/photo\?v=[0-9a-f]{12}$/);
  await expect(photo).toBeVisible();
  const served = await page.request.get((await photo.getAttribute("src"))!);
  expect(served.headers()["content-type"]).toBe("image/jpeg");

  // Still there after a reload.
  await page.reload();
  await expect(page.getByRole("button", { name }).locator("img")).toBeVisible();

  // The photo is beside their name across the app: a ticket assigned to them, and the audit log.
  const me = (await made.json()) as { id: string };
  const [someone] = (await (await admin.request.get("/api/employees")).json()) as { id: number }[];
  const subject = unique(info, "Photo ticket");
  const ticket = await admin.request.post("/api/tickets", {
    data: { type: "request", subject, description: "For the photo test.", issueType: "internet", location: "jeddah", priority: "low", requesterId: someone.id, assigneeId: me.id },
  });
  expect(ticket.ok(), await ticket.text()).toBe(true);
  await admin.goto(`/en/tickets?q=${encodeURIComponent(subject)}`);
  const row = admin.getByRole("row").filter({ hasText: subject });
  await expect(row.locator("[data-person-avatar] img")).toHaveAttribute("src", /^\/api\/users\/[^/]+\/photo\?v=/);
  // The cell's text is the name alone: the initials are only drawn.
  await expect(row.getByRole("cell", { name, exact: true })).toBeVisible();
  await admin.goto(`/en/settings/audit?q=${encodeURIComponent("Changed their account photo")}`);
  await expect(admin.getByRole("row").filter({ hasText: name }).first().locator("[data-person-avatar] img")).toBeVisible();

  // Not an image: refused before anything is sent.
  await page.getByRole("button", { name }).click();
  await page.getByRole("menuitem", { name: "Change photo" }).click();
  await dialog.getByLabel("Choose another photo").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(dialog.getByRole("alert")).toHaveText("That is not a photo this can use: choose a JPEG or PNG.");

  await dialog.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("Your photo is removed: your initials show instead.")).toBeVisible();
  await expect(page.getByRole("button", { name }).locator("img")).toHaveCount(0);
  await expect(page.getByRole("button", { name })).toContainText("PP");
  console.assertClean();
  await context.close();
});
