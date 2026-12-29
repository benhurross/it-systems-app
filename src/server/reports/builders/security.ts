import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { assets, patchChecks, risks, users, vulnerabilities } from "@/server/db/schema";
import { daysBetween } from "@/lib/dates";
import { riskLevel, riskScore } from "@/lib/risk";
import { SEVERITIES } from "@/lib/domain";
import { average, countBy, date, num, words } from "../format";
import { note, stats, table, type Range, type ReportDoc } from "../types";
import { asOf, labels, onDays, within } from "./common";

const OPEN_RISK = ["open", "mitigating"];
const OPEN_VULN = ["open", "in_progress"];

export async function risksReport(r: Range): Promise<ReportDoc> {
  const [rows, label] = await Promise.all([
    db.select({ risk: risks, owner: users.name, asset: assets.name }).from(risks).leftJoin(users, eq(users.id, risks.ownerId)).leftJoin(assets, eq(assets.id, risks.assetId)),
    labels(),
  ]);
  const today = asOf(r);
  const list = rows.map((x) => ({ ...x, level: riskLevel(riskScore(x.risk.likelihood, x.risk.impact)) }));
  const open = list.filter((x) => OPEN_RISK.includes(x.risk.status));
  const reviewLate = open.filter((x) => x.risk.reviewDate && x.risk.reviewDate < today);
  return {
    title: "Risk register",
    blocks: [
      stats(undefined, [
        { label: "Open risks", value: num(open.length) },
        { label: "Critical", value: num(open.filter((x) => x.level === "critical").length), tone: open.some((x) => x.level === "critical") ? "bad" : "good" },
        { label: "High", value: num(open.filter((x) => x.level === "high").length), tone: open.some((x) => x.level === "high") ? "warn" : undefined },
        { label: "Medium or low", value: num(open.filter((x) => x.level === "medium" || x.level === "low").length) },
        { label: "Logged in the period", value: num(list.filter((x) => within(x.risk.createdAt, r)).length) },
        { label: "Accepted", value: num(list.filter((x) => x.risk.status === "accepted").length) },
        { label: "Closed", value: num(list.filter((x) => x.risk.status === "closed").length) },
        { label: "Review overdue", value: num(reviewLate.length), tone: reviewLate.length ? "warn" : undefined },
      ]),
      table({
        title: "Open risks by category and level",
        columns: [{ label: "Category", weight: 3 }, ...[...SEVERITIES].reverse().map((s) => ({ label: words(s), numeric: true })), { label: "Total", numeric: true }],
        rows: [...new Set(open.map((x) => x.risk.category))].map((c) => {
          const mine = open.filter((x) => x.risk.category === c);
          return [label("risk_category", c), ...[...SEVERITIES].reverse().map((s) => mine.filter((x) => x.level === s).length), mine.length];
        }),
        empty: "No risk is open.",
      }),
      table({
        title: "Open risks, highest first",
        columns: [{ label: "Risk", weight: 4 }, { label: "Category", weight: 2 }, { label: "Level", weight: 1.2 }, { label: "Score", numeric: true }, { label: "Treatment", weight: 1.5 }, { label: "Owner", weight: 2 }, { label: "Review by", weight: 1.6 }],
        rows: open
          .sort((a, b) => riskScore(b.risk.likelihood, b.risk.impact) - riskScore(a.risk.likelihood, a.risk.impact))
          .map((x) => [x.risk.title, label("risk_category", x.risk.category), words(x.level), riskScore(x.risk.likelihood, x.risk.impact), words(x.risk.treatment), x.owner ?? "—", date(x.risk.reviewDate)]),
        empty: "No risk is open.",
      }),
      note("Score is likelihood × impact, each 1 to 5: 17 and over is critical, 10 to 16 high, 5 to 9 medium."),
    ],
  };
}

export async function vulnerabilitiesReport(r: Range): Promise<ReportDoc> {
  const rows = await db
    .select({ v: vulnerabilities, asset: assets.name, owner: users.name })
    .from(vulnerabilities)
    .leftJoin(assets, eq(assets.id, vulnerabilities.assetId))
    .leftJoin(users, eq(users.id, vulnerabilities.ownerId));
  const today = asOf(r);
  const open = rows.filter((x) => OPEN_VULN.includes(x.v.status));
  const overdue = open.filter((x) => x.v.deadline < today);
  const found = rows.filter((x) => onDays(x.v.detectedOn, r));
  const fixed = rows.filter((x) => x.v.status === "resolved" && onDays(x.v.resolvedOn, r));
  return {
    title: "Vulnerability management",
    blocks: [
      stats(undefined, [
        { label: "Open vulnerabilities", value: num(open.length) },
        { label: "Critical or high open", value: num(open.filter((x) => x.v.severity === "critical" || x.v.severity === "high").length), tone: open.some((x) => x.v.severity === "critical" || x.v.severity === "high") ? "bad" : "good" },
        { label: "Past their fix-by date", value: num(overdue.length), tone: overdue.length ? "bad" : "good" },
        { label: "Found in the period", value: num(found.length) },
        { label: "Fixed in the period", value: num(fixed.length), tone: "good" },
        { label: "Fixed by the date set", value: fixed.length ? `${num((fixed.filter((x) => x.v.resolvedOn! <= x.v.deadline).length / fixed.length) * 100)}%` : "—" },
        { label: "Average days to fix", value: num(average(fixed.map((x) => daysBetween(x.v.detectedOn, x.v.resolvedOn!)))) },
        { label: "Risk accepted", value: num(rows.filter((x) => x.v.status === "accepted").length) },
      ]),
      table({
        title: "Open, by severity",
        columns: [{ label: "Severity", weight: 2 }, { label: "Open", numeric: true }, { label: "Past fix-by date", numeric: true }],
        rows: [...SEVERITIES].reverse().map((s) => [words(s), open.filter((x) => x.v.severity === s).length, overdue.filter((x) => x.v.severity === s).length]),
      }),
      table({
        title: "Open vulnerabilities",
        columns: [{ label: "Vulnerability", weight: 4 }, { label: "Severity", weight: 1.2 }, { label: "Affected asset", weight: 2 }, { label: "Found on", weight: 1.5 }, { label: "Fix by", weight: 1.5 }, { label: "Owner", weight: 2 }, { label: "Status", weight: 1.3 }],
        rows: open
          .sort((a, b) => SEVERITIES.indexOf(b.v.severity) - SEVERITIES.indexOf(a.v.severity) || a.v.deadline.localeCompare(b.v.deadline))
          .map((x) => [x.v.title, words(x.v.severity), x.asset ?? "—", date(x.v.detectedOn), x.v.deadline < today ? `${date(x.v.deadline)} (late)` : date(x.v.deadline), x.owner ?? "—", words(x.v.status)]),
        empty: "No vulnerability is open.",
      }),
      table({
        title: "Fixed in the period",
        columns: [{ label: "Vulnerability", weight: 4 }, { label: "Severity", weight: 1.2 }, { label: "Affected asset", weight: 2 }, { label: "Found on", weight: 1.5 }, { label: "Fixed on", weight: 1.5 }, { label: "Days", numeric: true }],
        rows: fixed.map((x) => [x.v.title, words(x.v.severity), x.asset ?? "—", date(x.v.detectedOn), date(x.v.resolvedOn), daysBetween(x.v.detectedOn, x.v.resolvedOn!)]),
      }),
    ],
  };
}

export async function patchesReport(r: Range): Promise<ReportDoc> {
  const rows = await db.select().from(patchChecks);
  const latest = new Map<string, (typeof rows)[number]>();
  for (const c of [...rows].sort((a, b) => (a.checkDate ?? "").localeCompare(b.checkDate ?? "") || a.id - b.id)) {
    if (!c.checkDate || c.checkDate <= r.to) latest.set(c.server.toLowerCase(), c);
  }
  const servers = [...latest.values()];
  const inRange = rows.filter((c) => onDays(c.checkDate, r));
  const current = servers.filter((c) => c.status === "completed" || c.status === "up_to_date");
  return {
    title: "Patch compliance",
    blocks: [
      stats(undefined, [
        { label: "Servers", value: num(servers.length) },
        { label: "Patched or up to date", value: servers.length ? `${num((current.length / servers.length) * 100)}%` : "—", tone: current.length === servers.length ? "good" : "warn" },
        { label: "Patches pending", value: num(servers.filter((c) => c.status === "pending" || c.status === "in_progress").length), tone: servers.some((c) => c.status === "pending") ? "warn" : undefined },
        { label: "Failed", value: num(servers.filter((c) => c.status === "failed").length), tone: servers.some((c) => c.status === "failed") ? "bad" : undefined },
        { label: "Waiting for a reboot", value: num(servers.filter((c) => c.rebootRequired === "pending").length) },
        { label: "Issue after patching", value: num(servers.filter((c) => c.postCheck === "issue").length), tone: servers.some((c) => c.postCheck === "issue") ? "bad" : undefined },
        { label: "Checks in the period", value: num(inRange.length) },
        { label: "Backups verified first", value: inRange.length ? `${num((inRange.filter((c) => c.backupVerified === "yes").length / inRange.length) * 100)}%` : "—" },
      ]),
      table({
        title: "Latest check of each server",
        columns: [{ label: "Server", weight: 2.5 }, { label: "Last checked", weight: 1.5 }, { label: "Updates found", weight: 1.2 }, { label: "Status", weight: 1.4 }, { label: "Reboot", weight: 1.1 }, { label: "After patching", weight: 1.3 }, { label: "Details", weight: 3 }],
        rows: servers
          .sort((a, b) => a.server.localeCompare(b.server))
          .map((c) => [c.server, date(c.checkDate), c.updatesFound === null ? "—" : c.updatesFound ? "Yes" : "No", words(c.status), words(c.rebootRequired), words(c.postCheck), c.details || "—"]),
        empty: "No patch check is logged yet.",
      }),
      table({ title: "Checks in the period, by status", columns: [{ label: "Status", weight: 2 }, { label: "Checks", numeric: true }], rows: countBy(inRange, (c) => words(c.status)) }),
      table({
        title: "Checks in the period",
        columns: [{ label: "Date", weight: 1.4 }, { label: "Server", weight: 2.5 }, { label: "Details", weight: 3.5 }, { label: "Backup", weight: 1.1 }, { label: "Status", weight: 1.4 }, { label: "Evidence", weight: 2 }],
        rows: inRange.sort((a, b) => (a.checkDate ?? "").localeCompare(b.checkDate ?? "")).map((c) => [date(c.checkDate), c.server, c.details || "—", words(c.backupVerified), words(c.status), c.evidence || "—"]),
      }),
    ],
  };
}
