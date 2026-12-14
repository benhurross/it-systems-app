import { handler, requireUser } from "@/server/http";
import { telephonyStatus } from "@/server/services/telephony";

/** The phones as the phone system last reported them, and the strays on their network. */
export const GET = handler(async () => {
  await requireUser("it");
  return telephonyStatus();
});
