import { handler, idParam, requireUser } from "@/server/http";
import { approvePage } from "@/server/services/site-watch";

/** The page as it now looks becomes the approved copy: Admins and IT Admins. */
export const POST = handler(async (_req, ctx: RouteContext<"/api/website/[id]/approve">) => {
  const user = await requireUser("settings");
  return approvePage(await idParam(ctx), user);
});
