import { desc, gte } from "drizzle-orm";
import { daysBetween, isoDate } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { REPORTS, reportArea, type ReportFormat, type ReportKey } from "@/lib/reports";
import type { SessionUser } from "../auth";
import { db } from "../db";
import { reportRuns } from "../db/schema";
import { badRequest, forbidden } from "../http";
import { BUILDERS } from "../reports/catalog";
import { date, dateTime } from "../reports/format";
import { reportPdf } from "../reports/pdf";
import { reportXlsx } from "../reports/xlsx";
import { getSetting } from "../settings";

/** The longest a report may cover: three years. */
const MAX_DAYS = 3 * 366;

const TYPES: Record<ReportFormat, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const mayMake = (actor: Pick<SessionUser, "role">, key: ReportKey) => can(actor.role, reportArea(key));

/** The reports page: how many were made today and this month, and the latest, newest first. */
export async function reportsOverview(actor: Pick<SessionUser, "role">, now = new Date()) {
  const today = isoDate(now);
  const runs = await db.select().from(reportRuns).where(gte(reportRuns.createdAt, new Date(now.getTime() - 400 * 86_400_000))).orderBy(desc(reportRuns.createdAt));
  const seen = runs.filter((r) => mayMake(actor, r.report as ReportKey));
  return {
    available: REPORTS.filter((r) => mayMake(actor, r.key)).map((r) => r.key),
    today: seen.filter((r) => isoDate(r.createdAt) === today).length,
    thisMonth: seen.filter((r) => isoDate(r.createdAt).slice(0, 7) === today.slice(0, 7)).length,
    recent: seen.slice(0, 15).map((r) => ({ id: r.id, report: r.report as ReportKey, from: r.fromDate, to: r.toDate, format: r.format, userName: r.userName, createdAt: r.createdAt })),
  };
}

/** A report made now, for the days asked, as a PDF or a workbook; the making is recorded. */
export async function makeReport(key: ReportKey, range: { from: string; to: string }, format: ReportFormat, actor: SessionUser) {
  if (!mayMake(actor, key)) throw forbidden();
  if (range.from > range.to) throw badRequest("The range ends before it starts");
  if (daysBetween(range.from, range.to) > MAX_DAYS) throw badRequest("A report covers three years at most");
  const dated = REPORTS.find((r) => r.key === key)!.dated;
  const [doc, organisation] = await Promise.all([BUILDERS[key](range), getSetting("organisation")]);
  const asAt = range.to < isoDate() ? range.to : isoDate();
  const meta = {
    organisation: organisation.name,
    period: dated ? `${date(range.from)} – ${date(range.to)}` : `As at ${date(asAt)}`,
    generated: `Made by ${actor.name} on ${dateTime(new Date())}`,
  };
  const bytes = format === "pdf" ? await reportPdf(doc, meta) : await reportXlsx(doc, meta);
  await db.insert(reportRuns).values({ report: key, fromDate: range.from, toDate: range.to, format, userId: actor.id, userName: actor.name });
  const span = dated ? (range.from === range.to ? range.from : `${range.from} to ${range.to}`) : asAt;
  return { bytes, type: TYPES[format], name: `${doc.title.replace(/[\\/:*?"<>|]/g, " ")} ${span}.${format}` };
}
