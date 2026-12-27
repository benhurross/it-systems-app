import { patchCheckInput } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { createPatchCheck, listPatchChecks } from "@/server/services/patches";

export const GET = handler(async () => {
  await requireUser("it");
  return listPatchChecks();
});

export const POST = handler(async (req) => {
  const user = await requireUser("it");
  return createPatchCheck(await body(req, patchCheckInput), user);
});
