import { badRequest, handler, requireUser } from "@/server/http";
import { removeMyPhoto, setMyPhoto } from "@/server/services/account-photo";

/** A multipart form with the photo, already cropped to a square in the browser. */
export const PUT = handler(async (req) => {
  const user = await requireUser("request");
  const photo = (await req.formData()).get("photo");
  if (!(photo instanceof File)) throw badRequest("fileEmpty");
  return setMyPhoto(user, new Uint8Array(await photo.arrayBuffer()));
});

export const DELETE = handler(async () => removeMyPhoto(await requireUser("request")));
