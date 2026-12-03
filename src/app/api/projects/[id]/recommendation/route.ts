import { recommendationInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { setRecommendation } from "@/server/services/projects";

/** An evaluation's outcome: by an Admin or the project's owner. */
export const PUT = handler(async (req, ctx: RouteContext<"/api/projects/[id]/recommendation">) => {
  const user = await requireUser("it");
  return setRecommendation(await idParam(ctx), await body(req, recommendationInput), user);
});
