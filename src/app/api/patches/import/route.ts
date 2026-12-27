import { badRequest, handler, requireUser } from "@/server/http";
import { importPatchChecks } from "@/server/services/patches";

/** A multipart form: the patch log (.xlsx), and `apply` to load it rather than only check it. */
export const POST = handler(async (req) => {
  const user = await requireUser("it");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("fileEmpty");
  return importPatchChecks({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, form.get("apply") === "1", user);
});
