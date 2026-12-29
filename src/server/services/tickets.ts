import { and, asc, desc, eq, getTableColumns } from "drizzle-orm";
import type { z } from "zod";
import { ref } from "@/lib/domain";
import { can, canEdit } from "@/lib/permissions";
import type { commentCreate, ticketCreate, ticketUpdate } from "@/lib/schemas";
import { dueAt } from "@/lib/sla";
import { isReopen, nextStatuses } from "@/lib/workflows";
import { audit } from "../audit";
import type { SessionUser } from "../auth";
import { db } from "../db";
import { assets, auditLog, employees, idCards, ticketComments, tickets, users } from "../db/schema";
import { badRequest, forbidden, notFound, one } from "../http";
import { getSetting } from "../settings";
import { heldAsset } from "./me";
import { notify as bell, accountOf, accountsWithRole } from "./notifications";
import { notifyAssigned, notifyNewTicket, notifyResolved } from "./notify";
import { autoCloseAt } from "./respond";

const columns = {
  ...getTableColumns(tickets),
  requesterName: employees.name,
  requesterEmail: employees.email,
  requesterDepartment: employees.department,
  assigneeName: users.name,
};

const withNames = () =>
  db
    .select(columns)
    .from(tickets)
    .innerJoin(employees, eq(employees.id, tickets.requesterId))
    .leftJoin(users, eq(users.id, tickets.assigneeId));

/** IT sees every ticket; anyone else sees only the tickets they raised. */
function scope(user: SessionUser) {
  if (can(user.role, "it")) return undefined;
  return eq(tickets.requesterId, user.employeeId ?? -1);
}

/** The tickets one may change: every one for IT; only their own for anyone else, an Executive too. */
function writable(user: SessionUser) {
  if (canEdit(user.role, "it")) return undefined;
  return eq(tickets.requesterId, user.employeeId ?? -1);
}

/**
 * What the ticket lists show, filter on and export. The description and resolution are left for
 * the ticket itself: with the imported log they made the list many megabytes.
 */
const listColumns = {
  id: tickets.id,
  type: tickets.type,
  subject: tickets.subject,
  status: tickets.status,
  priority: tickets.priority,
  issueType: tickets.issueType,
  location: tickets.location,
  channel: tickets.channel,
  requesterId: tickets.requesterId,
  assigneeId: tickets.assigneeId,
  dueAt: tickets.dueAt,
  createdAt: tickets.createdAt,
  resolvedAt: tickets.resolvedAt,
  closedAt: tickets.closedAt,
  satisfaction: tickets.satisfaction,
  requesterName: employees.name,
  assigneeName: users.name,
};

export async function listTickets(user: SessionUser, options: { mine?: boolean } = {}) {
  return db
    .select(listColumns)
    .from(tickets)
    .innerJoin(employees, eq(employees.id, tickets.requesterId))
    .leftJoin(users, eq(users.id, tickets.assigneeId))
    .where(options.mine ? eq(tickets.requesterId, user.employeeId ?? -1) : scope(user))
    .orderBy(desc(tickets.createdAt));
}

/** One ticket with its conversation and history. Out-of-scope tickets are reported as missing. */
export async function getTicket(user: SessionUser, id: number) {
  const ticket = one(await withNames().where(and(eq(tickets.id, id), scope(user))));
  const [comments, history, asset, card] = await Promise.all([
    db.select().from(ticketComments).where(eq(ticketComments.ticketId, id)).orderBy(asc(ticketComments.createdAt), asc(ticketComments.id)),
    db
      .select({ id: auditLog.id, at: auditLog.at, userId: auditLog.userId, userName: auditLog.userName, action: auditLog.action, summary: auditLog.summary })
      .from(auditLog)
      .where(and(eq(auditLog.entity, "ticket"), eq(auditLog.entityId, String(id))))
      .orderBy(asc(auditLog.at), asc(auditLog.id)),
    ticket.assetId
      ? db.select({ id: assets.id, name: assets.name }).from(assets).where(eq(assets.id, ticket.assetId))
      : [],
    // An ID card request carries the card to print.
    db.select({ id: idCards.id, status: idCards.status, handedOverAt: idCards.handedOverAt }).from(idCards).where(eq(idCards.ticketId, id)),
  ]);
  // A resolved ticket closes by itself if the requester does not answer; say when.
  const closesAt = ticket.status === "resolved" && ticket.resolvedAt ? await autoCloseAt(ticket.resolvedAt) : null;
  return { ...ticket, comments, history, asset: asset[0] ?? null, idCard: card[0] ?? null, closesAt };
}

/** How the request reached IT may be left out, as it is for tickets the system opens itself. */
type NewTicket = Omit<z.infer<typeof ticketCreate>, "channel"> & { channel?: string | null };

export async function createTicket(user: SessionUser, input: NewTicket) {
  const it = canEdit(user.role, "it");
  const requesterId = it ? input.requesterId : user.employeeId;
  if (!requesterId) {
    throw it ? badRequest("Choose who the ticket is for") : forbidden("Your account is not linked to an employee record");
  }
  // People outside IT describe the problem; IT sets priority and assignment. They may name one of
  // their own devices as the one affected.
  const priority = it ? input.priority : "medium";
  const now = new Date();
  const row = one(
    await db
      .insert(tickets)
      .values({
        type: input.type,
        subject: input.subject,
        description: input.description,
        issueType: input.issueType,
        location: input.location,
        // Raised by the person themselves, it came through the app; IT says how it reached them.
        channel: it ? (input.channel ?? null) : "app",
        priority,
        requesterId,
        assigneeId: it ? input.assigneeId : null,
        assetId: it ? input.assetId : await heldAsset(input.assetId, requesterId),
        dueAt: dueAt(now, priority, await getSetting("sla"), input.issueType),
        createdBy: user.id,
        createdAt: now,
      })
      .returning(),
  );
  await audit(user, "create", "ticket", row.id, `Opened ${ref("ticket", row.id)}: ${row.subject}`);
  await (row.assigneeId ? notifyAssigned(row, user) : notifyNewTicket(row, user.id));
  // The bell: the person it is given to, else every Admin and IT Admin.
  const about = { actor: user, link: `/tickets/${row.id}`, params: { ref: ref("ticket", row.id), title: row.subject } };
  if (row.assigneeId) await bell([row.assigneeId], "ticket_assigned", about);
  else await bell(await accountsWithRole(["admin", "it_admin"]), "ticket_new", about);
  return row;
}

export async function updateTicket(user: SessionUser, id: number, input: z.infer<typeof ticketUpdate>) {
  const current = one(await db.select().from(tickets).where(and(eq(tickets.id, id), writable(user))));
  const it = canEdit(user.role, "it");
  if (!it && Object.keys(input).some((k) => k !== "status" && k !== "satisfaction")) throw forbidden();

  const changes: Partial<typeof tickets.$inferInsert> = {};
  const notes: string[] = [];

  if (input.status && input.status !== current.status) {
    if (!nextStatuses(user.role, current.status).includes(input.status)) {
      throw badRequest(`A ticket cannot move from ${current.status} to ${input.status}`);
    }
    changes.status = input.status;
    notes.push(`status ${input.status}`);
    if (input.status === "resolved") {
      changes.resolvedAt = new Date();
      changes.resolution = input.resolution;
    }
    if (input.status === "closed") {
      changes.closedAt = new Date();
      changes.satisfaction = input.satisfaction ?? null;
      if (input.satisfaction) notes.push(`rated ${input.satisfaction}/5`);
    }
    if (isReopen(current.status, input.status)) {
      changes.reopenCount = current.reopenCount + 1;
      changes.resolvedAt = null;
      changes.closedAt = null;
      changes.satisfaction = null;
    }
  }
  if (it) {
    if (input.priority && input.priority !== current.priority) {
      changes.priority = input.priority;
      notes.push(`priority ${input.priority}`);
    }
    if (input.assigneeId !== undefined && input.assigneeId !== current.assigneeId) {
      changes.assigneeId = input.assigneeId;
      notes.push(input.assigneeId ? "reassigned" : "unassigned");
    }
    if (input.issueType && input.issueType !== current.issueType) {
      changes.issueType = input.issueType;
      notes.push(`issue type ${input.issueType}`);
    }
    if (input.channel !== undefined && input.channel !== current.channel) {
      changes.channel = input.channel;
      notes.push(input.channel ? `received by ${input.channel}` : "received by cleared");
    }
    // The target follows the priority or the issue type; the clock always runs from when it opened.
    if (changes.priority || changes.issueType) {
      changes.dueAt = dueAt(current.createdAt, changes.priority ?? current.priority, await getSetting("sla"), changes.issueType ?? current.issueType);
    }
    if (input.assetId !== undefined && input.assetId !== current.assetId) {
      changes.assetId = input.assetId;
      notes.push("linked asset changed");
    }
  }
  if (notes.length === 0) return current;

  const row = one(await db.update(tickets).set(changes).where(eq(tickets.id, id)).returning());
  await audit(user, "update", "ticket", id, `Updated ${ref("ticket", id)}: ${notes.join(", ")}`);
  if (changes.status === "resolved") await notifyResolved(row);
  if (changes.assigneeId) await notifyAssigned(row, user);
  const params = { ref: ref("ticket", id), title: row.subject };
  if (changes.status === "resolved") await bell([await accountOf(row.requesterId)], "ticket_resolved", { actor: user, link: `/requests/${id}`, params });
  if (changes.assigneeId) await bell([changes.assigneeId], "ticket_assigned", { actor: user, link: `/tickets/${id}`, params });
  return row;
}

export async function addComment(user: SessionUser, id: number, input: z.infer<typeof commentCreate>) {
  const [ticket] = await db
    .select({ id: tickets.id, subject: tickets.subject, requesterId: tickets.requesterId, assigneeId: tickets.assigneeId })
    .from(tickets)
    .where(and(eq(tickets.id, id), writable(user)));
  if (!ticket) throw notFound();
  const row = one(
    await db.insert(ticketComments).values({ ticketId: id, authorId: user.id, authorName: user.name, body: input.body }).returning(),
  );
  await audit(user, "comment", "ticket", id, `Commented on ${ref("ticket", id)}`);
  // The bell: the requester sees IT's reply on their request; the person working it sees the rest.
  const params = { ref: ref("ticket", id), title: ticket.subject };
  await bell([await accountOf(ticket.requesterId)], "ticket_reply", { actor: user, link: `/requests/${id}`, params });
  await bell([ticket.assigneeId], "ticket_reply", { actor: user, link: `/tickets/${id}`, params });
  return row;
}
