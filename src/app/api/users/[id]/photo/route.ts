import { handler, requireUser } from "@/server/http";
import { userPhoto } from "@/server/services/account-photo";
import { imageResponse } from "../../../id-cards/image-response";

/** Someone's account photo. Its address changes with each new photo, so it is kept for good. */
export const GET = handler(async (_req, ctx: RouteContext<"/api/users/[id]/photo">) => {
  await requireUser("request");
  const { id } = await ctx.params;
  return imageResponse(await userPhoto(id), "private, max-age=31536000, immutable");
});
