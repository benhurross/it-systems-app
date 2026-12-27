import { patchCheckInput } from "@/lib/schemas";
import { body, handler, idParam, requireUser } from "@/server/http";
import { deletePatchCheck, updatePatchCheck } from "@/server/services/patches";

export const PATCH = handler(async (req, ctx: RouteContext<"/api/patches/[id]">) => {
  const user = await requireUser("it");
  return updatePatchCheck(await idParam(ctx), await body(req, patchCheckInput), user);
});

export const DELETE = handler(async (_req, ctx: RouteContext<"/api/patches/[id]">) => {
  const user = await requireUser("it");
  return deletePatchCheck(await idParam(ctx), user);
});
