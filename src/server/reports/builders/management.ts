import { eq, inArray } from "drizzle-orm";
import { db } from "@/server/db";
import { idCards, joiners, leavers, employees, projects, teamTasks, users } from "@/server/db/schema";
import { isoDate } from "@/lib/dates";
import { IT_ROLES } from "@/lib/permissions";
import { onboardingComplete } from "@/lib/people";
import { isProjectOverdue } from "@/lib/projects";
import { confirmedOn, doneOnTime } from "@/lib/team";
import { kpiRegister } from "@/server/services/kpis";
import { countBy, date, num, pct, sar, words } from "../format";
import { note, stats, table, type Range, type ReportDoc } from "../types";
import { asOf, labels, onDays, within } from "./common";

export async function projectsReport(r: Range): Promise<ReportDoc> {
  const [list, tasks] = await Promise.all([
    db.select({ p: projects, owner: users.name }).from(projects).leftJoin(users, eq(users.id, projects.ownerId)),
    db.select({ projectId: teamTasks.projectId, status: teamTasks.status }).from(teamTasks),
  ]);
  const today = asOf(r);
  const rows = list.map((x) => {
    const mine = tasks.filter((t) => t.projectId === x.p.id);
    const done = mine.filter((t) => t.status === "confirmed" || t.status === "done").length;
    return { ...x, total: mine.length, done, late: isProjectOverdue(x.p, today) };
  });
  const running = rows.filter((x) => x.p.status === "active" || x.p.status === "planned" || x.p.status === "on_hold");
  const planned = rows.reduce((n, x) => n + (x.p.budgetPlanned ?? 0), 0);
  const spent = rows.reduce((n, x) => n + (x.p.budgetSpent ?? 0), 0);
  return {
    title: "Projects",
    blocks: [
      stats(undefined, [
        { label: "Active", value: num(rows.filter((x) => x.p.status === "active").length) },
        { label: "Planned", value: num(rows.filter((x) => x.p.status === "planned").length) },
        { label: "On hold", value: num(rows.filter((x) => x.p.status === "on_hold").length) },
        { label: "Completed", value: num(rows.filter((x) => x.p.status === "completed").length) },
        { label: "Past their due date", value: num(running.filter((x) => x.late).length), tone: running.some((x) => x.late) ? "bad" : "good" },
        { label: "At risk or off track", value: num(running.filter((x) => x.p.health !== "on_track").length), tone: running.some((x) => x.p.health === "off_track") ? "bad" : undefined },
        { label: "Budget planned", value: sar(planned) },
        { label: "Spent so far", value: sar(spent), note: pct(spent, planned) },
      ]),
      table({
        title: "Projects under way",
        columns: [{ label: "Project", weight: 3.5 }, { label: "Owner", weight: 2 }, { label: "Status", weight: 1.3 }, { label: "Health", weight: 1.3 }, { label: "Tasks done", numeric: true }, { label: "Due", weight: 1.6 }, { label: "Budget", numeric: true }, { label: "Spent", numeric: true }],
        rows: running
          .sort((a, b) => (a.p.dueDate ?? "9").localeCompare(b.p.dueDate ?? "9"))
          .map((x) => [x.p.name, x.owner ?? "—", words(x.p.status), words(x.p.health), x.total ? `${x.done}/${x.total} (${pct(x.done, x.total)})` : "—", x.late ? `${date(x.p.dueDate)} (late)` : date(x.p.dueDate), sar(x.p.budgetPlanned), sar(x.p.budgetSpent)]),
        empty: "No project is under way.",
      }),
      table({
        title: "Completed",
        columns: [{ label: "Project", weight: 3.5 }, { label: "Owner", weight: 2 }, { label: "Type", weight: 1.5 }, { label: "Due", weight: 1.6 }, { label: "Budget", numeric: true }, { label: "Spent", numeric: true }],
        rows: rows.filter((x) => x.p.status === "completed").map((x) => [x.p.name, x.owner ?? "—", words(x.p.type), date(x.p.dueDate), sar(x.p.budgetPlanned), sar(x.p.budgetSpent)]),
      }),
      note("Projects as they stand today. Tasks done counts those marked done or confirmed."),
    ],
  };
}

export async function teamReport(r: Range): Promise<ReportDoc> {
  const [tasks, members] = await Promise.all([
    db.select().from(teamTasks),
    db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.role, [...IT_ROLES])),
  ]);
  const today = asOf(r);
  const confirmed = tasks.filter((t) => t.status === "confirmed" && within(confirmedOn(t), r));
  const onTime = (list: typeof tasks) => list.filter((t) => doneOnTime(t, isoDate)).length;
  const open = tasks.filter((t) => t.status !== "confirmed");
  const late = open.filter((t) => t.dueDate && t.dueDate < today && t.status !== "done");
  return {
    title: "IT team performance",
    blocks: [
      stats(undefined, [
        { label: "Tasks given in the period", value: num(tasks.filter((t) => within(t.createdAt, r)).length) },
        { label: "Confirmed in the period", value: num(confirmed.length) },
        { label: "Done on time", value: pct(onTime(confirmed), confirmed.length), tone: confirmed.length && onTime(confirmed) / confirmed.length < 0.8 ? "warn" : "good" },
        { label: "Open now", value: num(open.length) },
        { label: "Past their due date now", value: num(late.length), tone: late.length ? "bad" : "good" },
        { label: "Waiting for review", value: num(tasks.filter((t) => t.status === "done").length) },
      ]),
      table({
        title: "By member",
        columns: [{ label: "Member", weight: 3 }, { label: "Given", numeric: true }, { label: "Confirmed", numeric: true }, { label: "On time", numeric: true }, { label: "Open now", numeric: true }, { label: "Late now", numeric: true }],
        rows: members
          .map((m) => {
            const mine = (list: typeof tasks) => list.filter((t) => t.assigneeId === m.id);
            const done = mine(confirmed);
            return [m.name, mine(tasks.filter((t) => within(t.createdAt, r))).length, done.length, pct(onTime(done), done.length), mine(open).length, mine(late).length] as (string | number)[];
          })
          .filter((row) => row.slice(1).some((v) => v !== 0 && v !== "—"))
          .sort((a, b) => (b[2] as number) - (a[2] as number)),
      }),
      table({
        title: "Late tasks now",
        columns: [{ label: "Task", weight: 4 }, { label: "Member", weight: 2 }, { label: "Priority", weight: 1.2 }, { label: "Due", weight: 1.5 }, { label: "Status", weight: 1.3 }],
        rows: late
          .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
          .map((t) => [t.confidential ? "Confidential task" : t.title, members.find((m) => m.id === t.assigneeId)?.name ?? "—", words(t.priority), date(t.dueDate), words(t.status)]),
        empty: "No task is late.",
      }),
      note("On time: done by its due date. Confidential tasks are counted, but their titles left out."),
    ],
  };
}

export async function peopleReport(r: Range): Promise<ReportDoc> {
  const [starters, leaving, cards, label] = await Promise.all([
    db.select().from(joiners),
    db.select({ l: leavers, name: employees.name, department: employees.department }).from(leavers).innerJoin(employees, eq(employees.id, leavers.employeeId)),
    db.select().from(idCards),
    labels(),
  ]);
  const started = starters.filter((j) => onDays(j.startDate, r));
  const left = leaving.filter((x) => onDays(x.l.resignationDate, r));
  const pendingStart = starters.filter((j) => !j.completedAt);
  const pendingLeave = leaving.filter((x) => !x.l.completedAt);
  return {
    title: "Onboarding and offboarding",
    blocks: [
      stats(undefined, [
        { label: "New joiners starting", value: num(started.length) },
        { label: "Onboarding completed", value: num(starters.filter((j) => within(j.completedAt, r)).length) },
        { label: "Onboarding still open", value: num(pendingStart.length), tone: pendingStart.length ? "warn" : "good" },
        { label: "Leavers", value: num(left.length) },
        { label: "Offboarding completed", value: num(leaving.filter((x) => within(x.l.completedAt, r)).length) },
        { label: "Offboarding still open", value: num(pendingLeave.length), tone: pendingLeave.length ? "warn" : "good" },
        { label: "ID cards requested", value: num(cards.filter((c) => within(c.createdAt, r)).length) },
        { label: "ID cards printed", value: num(cards.filter((c) => within(c.printedAt, r)).length) },
      ]),
      table({
        title: "New joiners",
        columns: [{ label: "Name", weight: 2.5 }, { label: "Job title", weight: 2.5 }, { label: "Department", weight: 2 }, { label: "Starts", weight: 1.5 }, { label: "Checklist", weight: 1.5 }],
        rows: [...started, ...pendingStart.filter((j) => !started.includes(j))]
          .sort((a, b) => a.startDate.localeCompare(b.startDate))
          .map((j) => {
            const tasks = (j.tasks ?? {}) as Record<string, boolean>;
            return [j.name, j.jobTitle, label("department", j.department), date(j.startDate), j.completedAt ? "Completed" : onboardingComplete(tasks) ? "Ready to complete" : `${Object.values(tasks).filter(Boolean).length} done`];
          }),
        empty: "No one joins in the period.",
      }),
      table({
        title: "Leavers",
        columns: [{ label: "Name", weight: 2.5 }, { label: "Department", weight: 2 }, { label: "Resigned", weight: 1.5 }, { label: "Mail forwarded to", weight: 2.5 }, { label: "Offboarding", weight: 1.5 }],
        rows: [...left, ...pendingLeave.filter((x) => !left.includes(x))]
          .sort((a, b) => a.l.resignationDate.localeCompare(b.l.resignationDate))
          .map((x) => [x.name, label("department", x.department), date(x.l.resignationDate), x.l.forwardTo ?? "—", x.l.completedAt ? "Completed" : "Open"]),
        empty: "No one leaves in the period.",
      }),
      table({ title: "ID cards requested, by reason", columns: [{ label: "Reason", weight: 2 }, { label: "Cards", numeric: true }], rows: countBy(cards.filter((c) => within(c.createdAt, r)), (c) => words(c.reason)) }),
    ],
  };
}

const UNIT: Record<string, (v: number) => string> = {
  percent: (v) => `${num(v)}%`,
  number: (v) => num(v),
  hours: (v) => `${num(v)} h`,
  score: (v) => num(v),
};

export async function kpisReport(r: Range): Promise<ReportDoc> {
  const year = Number(r.to.slice(0, 4));
  const { rows, roles } = await kpiRegister(year);
  const active = rows.filter((k) => k.active);
  const show = (unit: string, v: number | null) => (v === null ? "—" : (UNIT[unit] ?? num)(v));
  return {
    title: `KPIs ${year}`,
    blocks: [
      stats(undefined, [
        { label: "KPIs", value: num(active.length) },
        { label: "On target", value: num(active.filter((k) => k.status === "green").length), tone: "good" },
        { label: "Close to target", value: num(active.filter((k) => k.status === "amber").length), tone: "warn" },
        { label: "Off target", value: num(active.filter((k) => k.status === "red").length), tone: active.some((k) => k.status === "red") ? "bad" : undefined },
      ]),
      table({
        title: "Scores by role",
        columns: [{ label: "Role", weight: 3 }, { label: "Year so far", numeric: true }, ...[1, 2, 3, 4].map((q) => ({ label: `Q${q}`, numeric: true }))],
        rows: roles.map((x) => [x.role, x.score === null ? "—" : `${num(x.score * 100)}%`, ...x.quarters.map((q) => (q.score === null ? "—" : `${num(q.score * 100)}%`))]),
      }),
      table({
        title: "KPIs against their targets",
        columns: [{ label: "Code", weight: 1.3 }, { label: "KPI", weight: 3.5 }, { label: "Owner", weight: 2 }, { label: "Target", numeric: true }, { label: "Year so far", numeric: true }, { label: "Status", weight: 1.2 }, ...[1, 2, 3, 4].map((q) => ({ label: `Q${q}`, numeric: true }))],
        rows: active.map((k) => [
          k.code,
          k.name,
          k.ownerName ?? k.role,
          show(k.unit, k.settings.target),
          show(k.unit, k.year),
          k.status === "none" ? "—" : k.status === "green" ? "On target" : k.status === "amber" ? "Close" : "Off target",
          ...k.quarters.map((q) => show(k.unit, q.value)),
        ]),
      }),
      note(`The ${year} register: KPIs are set and scored by year, whatever days were chosen.`),
    ],
  };
}
