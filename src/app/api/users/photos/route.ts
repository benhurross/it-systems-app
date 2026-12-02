import { handler, requireUser } from "@/server/http";
import { listPhotos } from "@/server/services/account-photo";

/** Who has a photo, and its address: for showing it beside their name. */
export const GET = handler(async () => {
  await requireUser("request");
  return listPhotos();
});
