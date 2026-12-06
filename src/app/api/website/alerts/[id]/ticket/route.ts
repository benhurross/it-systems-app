import { handler, idParam, requireUser } from "@/server/http";
import { siteAlertTicket } from "@/server/services/site-watch";

export const POST = handler(async (_req, ctx: RouteContext<"/api/website/alerts/[id]/ticket">) => {
  const user = await requireUser("it");
  return siteAlertTicket(await idParam(ctx), user);
});
