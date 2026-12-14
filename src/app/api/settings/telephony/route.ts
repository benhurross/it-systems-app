import { telephonySettings } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { getTelephonySettings, putTelephonySettings } from "@/server/telephony/config";

export const GET = handler(async () => {
  await requireUser("settings");
  return getTelephonySettings();
});

export const PUT = handler(async (req) => {
  const user = await requireUser("settings");
  return putTelephonySettings(await body(req, telephonySettings), user);
});
