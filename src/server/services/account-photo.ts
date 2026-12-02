import { eq, isNotNull } from "drizzle-orm";
import { MAX_UPLOAD_BYTES, imageSize, sniffType } from "@/lib/files";
import { ACCOUNT_PHOTO } from "@/lib/account-photo";
import { audit } from "../audit";
import type { SessionUser } from "../auth";
import { db } from "../db";
import { users } from "../db/schema";
import { readStoredFile, removeStoredFile, storeFile } from "../files";
import { badRequest, notFound, one } from "../http";

/**
 * Each person's own photo, shown on their name badge instead of their initials. The browser crops
 * it to a square first; here it is checked by its content (a PNG or JPEG, square, not tiny). The
 * account's `image` is the photo's address, with the file's key in it, so a new photo is a new
 * address and an old one can be kept by the browser for good.
 */

const addressOf = (userId: string, key: string) => `/api/users/${encodeURIComponent(userId)}/photo?v=${key.slice(-12)}`;

export async function setMyPhoto(user: SessionUser, bytes: Uint8Array) {
  if (bytes.length === 0) throw badRequest("fileEmpty");
  if (bytes.length > MAX_UPLOAD_BYTES) throw badRequest("fileSize");
  const type = sniffType(bytes);
  const size = imageSize(bytes);
  if ((type !== "image/png" && type !== "image/jpeg") || !size) throw badRequest("photoType");
  if (Math.abs(size.width - size.height) > 1) throw badRequest("photoShape");
  if (size.width < ACCOUNT_PHOTO.min) throw badRequest("photoSmall");

  const [current] = await db.select({ photoKey: users.photoKey }).from(users).where(eq(users.id, user.id));
  const photoKey = await storeFile(bytes);
  const image = addressOf(user.id, photoKey);
  await db.update(users).set({ photoKey, image }).where(eq(users.id, user.id));
  if (current?.photoKey) await removeStoredFile(current.photoKey);
  await audit(user, "update", "user", user.id, "Changed their account photo");
  return { image };
}

export async function removeMyPhoto(user: SessionUser) {
  const [current] = await db.select({ photoKey: users.photoKey }).from(users).where(eq(users.id, user.id));
  if (!current?.photoKey) return { image: null };
  await db.update(users).set({ photoKey: null, image: null }).where(eq(users.id, user.id));
  await removeStoredFile(current.photoKey);
  await audit(user, "update", "user", user.id, "Removed their account photo");
  return { image: null };
}

/** Someone's photo, for anyone signed in (it is on their name badge). */
export async function userPhoto(userId: string) {
  const { photoKey } = one(await db.select({ photoKey: users.photoKey }).from(users).where(eq(users.id, userId)));
  if (!photoKey) throw notFound();
  const bytes = new Uint8Array(await readStoredFile(photoKey).catch(() => {
    throw notFound();
  }));
  return { bytes, type: sniffType(bytes) === "image/png" ? "image/png" : "image/jpeg" };
}

/**
 * Everyone with a photo: their account, the directory entry it is linked to, their name, and the
 * photo's address. The app shows a person's photo beside their name wherever it appears, finding
 * them by account, else by directory entry, else by name.
 */
export async function listPhotos() {
  return db.select({ userId: users.id, employeeId: users.employeeId, name: users.name, image: users.image }).from(users).where(isNotNull(users.photoKey));
}
