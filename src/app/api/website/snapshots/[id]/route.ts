import { handler, idParam, requireUser } from "@/server/http";
import { snapshot } from "@/server/services/site-watch";

/** A copy of the page a check kept, as data: shown as text, never as a page. */
export const GET = handler(async (_req, ctx: RouteContext<"/api/website/snapshots/[id]">) => {
  await requireUser("it");
  return snapshot(await idParam(ctx));
});
