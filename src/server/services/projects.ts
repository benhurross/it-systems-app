import { and, asc, desc, eq, exists, getTableColumns, inArray, max, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { ref } from "@/lib/domain";
import { can, canEdit, isReadOnly } from "@/lib/permissions";
import { spreadPhases } from "@/lib/projects";
import { evaluationScore } from "@/lib/projects";
import type { phaseInput, projectCreate, projectInput, projectItemInput, projectUpdateInput, recommendationInput, stakeholderInput } from "@/lib/schemas";
import { audit } from "../audit";
import type { SessionUser } from "../auth";
import { db } from "../db";
import { attachments, employees, projectItems, projectPeople, projectPhases, projects, projectUpdates, teamTasks, users } from "../db/schema";
import { removeStoredFile } from "../files";
import { accountsWithRole, notify as bell } from "./notifications";
import { forbidden, notFound, one } from "../http";

/**
 * IT projects. A project has phases, in order, and its tasks are Team Management tasks in those
 * phases: given, moved, reviewed and confirmed as any other, and dated within their phase. Only an
 * Admin creates a project, or deletes it, or changes its phases or tasks; an Admin or the project's
 * owner changes what it is (purpose, scope, type, health, budget), its lists (evaluation,
 * deliverables, risks, links), its people, its documents and its recommendation. An Admin sees every
 * project; anyone else the projects they own or have a task in, and may post updates to them. In a
 * project's timeline, a confidential task is seen only by the member it is for and the Admins.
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
  const rows = await withOwner().where(visible(actor)).orderBy(desc(projects.createdAt));
  const scores = await evaluationScores(rows.filter((r) => r.type === "evaluation").map((r) => r.id));
  return rows.map((r) => ({ ...r, evaluation: (scores as Record<number, ReturnType<typeof evaluationScore>>)[r.id] ?? null }));
}

/** The project, if the actor may see it (else not found); with `edit`, if they may also change it. */
export async function projectAccess(id: number, actor: SessionUser, need: "view" | "edit") {
  const [project] = await db.select().from(projects).where(and(eq(projects.id, id), visible(actor)));
  if (!project) throw notFound();
  if (need === "edit" && !mayEdit(project, actor)) throw forbidden();
  return project;
}

/** An Admin, or the project's owner. */
const mayEdit = (project: { ownerId: string | null }, actor: SessionUser) => isAdmin(actor) || project.ownerId === actor.id;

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
  const [items, people, updates, [{ documents }]] = await Promise.all([
    db.select().from(projectItems).where(eq(projectItems.projectId, id)).orderBy(asc(projectItems.position), asc(projectItems.id)),
    db
      .select({ id: projectPeople.id, employeeId: projectPeople.employeeId, role: projectPeople.role, name: employees.name, jobTitle: employees.jobTitle, email: employees.email })
      .from(projectPeople)
      .innerJoin(employees, eq(employees.id, projectPeople.employeeId))
      .where(eq(projectPeople.projectId, id))
      .orderBy(asc(projectPeople.role), asc(employees.name)),
    db.select().from(projectUpdates).where(eq(projectUpdates.projectId, id)).orderBy(desc(projectUpdates.createdAt), desc(projectUpdates.id)).limit(100),
    db
      .select({ documents: sql<number>`count(*)`.mapWith(Number) })
      .from(attachments)
      .where(and(eq(attachments.entity, "project"), eq(attachments.entityId, id))),
  ]);
  const criteria = items.filter((i) => i.kind === "criterion");
  return {
    ...project,
    progress: summary(tasks).progress,
    phases: phases.map((p) => ({ ...p, ...summary(ofPhase(p.id)) })),
    tasks,
    criteria,
    evaluation: evaluationScore(criteria),
    deliverables: items.filter((i) => i.kind === "deliverable"),
    risks: items.filter((i) => i.kind === "risk"),
    links: items.filter((i) => i.kind === "link"),
    people,
    updates,
    documents,
    /** What the actor may do here: change it (an Admin or its owner), and give its tasks (an Admin). */
    // What the page offers; one who only looks (an Executive) is offered nothing to change.
    mayEdit: !isReadOnly(actor.role) && mayEdit(project, actor),
    mayPlan: canEdit(actor.role, "manager"),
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
  await bell([row.ownerId], "project_owner", { actor, link: `/projects/${row.id}`, params: { project: row.name } });
  return row;
}

/** Everyone a project's news goes to: its owner, those with its tasks, and the Admins. */
async function onProject(projectId: number, ownerId: string | null) {
  const tasked = await db.selectDistinct({ id: teamTasks.assigneeId }).from(teamTasks).where(eq(teamTasks.projectId, projectId));
  return [ownerId, ...tasked.map((t) => t.id), ...(await accountsWithRole(["admin"]))];
}

/** What the project is: by an Admin or its owner (only an Admin gives it another owner). */
export async function updateProject(id: number, input: z.infer<typeof projectInput>, actor: SessionUser) {
  const current = await projectAccess(id, actor, "edit");
  if (!isAdmin(actor) && input.ownerId !== current.ownerId) throw forbidden();
  const row = one(await db.update(projects).set(input).where(eq(projects.id, id)).returning());
  await audit(actor, "update", "project", id, `Updated ${ref("project", id)}: ${row.name} (${row.status})`);
  // The bell: a new owner is told; a change of status or health goes to everyone on it.
  const link = `/projects/${id}`;
  if (row.ownerId && row.ownerId !== current.ownerId) await bell([row.ownerId], "project_owner", { actor, link, params: { project: row.name } });
  const to = await onProject(id, row.ownerId);
  if (row.status !== current.status) await bell(to, "project_changed", { actor, link, params: { project: row.name, field: "status", value: row.status } });
  if (row.health !== current.health) await bell(to, "project_changed", { actor, link, params: { project: row.name, field: "health", value: row.health } });
  return row;
}

/** Removes a project, its phases, tasks, lists, people, updates and documents for good. */
export async function deleteProject(id: number, actor: SessionUser) {
  mustBeAdmin(actor);
  const row = one(await db.delete(projects).where(eq(projects.id, id)).returning());
  const files = await db
    .delete(attachments)
    .where(and(eq(attachments.entity, "project"), eq(attachments.entityId, id)))
    .returning({ key: attachments.storageKey });
  for (const f of files) await removeStoredFile(f.key);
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

// ---------------------------------------------------------------- evaluation, deliverables, risks, links

const ITEM_WORDS = { criterion: "evaluation area", deliverable: "deliverable", risk: "risk", link: "link" } as const;

export async function addItem(projectId: number, input: z.infer<typeof projectItemInput>, actor: SessionUser) {
  await projectAccess(projectId, actor, "edit");
  const [{ last }] = await db
    .select({ last: max(projectItems.position) })
    .from(projectItems)
    .where(and(eq(projectItems.projectId, projectId), eq(projectItems.kind, input.kind)));
  const row = one(await db.insert(projectItems).values({ ...input, weight: input.kind === "criterion" ? (input.weight ?? 1) : null, projectId, position: (last ?? -1) + 1 }).returning());
  await audit(actor, "update", "project", projectId, `Added the ${ITEM_WORDS[row.kind]} "${row.title}" to ${ref("project", projectId)}`);
  return row;
}

async function itemFor(id: number, actor: SessionUser) {
  const item = one(await db.select().from(projectItems).where(eq(projectItems.id, id)));
  await projectAccess(item.projectId, actor, "edit");
  return item;
}

export async function updateItem(id: number, input: z.infer<typeof projectItemInput>, actor: SessionUser) {
  const before = await itemFor(id, actor);
  const row = one(
    await db
      .update(projectItems)
      .set({ ...input, kind: before.kind, weight: before.kind === "criterion" ? (input.weight ?? 1) : null })
      .where(eq(projectItems.id, id))
      .returning(),
  );
  await audit(actor, "update", "project", row.projectId, `Changed the ${ITEM_WORDS[row.kind]} "${row.title}" of ${ref("project", row.projectId)}`);
  return row;
}

/** Moves a line one place up or down its list. */
export async function moveItem(id: number, direction: "up" | "down", actor: SessionUser) {
  const item = await itemFor(id, actor);
  const list = await db
    .select()
    .from(projectItems)
    .where(and(eq(projectItems.projectId, item.projectId), eq(projectItems.kind, item.kind)))
    .orderBy(asc(projectItems.position), asc(projectItems.id));
  const at = list.findIndex((i) => i.id === id);
  const to = direction === "up" ? at - 1 : at + 1;
  if (to < 0 || to >= list.length) return item;
  [list[at], list[to]] = [list[to], list[at]];
  await db.transaction(async (tx) => {
    for (const [position, i] of list.entries()) await tx.update(projectItems).set({ position }).where(eq(projectItems.id, i.id));
  });
  return { ...item, position: to };
}

export async function deleteItem(id: number, actor: SessionUser) {
  const item = await itemFor(id, actor);
  await db.delete(projectItems).where(eq(projectItems.id, id));
  await audit(actor, "update", "project", item.projectId, `Removed the ${ITEM_WORDS[item.kind]} "${item.title}" from ${ref("project", item.projectId)}`);
  return { id };
}

/** The evaluation's outcome, why, and who decided when; none, to take it back. */
export async function setRecommendation(projectId: number, input: z.infer<typeof recommendationInput>, actor: SessionUser) {
  await projectAccess(projectId, actor, "edit");
  const decided = input.recommendation ? { decidedByName: actor.name, decidedAt: new Date() } : { decidedByName: null, decidedAt: null };
  const row = one(
    await db
      .update(projects)
      .set({ recommendation: input.recommendation, recommendationNote: input.recommendation ? input.note : null, ...decided })
      .where(eq(projects.id, projectId))
      .returning(),
  );
  await audit(actor, "update", "project", projectId, input.recommendation ? `Recommended "${input.recommendation.replace(/_/g, " ")}" for ${ref("project", projectId)}` : `Withdrew the recommendation for ${ref("project", projectId)}`);
  if (input.recommendation) {
    await db.insert(projectUpdates).values({
      projectId,
      kind: "decision",
      body: `Recommendation: ${input.recommendation.replace(/_/g, " ")}${input.note ? `. ${input.note}` : ""}`,
      userId: actor.id,
      userName: actor.name,
    });
    await bell(await onProject(projectId, row.ownerId), "project_decision", {
      actor,
      link: `/projects/${projectId}`,
      params: { project: row.name, recommendation: input.recommendation },
    });
  }
  return row;
}

// ---------------------------------------------------------------- people and updates

export async function addPerson(projectId: number, input: z.infer<typeof stakeholderInput>, actor: SessionUser) {
  await projectAccess(projectId, actor, "edit");
  const employee = one(await db.select().from(employees).where(eq(employees.id, input.employeeId)));
  const [row] = await db.insert(projectPeople).values({ ...input, projectId }).onConflictDoNothing().returning();
  await audit(actor, "update", "project", projectId, `Added ${employee.name} to ${ref("project", projectId)} as ${input.role}`);
  return row ?? { projectId, ...input };
}

export async function removePerson(id: number, actor: SessionUser) {
  const row = one(await db.select().from(projectPeople).where(eq(projectPeople.id, id)));
  await projectAccess(row.projectId, actor, "edit");
  await db.delete(projectPeople).where(eq(projectPeople.id, id));
  return { id };
}

/** An update from anyone who sees the project; a decision only from an Admin or its owner. */
export async function addUpdate(projectId: number, input: z.infer<typeof projectUpdateInput>, actor: SessionUser) {
  const project = await projectAccess(projectId, actor, input.kind === "decision" ? "edit" : "view");
  const row = one(await db.insert(projectUpdates).values({ projectId, ...input, userId: actor.id, userName: actor.name }).returning());
  await bell(await onProject(projectId, project.ownerId), input.kind === "decision" ? "project_decision" : "project_update", {
    actor,
    link: `/projects/${projectId}`,
    params: { project: project.name, text: input.body.length > 120 ? `${input.body.slice(0, 117)}…` : input.body },
  });
  return row;
}

/** Its writer, an Admin or the project's owner takes an update back. */
export async function deleteUpdate(id: number, actor: SessionUser) {
  const row = one(await db.select().from(projectUpdates).where(eq(projectUpdates.id, id)));
  const project = await projectAccess(row.projectId, actor, "view");
  if (row.userId !== actor.id && !mayEdit(project, actor)) throw forbidden();
  await db.delete(projectUpdates).where(eq(projectUpdates.id, id));
  return { id };
}

/** For the projects list: each project's evaluation score, where it has scored areas. */
export async function evaluationScores(ids: number[]) {
  if (ids.length === 0) return {};
  const rows = await db.select().from(projectItems).where(and(inArray(projectItems.projectId, ids), eq(projectItems.kind, "criterion")));
  return Object.fromEntries(ids.map((id) => [id, evaluationScore(rows.filter((r) => r.projectId === id))]));
}
