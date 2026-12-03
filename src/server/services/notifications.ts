import { and, count, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import type { NotificationKind } from "@/lib/domain";
import { db } from "../db";
import { notifications, users } from "../db/schema";
import { one } from "../http";

/**
 * The bell's notifications: what happened that each person should know of. Given with the people
 * to tell; the one who did it is never told of their own doing. Never fails what caused it: a
 * notification that cannot be written is logged, and the change stands.
 */

type Actor = { id: string | null; name: string } | null;
const DAY_MS = 86_400_000;
/** Kept this long, read or not. */
export const KEEP_DAYS = 90;

export async function notify(
  to: (string | null | undefined)[],
  kind: NotificationKind,
  what: { actor: Actor; link: string; params?: Record<string, string | number | null | undefined> },
) {
  try {
    const people = [...new Set(to.filter((id): id is string => !!id && id !== what.actor?.id))];
    if (people.length === 0) return;
    // Only active accounts are told.
    const active = await db.select({ id: users.id, banned: users.banned }).from(users).where(inArray(users.id, people));
    const ids = active.filter((u) => !u.banned).map((u) => u.id);
    if (ids.length === 0) return;
    const params = Object.fromEntries(Object.entries(what.params ?? {}).filter(([, v]) => v !== null && v !== undefined)) as Record<string, string | number>;
    await db.insert(notifications).values(ids.map((userId) => ({ userId, kind, actorId: what.actor?.id ?? null, actorName: what.actor?.name ?? null, params, link: what.link })));
  } catch (error) {
    console.error(`Could not write the ${kind} notification:`, error);
  }
}

/** A person's latest notifications, newest first, and how many are unread. */
export async function myNotifications(userId: string, limit = 30) {
  const [list, [{ unread }]] = await Promise.all([
    db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(limit),
    db.select({ unread: count() }).from(notifications).where(and(eq(notifications.userId, userId), isNull(notifications.readAt))),
  ]);
  return { unread, list };
}

/** One of one's own notifications, read. */
export async function markRead(userId: string, id: number) {
  return one(
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
      .returning({ id: notifications.id }),
  );
}

/** All one's notifications, read. */
export async function markAllRead(userId: string) {
  const rows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  return { read: rows.length };
}

/** Clears notifications older than the keeping time; run once a day. */
export async function pruneNotifications(now = new Date()) {
  await db.delete(notifications).where(lt(notifications.createdAt, new Date(now.getTime() - KEEP_DAYS * DAY_MS)));
}

/** The accounts with a role among `roles`, for telling a team. */
export async function accountsWithRole(roles: string[]) {
  return (await db.select({ id: users.id }).from(users).where(inArray(users.role, roles))).map((u) => u.id);
}

/** The account linked to a directory entry, if it has one. */
export async function accountOf(employeeId: number | null | undefined) {
  if (!employeeId) return null;
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.employeeId, employeeId)).limit(1);
  return u?.id ?? null;
}
