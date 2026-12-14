import { z } from "zod";
import { body, handler, idParam, requireUser } from "@/server/http";
import { setImportant } from "@/server/services/telephony";

/** Important or not: Admins and IT Admins choose which phones' going offline is told. */
export const PATCH = handler(async (req, ctx: RouteContext<"/api/telephony/phones/[id]">) => {
  const user = await requireUser("settings");
  const { important } = await body(req, z.object({ important: z.boolean() }));
  return setImportant(await idParam(ctx), important, user);
});
