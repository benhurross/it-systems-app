import { expect, test } from "@playwright/test";
import { fakeAmi } from "../tests/helpers/fake-ami";
import { session } from "./env";
import { watchConsole } from "./helpers";

// IT connect the phone system (a stand-in for Elastix's Manager Interface) in Settings → Telephony;
// Network → Telephony then lists each extension with its phonebook name, address, model and state.

test.use({ storageState: session("admin") });

test("the phone system is connected, and its phones show with their names, addresses and state", async ({ page }) => {
  const console = watchConsole(page);
  const ami = await fakeAmi({
    phones: [
      { extension: "101", name: "Front Desk", ip: "192.168.220.21", agent: "Yealink SIP-T21P_E2" },
      // Behind a router doing NAT: the phone system sees the router; the card shows the phone's own address.
      { extension: "102", name: "Server Room", ip: "192.168.220.22", nat: "192.168.1.98", status: "UNREACHABLE" },
      { extension: "103", name: "Spare", ip: null },
    ],
  });
  try {
    // Before it is connected, the page says where to do it.
    await page.goto("/en/network/telephony");
    await expect(page.getByText("The phone system is not connected yet")).toBeVisible();
    await page.getByRole("link", { name: "Connect the phone system" }).click();
    await expect(page).toHaveURL(/\/en\/settings\/telephony$/);

    await page.getByLabel("Phone system address").fill("127.0.0.1");
    await page.getByLabel("Port").fill(String(ami.port));
    await page.getByLabel("AMI user name").fill("itapp");
    await page.getByLabel("AMI password").fill("wrong");
    await page.getByRole("button", { name: "Test the connection" }).click();
    await expect(page.getByText(/refused the sign-in/)).toBeVisible();
    await page.getByLabel("AMI password").fill("s3cret");
    await page.getByRole("button", { name: "Test the connection" }).click();
    await expect(page.getByText("Connected: 3 extensions, 1 online.")).toBeVisible();
    await page.getByRole("switch", { name: "Read the phone system" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
    await expect(page.getByLabel("AMI password")).toHaveValue("");
    // Kept, never shown again.
    await expect.poll(async () => ((await (await page.request.get("/api/settings/telephony")).json()) as { hasPassword: boolean }).hasPassword).toBe(true);

    await page.goto("/en/network/telephony");
    await page.getByRole("button", { name: "Refresh now" }).click();
    await expect(page.getByText("Read 3 extensions from the phone system.")).toBeVisible();
    // Cards first, by extension: each framed in its state's colour.
    const cards = page.locator("[data-phone-cards] [data-phone]");
    await expect(cards).toHaveCount(3);
    await expect(cards.nth(0)).toHaveAttribute("data-phone", "101");
    const card = (ext: string) => page.locator(`[data-phone='${ext}']`);
    await expect(card("101")).toContainText("Front Desk");
    await expect(card("101")).toContainText("192.168.220.21");
    await expect(card("101")).toHaveAttribute("data-state", "online");
    await expect(card("102")).toContainText("Not answering");
    await expect(card("103")).toContainText("Not registered");
    // The status filter works on the cards too.
    await page.getByRole("button", { name: "Status" }).click();
    await page.getByRole("menuitemcheckbox", { name: /Not answering/ }).click();
    await page.keyboard.press("Escape");
    await expect(cards).toHaveCount(1);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(cards).toHaveCount(3);

    // A card opens the phone in full; the server room's phone is made important there.
    await card("102").click();
    const sheet = page.locator("[data-phone-sheet]");
    await expect(sheet).toContainText("192.168.220.22");
    await expect(sheet).toContainText("Reaches Elastix through192.168.1.98");
    await sheet.getByRole("button", { name: "Mark as important" }).click();
    await expect(sheet.getByRole("button", { name: /Important: IT is told/ })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");

    // The table, remembered for the next visit.
    await page.getByRole("radio", { name: "Table" }).click();
    const row = (ext: string) => page.getByRole("row").filter({ has: page.getByRole("cell", { name: ext, exact: true }) });
    await expect(row("101")).toContainText("Yealink SIP-T21P_E2");
    await expect(row("101")).toContainText("Online");
    await expect(row("102").getByRole("button", { name: /Extension 102 is important/ })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(row("103")).toContainText("Not registered");
  } finally {
    // Disconnected again, so no other test reads a phone system that is gone.
    await page.request.put("/api/settings/telephony", { data: { enabled: false, host: "", port: 5038, username: "", password: null, subnet: "" } });
    await ami.close();
  }
  console.assertClean();
});
