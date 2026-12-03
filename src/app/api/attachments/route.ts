import { attachmentOwner, attachmentUpload } from "@/lib/schemas";
import { badRequest, handler, HttpError, requireUser } from "@/server/http";
import { addAttachment, checkAttachmentAccess, listAttachments } from "@/server/services/attachments";

export const GET = handler(async (req) => {
  const user = await requireUser("it");
  const { entity, id } = attachmentOwner.parse(Object.fromEntries(new URL(req.url).searchParams));
  try {
    await checkAttachmentAccess(entity, id, user, "view");
  } catch (error) {
    // A project not seen (or just deleted) has no documents to show.
    if (error instanceof HttpError && error.status === 404) return [];
    throw error;
  }
  return listAttachments(entity, id);
});

/** A multipart form: the file, plus which record it belongs to and what kind of document it is. */
export const POST = handler(async (req) => {
  const user = await requireUser("it");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("fileEmpty");
  const fields = attachmentUpload.parse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  await checkAttachmentAccess(fields.entity, fields.entityId, user, "edit");
  return addAttachment({ ...fields, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, user);
});
