import { describe, expect, it } from "vitest";
import { navFor } from "@/lib/nav";
import { can, canEdit, isReadOnly } from "@/lib/permissions";
import { userCreate } from "@/lib/schemas";
import { nextStatuses } from "@/lib/workflows";

describe("the Executive role", () => {
  it("sees what an Admin sees but Settings, and changes only its own requests", () => {
    expect(isReadOnly("executive")).toBe(true);
    expect(["manager", "it", "request"].every((a) => can("executive", a as "it"))).toBe(true);
    expect(can("executive", "settings")).toBe(false);
    expect(canEdit("executive", "it")).toBe(false);
    expect(canEdit("executive", "manager")).toBe(false);
    expect(canEdit("executive", "request")).toBe(true);
    expect(canEdit("admin", "it")).toBe(true);
    // Their tickets move as a requester's do: only confirming or reopening a resolution.
    expect(nextStatuses("executive", "open")).toEqual([]);
    expect(nextStatuses("executive", "resolved")).toEqual(["closed", "open"]);
  });

  it("has IT and Team Management in the menu, with their requests, but no Settings or My work", () => {
    const items = navFor("executive").flatMap((g) => g.items.map((i) => i.key));
    expect(items).toEqual(expect.arrayContaining(["dashboard", "tickets", "assets", "team", "finance", "risk", "myRequests", "newRequest"]));
    for (const hidden of ["settings", "myWork", "home"]) expect(items).not.toContain(hidden);
    // Knowledge once only: under Service desk.
    expect(items.filter((k) => k === "knowledge")).toHaveLength(1);
    // IT staff keep theirs as before.
    expect(navFor("it_staff").flatMap((g) => g.items.map((i) => i.key))).toContain("myWork");
    expect(navFor("employee").flatMap((g) => g.items.map((i) => i.key))).toEqual(expect.arrayContaining(["home", "myRequests", "knowledge"]));
  });

  it("is linked to an employee, to raise requests as themselves", () => {
    const account = { name: "Board Member", email: "board@applus.test", role: "executive", password: "Long-Enough-Pass-1" };
    expect(userCreate.safeParse({ ...account, employeeId: null }).success).toBe(false);
    expect(userCreate.safeParse({ ...account, employeeId: 4 }).success).toBe(true);
  });
});
