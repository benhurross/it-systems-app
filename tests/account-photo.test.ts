import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));
process.env.UPLOADS_DIR = await mkdtemp(path.join(tmpdir(), "ap-it-photos-"));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const photos = await import("@/server/services/account-photo");
const { uploadsDir } = await import("@/server/files");

/** A real PNG of a flat colour, as big as asked. */
function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0x80);
  row[0] = 0;
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]),
  );
}

let me: Awaited<ReturnType<typeof asUser>>;
const keyOf = async () => (await db.select({ photoKey: s.users.photoKey, image: s.users.image }).from(s.users).where(eq(s.users.id, me.id)))[0];
const stored = (key: string) => existsSync(path.join(uploadsDir(), key));

beforeAll(async () => {
  await seedDemo(NOW);
  me = await asUser("employee@applus.test");
}, 120_000);

describe("account photos", () => {
  it("saves a square photo, and gives it an address of its own", async () => {
    const { image } = await photos.setMyPhoto(me, png(320, 320));
    const row = await keyOf();
    expect(image).toBe(row.image);
    expect(image).toMatch(new RegExp(`^/api/users/${me.id}/photo\\?v=[0-9a-f]{12}$`));
    expect(stored(row.photoKey!)).toBe(true);
    expect((await photos.userPhoto(me.id)).type).toBe("image/png");
  });

  it("replaces the photo, removing the old file, with a new address", async () => {
    const before = await keyOf();
    const { image } = await photos.setMyPhoto(me, png(400, 400));
    const after = await keyOf();
    expect(image).not.toBe(before.image);
    expect(stored(before.photoKey!)).toBe(false);
    expect(stored(after.photoKey!)).toBe(true);
  });

  it("refuses what is not a square photo of a fair size", async () => {
    await expect(photos.setMyPhoto(me, new Uint8Array(0))).rejects.toMatchObject({ status: 400, message: "fileEmpty" });
    await expect(photos.setMyPhoto(me, new TextEncoder().encode("<svg></svg>"))).rejects.toMatchObject({ status: 400, message: "photoType" });
    await expect(photos.setMyPhoto(me, png(300, 200))).rejects.toMatchObject({ status: 400, message: "photoShape" });
    await expect(photos.setMyPhoto(me, png(32, 32))).rejects.toMatchObject({ status: 400, message: "photoSmall" });
  });

  it("removes the photo and its file, back to initials, and logs each change", async () => {
    const { photoKey } = await keyOf();
    expect(await photos.removeMyPhoto(me)).toEqual({ image: null });
    expect(await keyOf()).toEqual({ photoKey: null, image: null });
    expect(stored(photoKey!)).toBe(false);
    await expect(photos.userPhoto(me.id)).rejects.toMatchObject({ status: 404 });
    expect(await photos.removeMyPhoto(me)).toEqual({ image: null });
    const logged = await db.select().from(s.auditLog).where(and(eq(s.auditLog.entity, "user"), eq(s.auditLog.entityId, me.id)));
    expect(logged.map((l) => l.summary)).toEqual(["Changed their account photo", "Changed their account photo", "Removed their account photo"]);
  });
});
