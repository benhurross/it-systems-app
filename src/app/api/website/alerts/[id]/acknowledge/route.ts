import { handler, idParam, requireUser } from "@/server/http";
import { acknowledgeSiteAlert } from "@/server/services/site-watch";

export const POST = handler(async (_req, ctx: RouteContext<"/api/website/alerts/[id]/acknowledge">) => {
  const user = await requireUser("it");
  return acknowledgeSiteAlert(await idParam(ctx), user);
});
