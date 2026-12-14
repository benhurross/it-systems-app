import { handler, requireUser } from "@/server/http";
import { refreshNow } from "@/server/services/telephony";

export const POST = handler(async () => {
  await requireUser("it");
  return refreshNow();
});
