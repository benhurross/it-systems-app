import { z } from "zod";
import { body, handler, idParam, requireUser } from "@/server/http";
import { movePhase } from "@/server/services/projects";

/** Moves a phase one place earlier or later. */
export const POST = handler(async (req, ctx: RouteContext<"/api/phases/[id]/move">) => {
  const user = await requireUser("manager");
  const { direction } = await body(req, z.object({ direction: z.enum(["up", "down"]) }));
  return movePhase(await idParam(ctx), direction, user);
});
