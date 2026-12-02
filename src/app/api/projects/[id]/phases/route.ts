import { phaseInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { createPhase } from "@/server/services/projects";

/** A new phase at the end of the project's: Admins only. */
export const POST = handler(async (req, ctx: RouteContext<"/api/projects/[id]/phases">) => {
  const user = await requireUser("manager");
  return createPhase(await idParam(ctx), await body(req, phaseInput), user);
});
