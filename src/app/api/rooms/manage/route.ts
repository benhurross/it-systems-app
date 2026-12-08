import { roomInput, roomRef, roomRename } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { addRoom, removeRoom, renameRoom, roomList } from "@/server/services/rooms";

/** The Room / area list as Settings keeps it: each room, where it comes from, and what is in it. */
export const GET = handler(async () => {
  await requireUser("settings");
  return roomList();
});

export const POST = handler(async (req) => {
  const user = await requireUser("settings");
  return addRoom(await body(req, roomInput), user);
});

/** Renamed everywhere it is used; renamed to another room's name, the two become one. */
export const PATCH = handler(async (req) => {
  const user = await requireUser("settings");
  return renameRoom(await body(req, roomRename), user);
});

export const DELETE = handler(async (req) => {
  const user = await requireUser("settings");
  return removeRoom(await body(req, roomRef), user);
});
