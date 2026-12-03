import { projectItemInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { addItem } from "@/server/services/projects";

/** A line added to one of the project's lists: by an Admin or the project's owner. */
export const POST = handler(async (req, ctx: RouteContext<"/api/projects/[id]/items">) => {
  const user = await requireUser("it");
  return addItem(await idParam(ctx), await body(req, projectItemInput), user);
});
