import { and, asc, desc, eq, exists, getTableColumns, max, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { ref } from "@/lib/domain";
import { can } from "@/lib/permissions";
import { spreadPhases } from "@/lib/projects";
import type { phaseInput, projectCreate, projectInput } from "@/lib/schemas";
import { audit } from "../audit";
import type { SessionUser } from "../auth";
import { db } from "../db";
import { projectPhases, projects, teamTasks, users } from "../db/schema";
import { forbidden, notFound, one } from "../http";

/**
 * IT projects. A project has phases, in order, and its tasks are Team Management tasks in those
 * phases: given, moved, reviewed and confirmed as any other, and dated within their phase. Only an
 * Admin creates or changes a project, its phases or its tasks; an Admin sees every project, anyone
 * else the projects they have a task in or own. In a project's timeline, a confidential task is
 * seen only by the member it is for and the Admins.
 */

const isAdmin = (actor: SessionUser) => can(actor.role, "manager");
const mustBeAdmin = (actor: SessionUser) => {
  if (!isAdmin(actor)) throw forbidden();
};

/** A project's tasks counted: all, and those confirmed. */
const count = (status?: string) =>
  sql<number>`(select count(*) from ${teamTasks} where ${teamTasks.projectId} = ${projects.id}${status ? sql` and ${teamTasks.status} = ${status}` : sql``})`.mapWith(Number);

/** Projects the actor may see: all, for an Admin; else those they own or have a task in. */
function visible(actor: SessionUser) {
  if (isAdmin(actor)) return undefined;
  return or(
    eq(projects.ownerId, actor.id),
    exists(db.select({ one: sql`1` }).from(teamTasks).where(and(eq(teamTasks.projectId, projects.id), eq(teamTasks.assigneeId, actor.id)))),
  );
}

const withOwner = () =>
  db
    .select({ ...getTableColumns(projects), ownerName: users.name, taskCount: count(), doneCount: count("confirmed") })
    .from(projects)
    .leftJoin(users, eq(users.id, projects.ownerId));

export async function listProjects(actor: SessionUser) {
  return withOwner().where(visible(actor)).orderBy(desc(projects.createdAt));
}

/** A project with its phases, in order, and its tasks, as the actor may see them. */
export async function getProject(id: number, actor: SessionUser) {
  const [project] = await withOwner().where(and(eq(projects.id, id), visible(actor)));
  if (!project) throw notFound();
  const [phases, tasks] = await Promise.all([
    db.select().from(projectPhases).where(eq(projectPhases.projectId, id)).orderBy(asc(projectPhases.position), asc(projectPhases.id)),
    db
      .select({
        id: teamTasks.id,
        title: teamTasks.title,
        assigneeId: teamTasks.assigneeId,
        assigneeName: users.name,
        status: teamTasks.status,
        progress: teamTasks.progress,
        priority: teamTasks.priority,
        startDate: teamTasks.startDate,
        dueDate: teamTasks.dueDate,
        phaseId: teamTasks.phaseId,
        groupId: teamTasks.groupId,
        confidential: teamTasks.confidential,
      })
      .from(teamTasks)
      .leftJoin(users, eq(users.id, teamTasks.assigneeId))
      .where(
        and(
          eq(teamTasks.projectId, id),
          isAdmin(actor) ? undefined : or(eq(teamTasks.confidential, false), eq(teamTasks.assigneeId, actor.id)),
        ),
      )
      .orderBy(asc(teamTasks.startDate), asc(teamTasks.dueDate), asc(teamTasks.id)),
  ]);
  // Each phase's tasks counted and their progress averaged; finished when all are confirmed.
  const ofPhase = (phaseId: number | null) => tasks.filter((t) => t.phaseId === phaseId);
  const summary = (list: typeof tasks) => ({
    taskCount: list.length,
    doneCount: list.filter((t) => t.status === "confirmed").length,
    progress: list.length ? Math.round(list.reduce((n, t) => n + t.progress, 0) / list.length) : 0,
  });
  return {
    ...project,
    progress: summary(tasks).progress,
    phases: phases.map((p) => ({ ...p, ...summary(ofPhase(p.id)) })),
    tasks,
  };
}

/** A new project, with its phases sharing out its days. */
export async function createProject(input: z.infer<typeof projectCreate>, actor: SessionUser) {
  mustBeAdmin(actor);
  const { phases, ...fields } = input;
  const row = one(await db.insert(projects).values(fields).returning());
  if (phases.length) {
    const days = spreadPhases(row.startDate, row.dueDate, phases.length);
    await db.insert(projectPhases).values(phases.map((name, position) => ({ projectId: row.id, name, position, ...days[position] })));
  }
  await audit(actor, "create", "project", row.id, `Created ${ref("project", row.id)}: ${row.name}`);
  return row;
}

export async function updateProject(id: number, input: z.infer<typeof projectInput>, actor: SessionUser) {
  mustBeAdmin(actor);
  const row = one(await db.update(projects).set(input).where(eq(projects.id, id)).returning());
  await audit(actor, "update", "project", id, `Updated ${ref("project", id)}: ${row.name} (${row.status})`);
  return row;
}

/** Removes a project, its phases and its tasks for good. */
export async function deleteProject(id: number, actor: SessionUser) {
  mustBeAdmin(actor);
  const row = one(await db.delete(projects).where(eq(projects.id, id)).returning());
  await audit(actor, "delete", "project", id, `Deleted ${ref("project", id)}: ${row.name}`);
  return { id };
}

// ---------------------------------------------------------------- phases

export async function createPhase(projectId: number, input: z.infer<typeof phaseInput>, actor: SessionUser) {
  mustBeAdmin(actor);
  one(await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)));
  const [{ last }] = await db.select({ last: max(projectPhases.position) }).from(projectPhases).where(eq(projectPhases.projectId, projectId));
  const row = one(await db.insert(projectPhases).values({ ...input, projectId, position: (last ?? -1) + 1 }).returning());
  await audit(actor, "update", "project", projectId, `Added the phase "${row.name}" to ${ref("project", projectId)}`);
  return row;
}

export async function updatePhase(id: number, input: z.infer<typeof phaseInput>, actor: SessionUser) {
  mustBeAdmin(actor);
  const row = one(await db.update(projectPhases).set(input).where(eq(projectPhases.id, id)).returning());
  await audit(actor, "update", "project", row.projectId, `Changed the phase "${row.name}" of ${ref("project", row.projectId)}`);
  return row;
}

/** Moves a phase one place earlier or later. */
export async function movePhase(id: number, direction: "up" | "down", actor: SessionUser) {
  mustBeAdmin(actor);
  const phase = one(await db.select().from(projectPhases).where(eq(projectPhases.id, id)));
  const order = await db.select().from(projectPhases).where(eq(projectPhases.projectId, phase.projectId)).orderBy(asc(projectPhases.position), asc(projectPhases.id));
  const at = order.findIndex((p) => p.id === id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (to < 0 || to >= order.length) return phase;
  [order[at], order[to]] = [order[to], order[at]];
  await db.transaction(async (tx) => {
    for (const [position, p] of order.entries()) await tx.update(projectPhases).set({ position }).where(eq(projectPhases.id, p.id));
  });
  return { ...phase, position: to };
}

/** Removes a phase; its tasks stay in the project, in no phase. */
export async function deletePhase(id: number, actor: SessionUser) {
  mustBeAdmin(actor);
  const row = one(await db.delete(projectPhases).where(eq(projectPhases.id, id)).returning());
  await audit(actor, "update", "project", row.projectId, `Removed the phase "${row.name}" from ${ref("project", row.projectId)}`);
  return { id };
}
