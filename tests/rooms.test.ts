import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const rooms = await import("@/server/services/rooms");
const { listRooms } = await import("@/server/services/floor-plans");

let admin: Awaited<ReturnType<typeof asUser>>;
let planId: number;
beforeAll(async () => {
  await seedDemo(NOW);
  admin = await asUser("admin@applus.test");
  // A plan whose drawing misnames a room, with an asset and a wall point in it.
  const [plan] = await db
    .insert(s.floorPlans)
    .values({ name: "Second floor", fileName: "second.svg", size: 1, storageKey: "rooms-test", pageWidth: 100, pageHeight: 100, format: "svg", updatedByName: "Test", rooms: [{ text: "Sever Rom", x: 0.2, y: 0.3 }, { text: "Pantry", x: 0.7, y: 0.7 }] })
    .returning();
  planId = plan.id;
  await db.insert(s.assets).values({ name: "CORE-SW-02", category: "network", type: "switch", status: "in_use", location: "jeddah", room: "Sever  Rom", planId });
  await db.insert(s.networkOutlets).values({ planId, x: 0.21, y: 0.31, room: "sever rom" });
  await db.insert(s.assets).values({ name: "STORE-PRN", category: "end_user", type: "printer", status: "in_use", location: "jeddah", room: "Store room", planId: null });
}, 120_000);

const find = async (room: string, plan: number | null) => (await rooms.roomList()).find((r) => r.room === room && r.planId === plan);

describe("the Room / area list", () => {
  it("holds the drawings' rooms, those written on assets, and how much is in each", async () => {
    expect(await find("Sever Rom", planId)).toMatchObject({ drawn: true, added: false, assets: 1, outlets: 1, planName: "Second floor" });
    expect(await find("Store room", null)).toMatchObject({ drawn: false, assets: 1, outlets: 0 });
  });

  it("renames a room everywhere: on its plan (where it stays), its assets and its wall points", async () => {
    const done = await rooms.renameRoom({ room: "Sever Rom", planId, name: "  Server   Room " }, admin);
    expect(done).toMatchObject({ room: "Server Room", moved: 2 });
    const [plan] = await db.select().from(s.floorPlans).where(eq(s.floorPlans.id, planId));
    expect(plan.rooms).toEqual([{ text: "Server Room", x: 0.2, y: 0.3 }, { text: "Pantry", x: 0.7, y: 0.7 }]);
    const [sw] = await db.select().from(s.assets).where(eq(s.assets.name, "CORE-SW-02"));
    expect(sw).toMatchObject({ room: "Server Room", planId });
    const [outlet] = await db.select().from(s.networkOutlets).where(eq(s.networkOutlets.planId, planId));
    expect(outlet.room).toBe("Server Room");
    expect(await find("Sever Rom", planId)).toBeUndefined();
    // The asset form's list has the new name.
    expect((await listRooms()).some((r) => r.room === "Server Room" && r.planId === planId)).toBe(true);
  });

  it("adds a room, refuses the same one twice, and joins two when one takes the other's name", async () => {
    await rooms.addRoom({ name: "IT Store", planId: null }, admin);
    expect(await find("IT Store", null)).toMatchObject({ added: true, assets: 0 });
    await expect(rooms.addRoom({ name: "it store", planId: null }, admin)).rejects.toMatchObject({ status: 409 });
    expect((await listRooms()).some((r) => r.room === "IT Store")).toBe(true);

    await rooms.renameRoom({ room: "Store room", planId: null, name: "IT Store" }, admin);
    expect(await find("Store room", null)).toBeUndefined();
    expect(await find("IT Store", null)).toMatchObject({ added: true, assets: 1 });
  });

  it("removes a room only once nothing is in it", async () => {
    await expect(rooms.removeRoom({ room: "IT Store", planId: null }, admin)).rejects.toMatchObject({ status: 400 });
    await expect(rooms.removeRoom({ room: "Pantry", planId }, admin)).resolves.toEqual({ removed: true });
    const [plan] = await db.select().from(s.floorPlans).where(eq(s.floorPlans.id, planId));
    expect(plan.rooms?.map((r) => r.text)).toEqual(["Server Room"]);
  });
});
