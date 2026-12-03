import { projectItemInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { deleteItem, updateItem } from "@/server/services/projects";

export const PATCH = handler(async (req, ctx: RouteContext<"/api/project-items/[id]">) => {
  const user = await requireUser("it");
  return updateItem(await idParam(ctx), await body(req, projectItemInput), user);
});

export const DELETE = handler(async (_req, ctx: RouteContext<"/api/project-items/[id]">) => {
  const user = await requireUser("it");
  return deleteItem(await idParam(ctx), user);
});
