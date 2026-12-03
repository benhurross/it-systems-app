import { z } from "zod";
import { body, handler, idParam, requireUser } from "@/server/http";
import { moveItem } from "@/server/services/projects";

export const POST = handler(async (req, ctx: RouteContext<"/api/project-items/[id]/move">) => {
  const user = await requireUser("it");
  const { direction } = await body(req, z.object({ direction: z.enum(["up", "down"]) }));
  return moveItem(await idParam(ctx), direction, user);
});
