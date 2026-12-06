import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { NotificationKind } from "@/lib/domain";
import { isPlaceholderEmail } from "@/lib/people";
import { withinPhase } from "@/lib/projects";
import { can, IT_ROLES } from "@/lib/permissions";
import { addDays, isoDate, isWeekend, nextWorkday } from "@/lib/dates";
import { memberMayMove, type TaskAction, type TaskEventKind, type TaskStatus, type TeamTaskCreate, type TeamTaskInput } from "@/lib/team";
import { db } from "../db";
import { projectPhases, projects, teamTaskEvents, teamTasks, users } from "../db/schema";
import { badRequest, forbidden, notFound, one } from "../http";
import { getMailConfig } from "../mail/config";
import { queueEmail } from "../mail/outbox";
import { teamTaskEmail, type Locale, type TeamEmailKind } from "../mail/templates";
import { getSetting } from "../settings";
import { notify as bell } from "./notifications";
import type { SessionUser } from "../auth";

/**
 * Team Management's tasks. The Admins (the IT manager) see and do everything; a member sees only
 * the tasks given to them, and moves them along, but never the manager's notes. Every rule is held
 * here, for each request: the pages only follow it.
 */

type Actor = Pick<SessionUser, "id" | "name" | "role">;
type Task = typeof teamTasks.$inferSelect;

const isManager = (actor: Actor) => can(actor.role, "manager");

const assignee = users;
const columns = {
  task: teamTasks,
  assigneeName: assignee.name,
  projectName: projects.name,
  phaseName: projectPhases.name,
  /** The updates and comments on it, as its card counts them (never the manager's notes). */
  updates: sql<number>`(select count(*) from ${teamTaskEvents} where ${teamTaskEvents.taskId} = ${teamTasks.id} and ${teamTaskEvents.kind} in ('comment', 'progress', 'returned'))`.mapWith(Number),
  /** How many members have this task, counting this one: 1 unless it was given to several. */
  shared: sql<number>`(select count(*) from ${teamTasks} g where g.group_id = ${teamTasks.groupId})`.mapWith((v) => Math.max(1, Number(v))),
};

/** The tasks the actor may see: all, for the manager; their own, for anyone else in IT. */
export async function listTasks(actor: Actor) {
  const rows = await db
    .select(columns)
    .from(teamTasks)
    .leftJoin(assignee, eq(assignee.id, teamTasks.assigneeId))
    .leftJoin(projects, eq(projects.id, teamTasks.projectId))
    .leftJoin(projectPhases, eq(projectPhases.id, teamTasks.phaseId))
    .where(isManager(actor) ? undefined : eq(teamTasks.assigneeId, actor.id))
    .orderBy(asc(teamTasks.dueDate), desc(teamTasks.id));
  return rows.map((r) => ({ ...r.task, assigneeName: r.assigneeName, projectName: r.projectName, phaseName: r.phaseName, updates: r.updates, shared: r.shared }));
}

async function visibleTask(id: number, actor: Actor): Promise<Task> {
  const [task] = await db.select().from(teamTasks).where(eq(teamTasks.id, id));
  // Someone else's task is, to a member, not there at all.
  if (!task || (!isManager(actor) && task.assigneeId !== actor.id)) throw notFound();
  return task;
}

/** A task with its timeline; the manager's notes only for the manager. */
export async function getTask(id: number, actor: Actor) {
  await visibleTask(id, actor);
  const [row] = await db
    .select(columns)
    .from(teamTasks)
    .leftJoin(assignee, eq(assignee.id, teamTasks.assigneeId))
    .leftJoin(projects, eq(projects.id, teamTasks.projectId))
    .leftJoin(projectPhases, eq(projectPhases.id, teamTasks.phaseId))
    .where(eq(teamTasks.id, id));
  const events = await db
    .select()
    .from(teamTaskEvents)
    .where(isManager(actor) ? eq(teamTaskEvents.taskId, id) : and(eq(teamTaskEvents.taskId, id), inArray(teamTaskEvents.kind, MEMBER_EVENTS)))
    .orderBy(asc(teamTaskEvents.at), asc(teamTaskEvents.id));
  // The other members given the same task, for everyone on it: who else has it, and how far each
  // has got, so they know whom they are working with.
  const group =
    row.task.groupId
      ? await db
          .select({ id: teamTasks.id, assigneeId: teamTasks.assigneeId, assigneeName: assignee.name, status: teamTasks.status, progress: teamTasks.progress })
          .from(teamTasks)
          .leftJoin(assignee, eq(assignee.id, teamTasks.assigneeId))
          .where(and(eq(teamTasks.groupId, row.task.groupId), ne(teamTasks.id, id)))
          .orderBy(asc(assignee.name))
      : [];
  return { ...row.task, assigneeName: row.assigneeName, projectName: row.projectName, phaseName: row.phaseName, updates: row.updates, shared: row.shared, events, group };
}
/** Every kind of event but the manager's private notes. */
const MEMBER_EVENTS: TaskEventKind[] = ["created", "edited", "reassigned", "started", "progress", "comment", "done", "confirmed", "returned", "reopened", "moved"];

/** The people a task can be given to: the IT team's active accounts. */
export async function listAssignees() {
  return db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(and(inArray(users.role, [...IT_ROLES]), or(isNull(users.banned), eq(users.banned, false))))
    .orderBy(asc(users.name));
}

async function checkAssignee(id: string) {
  if (!(await listAssignees()).some((a) => a.id === id)) throw badRequest("A linked record does not exist");
}

async function event(taskId: number, actor: Actor, kind: TaskEventKind, more: { text?: string | null; progress?: number | null; detail?: string | null } = {}) {
  await db.insert(teamTaskEvents).values({ taskId, kind, userId: actor.id, userName: actor.name, text: more.text ?? null, progress: more.progress ?? null, detail: more.detail ?? null });
}

/**
 * A task in a project's phase: the phase is the project's, and the task's days fall within the
 * phase's. Reported on the form's fields, as the form's own checks are.
 */
async function checkPhase(input: { projectId: number | null; phaseId: number | null; startDate: string | null; dueDate: string | null }) {
  if (input.projectId) one(await db.select({ id: projects.id }).from(projects).where(eq(projects.id, input.projectId)));
  if (!input.phaseId) return;
  const [phase] = await db.select().from(projectPhases).where(eq(projectPhases.id, input.phaseId));
  if (!phase || phase.projectId !== input.projectId) throw new z.ZodError([{ code: "custom", path: ["phaseId"], message: "validation.phaseNotInProject", input: input.phaseId }]);
  if (!withinPhase(input, phase)) {
    const path = input.startDate && phase.startDate && input.startDate < phase.startDate ? "startDate" : "dueDate";
    throw new z.ZodError([{ code: "custom", path: [path], message: "validation.outsidePhase", input: input[path] }]);
  }
}

/**
 * A new task, for one member or several. Several get a copy each, sharing a group: each moves,
 * reports and is reviewed on their own copy. Each is told of theirs.
 */
export async function createTask(input: TeamTaskCreate, actor: Actor) {
  if (!isManager(actor)) throw forbidden();
  await checkPhase(input);
  const { assigneeIds, ...fields } = input;
  const ids = [...new Set(assigneeIds)];
  for (const id of ids) await checkAssignee(id);
  const groupId = ids.length > 1 ? randomUUID() : null;
  const tasks = await db
    .insert(teamTasks)
    .values(ids.map((assigneeId) => ({ ...fields, assigneeId, groupId, createdById: actor.id, createdByName: actor.name })))
    .returning();
  for (const task of tasks) {
    await event(task.id, actor, "created");
    if (task.assigneeId !== actor.id) await notify("assigned", task, { who: actor.name });
    await taskBell("task_assigned", task, { member: true }, actor);
  }
  return { ...tasks[0], created: tasks.length };
}

/** The manager's change of what the task is; given to someone else, they are told. */
export async function updateTask(id: number, input: TeamTaskInput, actor: Actor) {
  if (!isManager(actor)) throw forbidden();
  const before = await visibleTask(id, actor);
  await checkAssignee(input.assigneeId);
  await checkPhase(input);
  const task = one(await db.update(teamTasks).set(input).where(eq(teamTasks.id, id)).returning());
  if (before.assigneeId !== task.assigneeId) {
    await event(id, actor, "reassigned");
    if (task.assigneeId !== actor.id) await notify("assigned", task, { who: actor.name });
    await taskBell("task_assigned", task, { member: true }, actor);
  } else await event(id, actor, "edited");
  return task;
}

export async function deleteTask(id: number, actor: Actor) {
  if (!isManager(actor)) throw forbidden();
  one(await db.delete(teamTasks).where(eq(teamTasks.id, id)).returning({ id: teamTasks.id }));
  return { id };
}

/** Moves a task to a status, with what that means: when it started, was done, was confirmed. */
function statusChange(task: Task, to: TaskStatus, actor: Actor): Partial<Task> {
  const now = new Date();
  switch (to) {
    case "todo":
      return { status: to };
    case "in_progress":
      return { status: to, startedAt: task.startedAt ?? now, doneAt: null, confirmedAt: null, confirmedByName: null };
    case "done":
      return { status: to, startedAt: task.startedAt ?? now, doneAt: now, progress: 100, confirmedAt: null, confirmedByName: null };
    case "confirmed":
      return { status: to, progress: 100, doneAt: task.doneAt ?? now, confirmedAt: now, confirmedByName: actor.name };
  }
}

/**
 * What the member or the manager does to a task. The member: start it, set its progress, comment,
 * mark it done, move it among To do, In progress and Done. The manager also confirms it, sends it
 * back with a comment, reopens it, and keeps private notes.
 */
export async function actOnTask(id: number, action: TaskAction, actor: Actor) {
  const task = await visibleTask(id, actor);
  const manager = isManager(actor);
  const managerOnly = () => {
    if (!manager) throw forbidden();
  };
  const set = async (values: Partial<Task>) => one(await db.update(teamTasks).set(values).where(eq(teamTasks.id, id)).returning());
  if (task.status === "confirmed" && !manager) throw badRequest("invalidAction");

  switch (action.action) {
    case "start":
      if (task.status !== "todo") throw badRequest("invalidAction");
      await set(statusChange(task, "in_progress", actor));
      await event(id, actor, "started");
      break;
    case "progress": {
      const values: Partial<Task> = { progress: action.progress };
      if (task.status === "todo" && action.progress > 0) Object.assign(values, statusChange(task, "in_progress", actor), { progress: action.progress });
      await set(values);
      await event(id, actor, "progress", { progress: action.progress, text: action.text });
      if (action.text) await taskBell("task_comment", task, manager ? { member: true } : { managers: true }, actor);
      break;
    }
    case "comment":
      await event(id, actor, "comment", { text: action.text });
      // The other side hears of it: the member of the Admin's, the Admins of the member's.
      await taskBell("task_comment", task, manager ? { member: true } : { managers: true }, actor);
      break;
    case "note":
      managerOnly();
      await event(id, actor, "note", { text: action.text });
      break;
    case "done": {
      if (task.status === "done" || task.status === "confirmed") throw badRequest("invalidAction");
      const done = await set(statusChange(task, "done", actor));
      await event(id, actor, "done", { text: action.text });
      await notifyManagers(done, actor, action.text ?? null);
      await taskBell("task_done", done, { managers: true }, actor);
      break;
    }
    case "confirm":
      managerOnly();
      if (task.status !== "done") throw badRequest("invalidAction");
      await set(statusChange(task, "confirmed", actor));
      await event(id, actor, "confirmed", { text: action.text });
      await taskBell("task_confirmed", task, { member: true }, actor);
      break;
    case "return": {
      managerOnly();
      if (task.status !== "done" && task.status !== "confirmed") throw badRequest("invalidAction");
      const back = await set(statusChange(task, "in_progress", actor));
      await event(id, actor, "returned", { text: action.text });
      if (back.assigneeId && back.assigneeId !== actor.id) await notify("returned", back, { who: actor.name, comment: action.text });
      await taskBell("task_returned", back, { member: true }, actor);
      break;
    }
    case "reopen":
      managerOnly();
      if (task.status !== "confirmed") throw badRequest("invalidAction");
      await set(statusChange(task, "in_progress", actor));
      await event(id, actor, "reopened");
      break;
    case "move": {
      const to = action.status;
      if (to === task.status) break;
      // Into Done is marking it done; out of Done or Confirmed, by the manager, is sending it back.
      if (to === "done") return actOnTask(id, { action: "done", text: null }, actor);
      if (to === "confirmed") return actOnTask(id, { action: "confirm", text: null }, actor);
      if (!manager && !memberMayMove(task.status, to)) throw forbidden();
      await set(statusChange(task, to, actor));
      await event(id, actor, "moved", { detail: `${task.status}>${to}` });
      break;
    }
  }
  return getTask(id, actor);
}

// ---------------------------------------------------------------- emails

async function emailOf(userId: string | null) {
  if (!userId) return null;
  const [u] = await db.select({ email: users.email, name: users.name, banned: users.banned }).from(users).where(eq(users.id, userId));
  return u && !u.banned && !isPlaceholderEmail(u.email) ? u : null;
}

async function facts(task: Task) {
  const person = task.assigneeId ? (await db.select({ name: users.name }).from(users).where(eq(users.id, task.assigneeId)))[0] : undefined;
  return { title: task.title, requester: task.requester, requesterName: task.requesterName, priority: task.priority, dueDate: task.dueDate, assignee: person?.name ?? null };
}

const SETTING_OF: Record<TeamEmailKind, "notifyAssigned" | "notifyDone" | "notifyDue" | "notifyReturned"> = {
  assigned: "notifyAssigned",
  returned: "notifyReturned",
  done: "notifyDone",
  due: "notifyDue",
  overdue: "notifyDue",
};
const KIND_OF: Record<TeamEmailKind, "team_assigned" | "team_done" | "team_due" | "team_returned"> = {
  assigned: "team_assigned",
  returned: "team_returned",
  done: "team_done",
  due: "team_due",
  overdue: "team_due",
};

/** Emails people about a task, as Team Management's settings allow; a mail problem never fails the change. */
async function send(kind: TeamEmailKind, task: Task, to: { email: string; manager: boolean }[], p: { who: string; comment?: string | null }) {
  try {
    if (!to.length || !(await getSetting("team"))[SETTING_OF[kind]]) return;
    const [{ appUrl }, f] = await Promise.all([getMailConfig(), facts(task)]);
    await queueEmail(
      to.map((r) => ({
        kind: KIND_OF[kind],
        to: r.email,
        ...teamTaskEmail(kind, { task: f, who: p.who, comment: p.comment, open: (locale: Locale) => `${appUrl}/${locale}/${r.manager ? "team" : "my-work"}?task=${task.id}` }),
      })),
    );
  } catch (error) {
    console.error(`Could not prepare the team ${kind} email:`, error);
  }
}

/** To the member it is for. */
async function notify(kind: "assigned" | "returned", task: Task, p: { who: string; comment?: string | null }) {
  const member = await emailOf(task.assigneeId);
  if (member) await send(kind, task, [{ email: member.email, manager: false }], p);
}

/** The Admins a task's news goes to: the one who gave it, else every Admin. */
async function managersOf(task: Task) {
  const giver = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, task.createdById ?? ""));
  return giver[0] && can(giver[0].role, "manager") ? [giver[0].id] : (await db.select({ id: users.id }).from(users).where(eq(users.role, "admin"))).map((u) => u.id);
}

/** The bell: the member's opens My work, an Admin's the team board, on the task. */
async function taskBell(kind: NotificationKind, task: Task, to: { member?: boolean; managers?: boolean }, actor: { id: string | null; name: string } | null, extra: Record<string, string | number | null> = {}) {
  const params = { title: task.title, ...extra };
  if (to.member) await bell([task.assigneeId], kind, { actor, link: `/my-work?task=${task.id}`, params });
  if (to.managers) await bell((await managersOf(task)).filter((id) => id !== task.assigneeId || !to.member), kind, { actor, link: `/team?task=${task.id}`, params });
}

/** Done, to review: to the Admin who gave it, else every Admin; not to the one who did it. */
async function notifyManagers(task: Task, actor: Actor, comment: string | null) {
  const giver = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, task.createdById ?? ""));
  const ids = giver[0] && can(giver[0].role, "manager") ? [giver[0].id] : (await db.select({ id: users.id }).from(users).where(eq(users.role, "admin"))).map((u) => u.id);
  const people = (await Promise.all(ids.filter((i) => i !== actor.id).map(emailOf))).filter((u) => u !== null);
  await send("done", task, people.map((u) => ({ email: u.email, manager: true })), { who: actor.name, comment });
}

/**
 * Once a working day, from 7 in the morning in Riyadh: the tasks due by the next working day, and
 * every one overdue, to the manager who gave them and the member they are for. Each task once a
 * day, and none on Friday or Saturday.
 */
export async function remindDueTasks(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", hourCycle: "h23" }).format(now));
  if (hour < 7) return 0;
  const today = isoDate(now);
  // Nobody is reminded on the weekend. Thursday's reminder covers what falls due by Sunday.
  if (isWeekend(today)) return 0;
  const due = await db
    .select()
    .from(teamTasks)
    .where(
      and(
        inArray(teamTasks.status, ["todo", "in_progress"]),
        lte(teamTasks.dueDate, nextWorkday(today)),
        or(isNull(teamTasks.remindedOn), lte(teamTasks.remindedOn, addDays(today, -1))),
      ),
    );
  for (const task of due) {
    // Marked first, so a mail problem never repeats it within the minute.
    await db.update(teamTasks).set({ remindedOn: today }).where(eq(teamTasks.id, task.id));
    // Due by the next working day: due; past its day: overdue.
    const kind: TeamEmailKind = task.dueDate! < today ? "overdue" : "due";
    const [giver, member] = await Promise.all([emailOf(task.createdById), emailOf(task.assigneeId)]);
    const to = [...(giver ? [{ email: giver.email, manager: true }] : []), ...(member && member.email !== giver?.email ? [{ email: member.email, manager: false }] : [])];
    await send(kind, task, to, { who: member?.name ?? "" });
    await taskBell(kind === "overdue" ? "task_overdue" : "task_due", task, { member: true, managers: true }, null, { due: task.dueDate });
  }
  return due.length;
}
