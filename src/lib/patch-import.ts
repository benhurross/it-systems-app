import type { PatchBackup, PatchPostCheck, PatchReboot, PatchStatus } from "./domain";

/**
 * Reading a patch log kept in Excel into checks: its columns found by their headings (Check Date,
 * Server Name, Updates Found, KB / Update Details, Backup Verified, Patch Status, Reboot Required,
 * Post-Patch Check, Evidence), its words read as the app's values. A blank date takes the one above,
 * as a merged date cell spans the rows under it.
 */

export type Cell = string | number | boolean | Date | null;

export type PatchRow = {
  checkDate: string | null;
  server: string;
  updatesFound: boolean | null;
  details: string;
  backupVerified: PatchBackup | null;
  status: PatchStatus;
  rebootRequired: PatchReboot | null;
  postCheck: PatchPostCheck | null;
  evidence: string;
};

const COLUMNS: [keyof PatchRow, RegExp][] = [
  ["checkDate", /date/i],
  ["server", /server|device|host|system/i],
  ["updatesFound", /updates?\s*found|found/i],
  ["details", /kb|details|update/i],
  ["backupVerified", /backup/i],
  ["status", /status/i],
  ["rebootRequired", /reboot|restart/i],
  ["postCheck", /post/i],
  ["evidence", /evidence|notes?|remarks?|screenshot/i],
];

const text = (c: Cell) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString() : String(c)).trim();
const word = (c: Cell) => text(c).toLowerCase().replace(/[^a-z/]+/g, " ").trim();

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A date from Excel (a date, or a serial number) or written as 2026-09-03, 03-Sep-2026 or 03/09/2026. */
export function readDate(c: Cell): string | null {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.toISOString().slice(0, 10);
  if (typeof c === "number" && c > 20000 && c < 80000) return new Date(Date.UTC(1899, 11, 30) + c * 86_400_000).toISOString().slice(0, 10);
  const s = text(c);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/](\d{4})$/.exec(s);
  if (m && MONTHS.includes(m[2].toLowerCase())) return `${m[3]}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

const yesNo = (c: Cell): boolean | null => (/^(yes|y|true)$/.test(word(c)) ? true : /^(no|n|false|none)$/.test(word(c)) ? false : null);

function status(c: Cell): PatchStatus {
  const w = word(c);
  if (/up to date|uptodate|current/.test(w)) return "up_to_date";
  if (/complet|done|install|patched|applied/.test(w)) return "completed";
  if (/progress|ongoing|running/.test(w)) return "in_progress";
  if (/fail|error/.test(w)) return "failed";
  return "pending";
}
function backup(c: Cell): PatchBackup | null {
  const w = word(c);
  if (!w) return null;
  if (/^n ?\/? ?a$|not applicable/.test(w)) return "na";
  if (/pending|wait/.test(w)) return "pending";
  const yn = yesNo(c);
  return yn === null ? (/verified|ok|done/.test(w) ? "yes" : null) : yn ? "yes" : "no";
}
function reboot(c: Cell): PatchReboot | null {
  const w = word(c);
  if (!w) return null;
  if (/pending/.test(w)) return "pending";
  const yn = yesNo(c);
  return yn === null ? (/required|needed/.test(w) ? "yes" : null) : yn ? "yes" : "no";
}
function postCheck(c: Cell): PatchPostCheck | null {
  const w = word(c);
  if (!w) return null;
  if (/healthy|ok|pass|good/.test(w)) return "healthy";
  if (/pending|wait/.test(w)) return "pending";
  if (/issue|fail|problem|error/.test(w)) return "issue";
  return null;
}

/** The checks in a sheet, and the rows it could not read. */
export function readPatchSheet(rows: Cell[][]): { checks: (PatchRow & { row: number })[]; problems: { row: number; problem: "noHeadings" | "noServer" }[] } {
  const headerAt = rows.findIndex((r) => r.some((c) => /server|device|host/i.test(text(c))) && r.some((c) => /status/i.test(text(c))));
  if (headerAt === -1) return { checks: [], problems: [{ row: 1, problem: "noHeadings" }] };
  const headings = rows[headerAt].map(text);
  // Each column to the first heading it matches, in the order above, so "Updates Found" is not "KB / Update Details".
  const where = new Map<keyof PatchRow, number>();
  for (const [key, pattern] of COLUMNS) {
    const i = headings.findIndex((h, at) => pattern.test(h) && ![...where.values()].includes(at));
    if (i !== -1) where.set(key, i);
  }
  const at = (r: Cell[], key: keyof PatchRow) => (where.has(key) ? (r[where.get(key)!] ?? null) : null);
  const checks: (PatchRow & { row: number })[] = [];
  const problems: { row: number; problem: "noHeadings" | "noServer" }[] = [];
  let lastDate: string | null = null;
  rows.slice(headerAt + 1).forEach((r, i) => {
    const row = headerAt + i + 2;
    if (r.every((c) => text(c) === "")) return;
    const server = text(at(r, "server"));
    if (!server) {
      problems.push({ row, problem: "noServer" });
      return;
    }
    const checkDate = readDate(at(r, "checkDate")) ?? lastDate;
    lastDate = checkDate;
    checks.push({
      row,
      checkDate,
      server: server.slice(0, 200),
      updatesFound: yesNo(at(r, "updatesFound")),
      details: text(at(r, "details")).slice(0, 10_000),
      backupVerified: backup(at(r, "backupVerified")),
      status: status(at(r, "status")),
      rebootRequired: reboot(at(r, "rebootRequired")),
      postCheck: postCheck(at(r, "postCheck")),
      evidence: text(at(r, "evidence")).slice(0, 10_000),
    });
  });
  return { checks, problems };
}

/** The same check: one date, one server, the same details, whatever the case or spacing. */
export const patchKey = (c: { checkDate: string | null; server: string; details: string }) =>
  [c.checkDate ?? "", c.server, c.details].map((s) => s.toLowerCase().replace(/\s+/g, " ").trim()).join("|");
