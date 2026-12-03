import { handler, idParam, requireUser } from "@/server/http";
import { markRead } from "@/server/services/notifications";

/** One of one's own, read. */
export const POST = handler(async (_req, ctx: RouteContext<"/api/notifications/[id]">) => {
  const user = await requireUser("request");
  return markRead(user.id, await idParam(ctx));
});
