import { handler, idParam, requireUser } from "@/server/http";
import { checkPageNow } from "@/server/services/site-watch";

/** Checks the page straight away, whatever the schedule. */
export const POST = handler(async (_req, ctx: RouteContext<"/api/website/[id]/check">) => {
  await requireUser("it");
  return checkPageNow(await idParam(ctx));
});
