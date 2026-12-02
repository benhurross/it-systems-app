import { phaseInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { deletePhase, updatePhase } from "@/server/services/projects";

export const PATCH = handler(async (req, ctx: RouteContext<"/api/phases/[id]">) => {
  const user = await requireUser("manager");
  return updatePhase(await idParam(ctx), await body(req, phaseInput), user);
});

/** Removes a phase; its tasks stay in the project, in no phase. */
export const DELETE = handler(async (_req, ctx: RouteContext<"/api/phases/[id]">) => {
  const user = await requireUser("manager");
  return deletePhase(await idParam(ctx), user);
});
