import { telephonySettings } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { testConnection } from "@/server/services/telephony";

/** Signs in with the settings as entered, before they are saved, and counts the extensions. */
export const POST = handler(async (req) => {
  await requireUser("settings");
  return testConnection(await body(req, telephonySettings));
});
