import { and, count, eq, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import type { roomInput, roomRename } from "@/lib/schemas";
import { audit, type Actor } from "../audit";
import { db } from "../db";
import { assets, extraRooms, floorPlans, networkOutlets, type PlanRoom } from "../db/schema";
import { badRequest, HttpError } from "../http";

/** A room's name as kept: trimmed, single spaces. */
export const tidyRoom = (name: string) => name.trim().replace(/\s+/g, " ");
const same = (a: string, b: string) => tidyRoom(a).toLowerCase() === tidyRoom(b).toLowerCase();
/** The rows of a table in a room: its name matched without case or extra spaces, on the same plan or on none. */
const inRoom = (column: typeof assets.room | typeof networkOutlets.room, planColumn: typeof assets.planId | typeof networkOutlets.planId, name: string, planId: number | null) =>
  and(sql`lower(regexp_replace(btrim(${column}), '\\s+', ' ', 'g')) = ${tidyRoom(name).toLowerCase()}`, planId === null ? isNull(planColumn) : eq(planColumn, planId));

type Room = { room: string; planId: number | null; planName: string | null; drawn: boolean; added: boolean; assets: number; outlets: number };

/**
 * Every room an asset can be put in: those the floor plans' drawings name, those IT added, and those
 * written on assets and wall points; with how many assets and wall points are in each.
 */
export async function roomList(): Promise<Room[]> {
  const [plans, added, assetRooms, outletRooms] = await Promise.all([
    db.select({ id: floorPlans.id, name: floorPlans.name, rooms: floorPlans.rooms }).from(floorPlans),
    db.select().from(extraRooms),
    db.select({ room: assets.room, planId: assets.planId, n: count() }).from(assets).groupBy(assets.room, assets.planId),
    db.select({ room: networkOutlets.room, planId: networkOutlets.planId, n: count() }).from(networkOutlets).groupBy(networkOutlets.room, networkOutlets.planId),
  ]);
  const found = new Map<string, Room>();
  const entry = (name: string, planId: number | null) => {
    const room = tidyRoom(name);
    if (!room) return null;
    const k = `${room.toLowerCase()}|${planId ?? ""}`;
    if (!found.has(k)) found.set(k, { room, planId, planName: plans.find((p) => p.id === planId)?.name ?? null, drawn: false, added: false, assets: 0, outlets: 0 });
    return found.get(k)!;
  };
  for (const p of plans) for (const r of p.rooms ?? []) entry(r.text, p.id)!.drawn = true;
  for (const r of added) entry(r.name, r.planId)!.added = true;
  for (const a of assetRooms) {
    const e = entry(a.room, a.planId);
    if (e) e.assets += a.n;
  }
  for (const o of outletRooms) {
    const e = entry(o.room, o.planId);
    if (e) e.outlets += o.n;
  }
  return [...found.values()].toSorted((a, b) => (a.planName ?? "~").localeCompare(b.planName ?? "~") || a.room.localeCompare(b.room));
}

async function exists(name: string, planId: number | null) {
  return (await roomList()).some((r) => r.planId === planId && same(r.room, name));
}

export async function addRoom(input: z.infer<typeof roomInput>, actor: Actor) {
  const name = tidyRoom(input.name);
  if (await exists(name, input.planId)) throw new HttpError(409, "That room is already on the list");
  const [row] = await db.insert(extraRooms).values({ name, planId: input.planId }).returning();
  await audit(actor, "create", "room", row.id, `Added the room ${name}`);
  return row;
}

/**
 * A room renamed everywhere: on its floor plan (where it stays, so its assets still show there), on
 * the assets and wall points in it, and on the list. Renamed to another room's name, the two become one.
 */
export async function renameRoom(input: z.infer<typeof roomRename>, actor: Actor) {
  const name = tidyRoom(input.name);
  const { room, planId } = input;
  if (same(room, name) && tidyRoom(room) === name) return { room: name, planId };
  const changed = await db.transaction(async (tx) => {
    let moved = 0;
    if (planId !== null) {
      const [plan] = await tx.select({ rooms: floorPlans.rooms }).from(floorPlans).where(eq(floorPlans.id, planId));
      if (!plan) throw badRequest("That floor plan no longer exists");
      if (plan.rooms?.some((r) => same(r.text, room))) {
        const rooms: PlanRoom[] = plan.rooms.map((r) => (same(r.text, room) ? { ...r, text: name } : r));
        await tx.update(floorPlans).set({ rooms }).where(eq(floorPlans.id, planId));
      }
      moved += (await tx.update(networkOutlets).set({ room: name }).where(inRoom(networkOutlets.room, networkOutlets.planId, room, planId)).returning({ id: networkOutlets.id })).length;
    }
    moved += (await tx.update(assets).set({ room: name }).where(inRoom(assets.room, assets.planId, room, planId)).returning({ id: assets.id })).length;
    const listed = await tx.select().from(extraRooms).where(planId === null ? isNull(extraRooms.planId) : eq(extraRooms.planId, planId));
    for (const r of listed.filter((r) => same(r.name, room))) await tx.update(extraRooms).set({ name }).where(eq(extraRooms.id, r.id));
    // Merged into a room already listed: one entry, not two.
    const now = listed.filter((r) => same(r.name, name) || same(r.name, room));
    for (const extra of now.slice(1)) await tx.delete(extraRooms).where(eq(extraRooms.id, extra.id));
    return moved;
  });
  await audit(actor, "update", "room", name, `Renamed the room ${room} to ${name} (${changed} assets and wall points)`);
  return { room: name, planId, moved: changed };
}

/** A room off the list, once nothing is in it: its assets and wall points are moved first, by renaming. */
export async function removeRoom(input: { room: string; planId: number | null }, actor: Actor) {
  const room = (await roomList()).find((r) => r.planId === input.planId && same(r.room, input.room));
  if (!room) return { removed: false };
  if (room.assets || room.outlets) throw badRequest("The room still has assets or wall points: rename it to another room's name to move them");
  await db.transaction(async (tx) => {
    if (input.planId !== null) {
      const [plan] = await tx.select({ rooms: floorPlans.rooms }).from(floorPlans).where(eq(floorPlans.id, input.planId));
      if (plan?.rooms) await tx.update(floorPlans).set({ rooms: plan.rooms.filter((r) => !same(r.text, input.room)) }).where(eq(floorPlans.id, input.planId));
    }
    const listed = await tx.select().from(extraRooms).where(input.planId === null ? isNull(extraRooms.planId) : eq(extraRooms.planId, input.planId));
    for (const r of listed.filter((r) => same(r.name, input.room))) await tx.delete(extraRooms).where(eq(extraRooms.id, r.id));
  });
  await audit(actor, "delete", "room", room.room, `Removed the room ${room.room}`);
  return { removed: true };
}
