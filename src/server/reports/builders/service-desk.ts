import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { changes, employees, itForms, kbArticles, tickets, users, workstationChecks, assets } from "@/server/db/schema";
import { hoursBetween, isoDate } from "@/lib/dates";
import { ref } from "@/lib/domain";
import { average, countBy, date, duration, num, pct, words } from "../format";
import { note, stats, table, type Range, type ReportDoc } from "../types";
import { labels, onDays, within } from "./common";

const DONE = ["resolved", "closed"];

export async function loadTickets() {
  return db
    .select({
      id: tickets.id,
      type: tickets.type,
      subject: tickets.subject,
      status: tickets.status,
      priority: tickets.priority,
      issueType: tickets.issueType,
      location: tickets.location,
      dueAt: tickets.dueAt,
      createdAt: tickets.createdAt,
      resolvedAt: tickets.resolvedAt,
      closedAt: tickets.closedAt,
      satisfaction: tickets.satisfaction,
      reopenCount: tickets.reopenCount,
      requesterName: employees.name,
      assigneeName: users.name,
    })
    .from(tickets)
    .innerJoin(employees, eq(employees.id, tickets.requesterId))
    .leftJoin(users, eq(users.id, tickets.assigneeId));
}

type TicketRow = Awaited<ReturnType<typeof loadTickets>>[number];

/** The figures for tickets in a range, shared with the summary. */
export function ticketFigures(rows: TicketRow[], r: Range, now = new Date()) {
  const opened = rows.filter((t) => within(t.createdAt, r));
  const resolved = rows.filter((t) => within(t.resolvedAt, r));
  const met = resolved.filter((t) => t.resolvedAt! <= t.dueAt);
  const open = rows.filter((t) => !DONE.includes(t.status));
  const overdue = open.filter((t) => t.dueAt < now);
  const rated = rows.filter((t) => t.satisfaction !== null && within(t.closedAt ?? t.resolvedAt, r));
  return {
    opened,
    resolved,
    met,
    open,
    overdue,
    rated,
    hours: average(resolved.map((t) => hoursBetween(t.createdAt, t.resolvedAt!))),
    satisfaction: average(rated.map((t) => t.satisfaction!)),
  };
}

export async function ticketsReport(r: Range): Promise<ReportDoc> {
  const [rows, label] = await Promise.all([loadTickets(), labels()]);
  const f = ticketFigures(rows, r);
  const group = (key: (t: TicketRow) => string) => {
    const keys = [...new Set([...f.opened, ...f.resolved].map(key))];
    return keys
      .map((k) => {
        const resolved = f.resolved.filter((t) => key(t) === k);
        const met = resolved.filter((t) => t.resolvedAt! <= t.dueAt).length;
        return {
          k,
          opened: f.opened.filter((t) => key(t) === k).length,
          resolved: resolved.length,
          sla: pct(met, resolved.length),
          time: duration(average(resolved.map((t) => hoursBetween(t.createdAt, t.resolvedAt!)))),
        };
      })
      .sort((a, b) => b.opened - a.opened || b.resolved - a.resolved);
  };
  const cols = [{ label: "Opened", numeric: true }, { label: "Resolved", numeric: true }, { label: "Within SLA", numeric: true }, { label: "Average time to resolve", numeric: true }];
  const now = new Date();
  return {
    title: "Service desk tickets",
    blocks: [
      stats(undefined, [
        { label: "Tickets opened", value: num(f.opened.length), note: `${num(f.opened.filter((t) => t.type === "incident").length)} incidents · ${num(f.opened.filter((t) => t.type === "request").length)} requests` },
        { label: "Tickets resolved", value: num(f.resolved.length) },
        { label: "Resolved within SLA", value: pct(f.met.length, f.resolved.length), tone: f.resolved.length && f.met.length / f.resolved.length < 0.9 ? "warn" : "good" },
        { label: "Resolved late (SLA breached)", value: num(f.resolved.length - f.met.length), tone: f.resolved.length > f.met.length ? "bad" : undefined },
        { label: "Average time to resolve", value: duration(f.hours) },
        { label: "Satisfaction", value: f.satisfaction === null ? "—" : `${num(f.satisfaction)} / 5`, note: `${num(f.rated.length)} ratings` },
        { label: "Open now", value: num(f.open.length) },
        { label: "Overdue now", value: num(f.overdue.length), tone: f.overdue.length ? "bad" : "good" },
      ]),
      table({ title: "By issue type", columns: [{ label: "Issue type", weight: 3 }, ...cols], rows: group((t) => label("issue_type", t.issueType)).map((g) => [g.k, g.opened, g.resolved, g.sla, g.time]) }),
      table({ title: "By priority", columns: [{ label: "Priority", weight: 3 }, ...cols], rows: group((t) => words(t.priority)).map((g) => [g.k, g.opened, g.resolved, g.sla, g.time]) }),
      table({ title: "By IT staff", columns: [{ label: "Assigned to", weight: 3 }, ...cols], rows: group((t) => t.assigneeName ?? "Unassigned").map((g) => [g.k, g.opened, g.resolved, g.sla, g.time]) }),
      table({ title: "By location", columns: [{ label: "Location", weight: 3 }, ...cols], rows: group((t) => label("location", t.location)).map((g) => [g.k, g.opened, g.resolved, g.sla, g.time]) }),
      table({
        title: "Oldest open tickets",
        columns: [{ label: "Ticket", weight: 1.2 }, { label: "Subject", weight: 4 }, { label: "Requester", weight: 2 }, { label: "Assigned to", weight: 2 }, { label: "Priority", weight: 1.2 }, { label: "Opened", weight: 1.6 }, { label: "Due", weight: 1.6 }],
        rows: [...f.open]
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, 25)
          .map((t) => [ref("ticket", t.id), t.subject, t.requesterName, t.assigneeName ?? "Unassigned", words(t.priority), date(t.createdAt), t.dueAt < now ? `${date(t.dueAt)} (overdue)` : date(t.dueAt)]),
        empty: "No ticket is open.",
      }),
      note("SLA: a ticket is within it when resolved by its due time. Satisfaction is the requesters' rating, 1 to 5, given when they confirm the fix."),
    ],
  };
}

export async function changesReport(r: Range): Promise<ReportDoc> {
  const rows = (
    await db
      .select({ change: changes, assetName: assets.name, requester: users.name })
      .from(changes)
      .leftJoin(assets, eq(assets.id, changes.assetId))
      .leftJoin(users, eq(users.id, changes.requestedBy))
  ).filter(({ change: c }) => within(c.plannedAt ?? c.createdAt, r) || within(c.implementedAt, r) || within(c.createdAt, r));
  const list = rows.map((x) => x.change);
  const implemented = list.filter((c) => c.status === "implemented");
  return {
    title: "Changes",
    blocks: [
      stats(undefined, [
        { label: "Changes in the period", value: num(list.length) },
        { label: "Approved, waiting", value: num(list.filter((c) => c.status === "approved").length) },
        { label: "Implemented", value: num(implemented.length) },
        { label: "Successful", value: pct(implemented.filter((c) => c.result === "successful").length, implemented.length), tone: "good" },
        { label: "Failed or rolled back", value: num(implemented.filter((c) => c.result && c.result !== "successful").length), tone: implemented.some((c) => c.result && c.result !== "successful") ? "bad" : undefined },
        { label: "Rejected", value: num(list.filter((c) => c.status === "rejected").length) },
        { label: "Waiting for approval", value: num(list.filter((c) => c.status === "requested").length) },
        { label: "High risk", value: num(list.filter((c) => c.risk === "high").length) },
      ]),
      table({ title: "By risk", columns: [{ label: "Risk", weight: 2 }, { label: "Changes", numeric: true }], rows: countBy(list, (c) => words(c.risk)) }),
      table({
        title: "Changes",
        columns: [{ label: "Change", weight: 1.2 }, { label: "Title", weight: 4 }, { label: "System or asset", weight: 2 }, { label: "Risk", weight: 1 }, { label: "Planned for", weight: 1.6 }, { label: "Status", weight: 1.4 }, { label: "Result", weight: 1.4 }, { label: "Requested by", weight: 2 }],
        rows: rows
          .sort((a, b) => (a.change.plannedAt ?? a.change.createdAt).getTime() - (b.change.plannedAt ?? b.change.createdAt).getTime())
          .map(({ change: c, assetName, requester }) => [ref("change", c.id), c.title, assetName ?? "—", words(c.risk), date(c.plannedAt), words(c.status), words(c.result), requester ?? "—"]),
      }),
    ],
  };
}

export async function workstationReport(r: Range): Promise<ReportDoc> {
  const rows = (await db.select().from(workstationChecks)).filter((c) => within(c.checkedAt, r));
  const attention = rows.filter((c) => c.result === "attention");
  return {
    title: "Workstation checks",
    blocks: [
      stats(undefined, [
        { label: "Checks done", value: num(rows.length) },
        { label: "Computers checked", value: num(new Set(rows.map((c) => c.assetId ?? c.computerName)).size) },
        { label: "Needing attention", value: num(attention.length), tone: attention.length ? "warn" : "good" },
        { label: "Read by the employee", value: pct(rows.filter((c) => c.readAt).length, rows.length) },
      ]),
      table({ title: "By person who checked", columns: [{ label: "Checked by", weight: 3 }, { label: "Checks", numeric: true }], rows: countBy(rows, (c) => c.checkedByName ?? "—") }),
      table({
        title: "Checks",
        columns: [{ label: "Date", weight: 1.5 }, { label: "Computer", weight: 2 }, { label: "Employee", weight: 2.5 }, { label: "Result", weight: 1.3 }, { label: "To fix", weight: 3 }, { label: "Checked by", weight: 2 }, { label: "Read", weight: 1.3 }],
        rows: rows
          .sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime())
          .map((c) => {
            const fix = c.items.filter((i) => i.state === "not_ok").map((i) => i.labelEn);
            return [date(c.checkedAt), c.computerName, c.employeeName ?? "—", words(c.result), fix.join(", ") || "—", c.checkedByName ?? "—", c.readAt ? date(c.readAt) : "Not yet"];
          }),
      }),
    ],
  };
}

const FORM_NAMES: Record<string, string> = {
  incident_repair: "Incident and repair report",
  it_request: "IT request",
  credentials: "User credentials",
  maintenance: "Scheduled maintenance report",
};

export async function itFormsReport(r: Range): Promise<ReportDoc> {
  const rows = (await db.select().from(itForms)).filter((f) => within(f.createdAt, r));
  return {
    title: "IT forms",
    blocks: [
      stats(undefined, [
        { label: "Forms filled in", value: num(rows.length) },
        { label: "Employees", value: num(new Set(rows.map((f) => f.employeeName)).size) },
        ...Object.entries(FORM_NAMES).map(([k, name]) => ({ label: name, value: num(rows.filter((f) => f.kind === k).length) })),
      ]),
      table({ title: "By person who filled them in", columns: [{ label: "Filled in by", weight: 3 }, { label: "Forms", numeric: true }], rows: countBy(rows, (f) => f.createdByName ?? "—") }),
      table({
        title: "Forms",
        columns: [{ label: "Date", weight: 1.5 }, { label: "Form", weight: 3 }, { label: "Employee", weight: 3 }, { label: "Filled in by", weight: 2.5 }],
        rows: rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((f) => [date(f.createdAt), FORM_NAMES[f.kind] ?? words(f.kind), f.employeeName ?? "—", f.createdByName ?? "—"]),
      }),
    ],
  };
}

export async function knowledgeReport(r: Range): Promise<ReportDoc> {
  const [rows, label] = await Promise.all([db.select({ a: kbArticles, author: users.name }).from(kbArticles).leftJoin(users, eq(users.id, kbArticles.authorId)), labels()]);
  const today = isoDate();
  const published = rows.filter((x) => x.a.status === "published");
  const added = rows.filter((x) => within(x.a.createdAt, r));
  const overdue = published.filter((x) => x.a.reviewDue && x.a.reviewDue < today);
  return {
    title: "Knowledge base",
    blocks: [
      stats(undefined, [
        { label: "Published articles", value: num(published.length) },
        { label: "Written in the period", value: num(added.length) },
        { label: "Drafts", value: num(rows.filter((x) => x.a.status === "draft").length) },
        { label: "Review overdue", value: num(overdue.length), tone: overdue.length ? "warn" : "good" },
      ]),
      table({ title: "Published, by category", columns: [{ label: "Category", weight: 3 }, { label: "Articles", numeric: true }], rows: countBy(published, (x) => label("kb_category", x.a.category)) }),
      table({
        title: "Written in the period",
        columns: [{ label: "Article", weight: 4 }, { label: "Category", weight: 2 }, { label: "Status", weight: 1.2 }, { label: "Author", weight: 2 }, { label: "Written", weight: 1.5 }],
        rows: added.map((x) => [x.a.title, label("kb_category", x.a.category), words(x.a.status), x.author ?? "—", date(x.a.createdAt)]),
      }),
      table({
        title: "Due for review",
        columns: [{ label: "Article", weight: 4 }, { label: "Review was due", weight: 1.5 }, { label: "Author", weight: 2 }],
        rows: overdue.map((x) => [x.a.title, date(x.a.reviewDue), x.author ?? "—"]),
        empty: "Every published article is up to date.",
      }),
      ...(onDays(today, r) ? [] : [note("Article counts are as they stand today.")]),
    ],
  };
}
