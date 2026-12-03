import { handler, idParam, requireUser } from "@/server/http";
import { deleteUpdate } from "@/server/services/projects";

export const DELETE = handler(async (_req, ctx: RouteContext<"/api/project-updates/[id]">) => {
  const user = await requireUser("it");
  return deleteUpdate(await idParam(ctx), user);
});
