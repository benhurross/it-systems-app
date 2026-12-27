import { eq } from "drizzle-orm";
import writeXlsxFile from "write-excel-file/node";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { patchKey, readDate, readPatchSheet } from "@/lib/patch-import";
import { patchCheckInput } from "@/lib/schemas";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const patches = await import("@/server/services/patches");

const HEAD = ["Check Date", "Server Name", "Updates Found", "KB / Update Details", "Backup Verified", "Patch Status", "Reboot Required", "Post-Patch Check", "Evidence"];
// Invented servers, laid out as a patch log kept in Excel: the last two share the date above (a merged cell).
const ROWS: (string | Date | null)[][] = [
  HEAD,
  [new Date("2026-09-03T00:00:00Z"), "Mail Server", "Yes", "Security Intelligence Update – KB2267602", "Pending", "Pending", "Pending", "Pending", "Screenshot – 03-Sep-2026 3:34 PM"],
  [new Date("2026-09-03T00:00:00Z"), "File Server", "No", "No updates available; device is up to date.", "N/A", "Up to Date", "No", "Healthy", "Screenshot – 03-Sep-2026 3:39 PM"],
  [new Date("2026-09-10T00:00:00Z"), "IT Laptop", "Yes", "KB5126052; KB5124008, installed and pending restart.", "N/A", "Completed", "Yes", "Healthy", "Restart required"],
  [new Date("2026-12-26T00:00:00Z"), "Virtual hosts", null, "Vendor review only.", null, "Pending", null, null, "Email excerpt"],
  [null, "Router – Head Office", "Yes", "Firmware upgraded.", null, "Completed", null, "Pending", "Email confirming the upgrade"],
  [null, "Router – Branch", "Yes", "Firmware upgraded.", null, "Completed", null, "Pending", "Email confirming the upgrade"],
  [null, null, null, null, null, null, null, null, null],
  ["2026-12-27", "", "Yes", "No server written", null, "Pending", null, null, null],
];

describe("reading a patch log", () => {
  it("reads each column by its heading and each word as the app's value", () => {
    const { checks, problems } = readPatchSheet(ROWS);
    expect(checks.map((c) => [c.checkDate, c.server, c.updatesFound, c.backupVerified, c.status, c.rebootRequired, c.postCheck])).toEqual([
      ["2026-09-03", "Mail Server", true, "pending", "pending", "pending", "pending"],
      ["2026-09-03", "File Server", false, "na", "up_to_date", "no", "healthy"],
      ["2026-09-10", "IT Laptop", true, "na", "completed", "yes", "healthy"],
      ["2026-12-26", "Virtual hosts", null, null, "pending", null, null],
      // A blank date takes the one above it.
      ["2026-12-26", "Router – Head Office", true, null, "completed", null, "pending"],
      ["2026-12-26", "Router – Branch", true, null, "completed", null, "pending"],
    ]);
    expect(checks[0]).toMatchObject({ details: "Security Intelligence Update – KB2267602", evidence: "Screenshot – 03-Sep-2026 3:34 PM" });
    expect(problems).toEqual([{ row: 9, problem: "noServer" }]);
    expect(readPatchSheet([["Name", "Notes"]]).problems).toEqual([{ row: 1, problem: "noHeadings" }]);
  });

  it("reads dates as Excel and people write them", () => {
    expect(readDate("03-Sep-2026")).toBe("2026-09-03");
    expect(readDate("3 September 2026")).toBe("2026-09-03");
    expect(readDate("03/09/2026")).toBe("2026-09-03");
    expect(readDate(46268)).toBe("2026-09-03");
    expect(readDate("soon")).toBeNull();
    expect(patchKey({ checkDate: "2026-09-03", server: " Mail  Server", details: "KB1" })).toBe(patchKey({ checkDate: "2026-09-03", server: "mail server", details: "kb1" }));
  });
});

let it_: Awaited<ReturnType<typeof asUser>>;
beforeAll(async () => {
  await seedDemo(NOW);
  it_ = await asUser("it@applus.test");
}, 120_000);

const workbook = async () => {
  const data = ROWS.map((r) => r.map((v) => (v === null ? null : v instanceof Date ? { value: v, type: Date, format: "yyyy-mm-dd" } : { value: v })));
  return new Uint8Array(await writeXlsxFile(data as never).toBuffer());
};

describe("patch checks", () => {
  it("are imported from Excel once: checked first, then added, and not again", async () => {
    const file = { name: "patch-log.xlsx", bytes: await workbook() };
    expect(await patches.importPatchChecks(file, false, it_)).toEqual({ add: 6, already: 0, problems: [{ row: 9, problem: "noServer" }], applied: false });
    expect(await patches.listPatchChecks()).toEqual([]);
    expect(await patches.importPatchChecks(file, true, it_)).toMatchObject({ add: 6, applied: true });
    const list = await patches.listPatchChecks();
    // Newest first; the three sharing the merged date keep it.
    expect(list.map((c) => c.checkDate)).toEqual(["2026-12-26", "2026-12-26", "2026-12-26", "2026-09-10", "2026-09-03", "2026-09-03"]);
    expect(list[0].checkDate).toBe("2026-12-26");
    expect(await patches.importPatchChecks(file, true, it_)).toMatchObject({ add: 0, already: 6 });
    await expect(patches.importPatchChecks({ name: "x.xlsx", bytes: new TextEncoder().encode("not a workbook") }, false, it_)).rejects.toMatchObject({ status: 400 });
  });

  it("are logged, changed and deleted by IT, linked to an asset when named", async () => {
    const [asset] = await db.select().from(s.assets).limit(1);
    const made = await patches.createPatchCheck(
      { checkDate: "2026-12-27", server: "Backup Server", assetId: asset.id, updatesFound: true, details: "KB5000001", backupVerified: "yes", status: "pending", rebootRequired: null, postCheck: null, evidence: "" },
      it_,
    );
    const changed = await patches.updatePatchCheck(made.id, patchCheckInput.parse({ ...made, status: "completed", rebootRequired: "yes", postCheck: "healthy" }), it_);
    expect(changed).toMatchObject({ status: "completed", rebootRequired: "yes", postCheck: "healthy" });
    const listed = (await patches.listPatchChecks()).find((c) => c.id === made.id)!;
    expect(listed).toMatchObject({ assetName: asset.name, files: 0 });
    await patches.deletePatchCheck(made.id, it_);
    expect(await db.select().from(s.patchChecks).where(eq(s.patchChecks.id, made.id))).toEqual([]);
  });
});
