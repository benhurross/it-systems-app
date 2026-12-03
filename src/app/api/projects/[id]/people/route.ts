import { stakeholderInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { addPerson } from "@/server/services/projects";

export const POST = handler(async (req, ctx: RouteContext<"/api/projects/[id]/people">) => {
  const user = await requireUser("it");
  return addPerson(await idParam(ctx), await body(req, stakeholderInput), user);
});
