import { projectUpdateInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { addUpdate } from "@/server/services/projects";

/** An update from anyone on the project; a decision from an Admin or its owner. */
export const POST = handler(async (req, ctx: RouteContext<"/api/projects/[id]/updates">) => {
  const user = await requireUser("it");
  return addUpdate(await idParam(ctx), await body(req, projectUpdateInput), user);
});
