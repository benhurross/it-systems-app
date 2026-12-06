import { watchedPageInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { deletePage, updatePage } from "@/server/services/site-watch";

export const PATCH = handler(async (req, ctx: RouteContext<"/api/website/[id]">) => {
  const user = await requireUser("settings");
  return updatePage(await idParam(ctx), await body(req, watchedPageInput), user);
});

export const DELETE = handler(async (_req, ctx: RouteContext<"/api/website/[id]">) => {
  const user = await requireUser("settings");
  return deletePage(await idParam(ctx), user);
});
