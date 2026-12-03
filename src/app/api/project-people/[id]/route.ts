import { handler, idParam, requireUser } from "@/server/http";
import { removePerson } from "@/server/services/projects";

export const DELETE = handler(async (_req, ctx: RouteContext<"/api/project-people/[id]">) => {
  const user = await requireUser("it");
  return removePerson(await idParam(ctx), user);
});
