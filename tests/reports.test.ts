import { unzipSync, strFromU8 } from "fflate";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { REPORT_KEYS } from "@/lib/reports";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const { makeReport, reportsOverview } = await import("@/server/services/reports");
const { BUILDERS } = await import("@/server/reports/catalog");

const RANGE = { from: "2026-07-01", to: "2026-09-30" };

let admin: Awaited<ReturnType<typeof asUser>>;
let staff: Awaited<ReturnType<typeof asUser>>;
let chief: Awaited<ReturnType<typeof asUser>>;
beforeAll(async () => {
  await seedDemo(NOW);
  [admin, staff, chief] = await Promise.all([asUser("admin@applus.test"), asUser("it@applus.test"), asUser("exec@applus.test")]);
}, 180_000);

describe("reports", () => {
  it("each has figures or tables, from the seeded data", async () => {
    for (const key of REPORT_KEYS) {
      const doc = await BUILDERS[key](RANGE);
      expect(doc.title, key).toBeTruthy();
      expect(doc.blocks.length, key).toBeGreaterThan(0);
      for (const block of doc.blocks) {
        if (block.kind === "table") for (const row of block.table.rows) expect(row, `${key}: ${block.table.title}`).toHaveLength(block.table.columns.length);
      }
    }
    const tickets = await BUILDERS.tickets(RANGE);
    const first = tickets.blocks[0];
    expect(first.kind === "stats" && first.stats.find((s) => s.label === "Tickets opened")?.value).not.toBe("0");
  }, 120_000);

  it("are made as a PDF and as a workbook, and each making is listed", async () => {
    const pdf = await makeReport("summary", RANGE, "pdf", admin);
    expect(new TextDecoder().decode(pdf.bytes.slice(0, 5))).toBe("%PDF-");
    expect(pdf.name).toBe("IT summary 2026-07-01 to 2026-09-30.pdf");
    const xlsx = await makeReport("tickets", RANGE, "xlsx", admin);
    const files = unzipSync(new Uint8Array(xlsx.bytes));
    const book = strFromU8(files["xl/workbook.xml"]);
    expect(book).toContain('name="Summary"');
    expect(book).toContain('name="By issue type"');
    // A report of things as they stand is named by the day it stands at.
    expect((await makeReport("assets", RANGE, "pdf", admin)).name).toBe("Asset inventory 2026-09-30.pdf");

    const overview = await reportsOverview(admin);
    expect(overview.recent.slice(0, 3).map((r) => r.report)).toEqual(["assets", "tickets", "summary"]);
    expect(overview.recent[0].userName).toBe(admin.name);
  }, 120_000);

  it("every report renders in both formats", async () => {
    for (const key of REPORT_KEYS) {
      for (const format of ["pdf", "xlsx"] as const) {
        const file = await makeReport(key, RANGE, format, admin);
        expect(file.bytes.length, `${key} ${format}`).toBeGreaterThan(1000);
      }
    }
  }, 240_000);

  it("Team performance is the manager's: an Executive sees it, IT staff do not", async () => {
    expect((await reportsOverview(staff)).available).not.toContain("team");
    await expect(makeReport("team", RANGE, "pdf", staff)).rejects.toMatchObject({ status: 403 });
    expect((await reportsOverview(chief)).available).toContain("team");
    expect((await makeReport("team", RANGE, "xlsx", chief)).bytes.length).toBeGreaterThan(1000);
    // Nor is a past made by them listed for IT staff.
    expect((await reportsOverview(staff)).recent.some((r) => r.report === "team")).toBe(false);
  }, 60_000);

  it("refuses a range that ends before it starts, or runs past three years", async () => {
    await expect(makeReport("tickets", { from: "2026-09-30", to: "2026-09-01" }, "pdf", admin)).rejects.toMatchObject({ status: 400 });
    await expect(makeReport("tickets", { from: "2020-01-01", to: "2026-09-01" }, "pdf", admin)).rejects.toMatchObject({ status: 400 });
  });
});
