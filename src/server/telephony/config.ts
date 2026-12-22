import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { telephonySettings } from "@/lib/schemas";
import { DEFAULT_ALERT_RULES } from "@/lib/telephony";
import { audit, type Actor } from "../audit";
import { db } from "../db";
import { settings } from "../db/schema";
import { seal, unseal } from "../mail/secret";

const KEY = "telephony";

type Stored = {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  passwordSealed: string | null;
  subnet: string;
  alertFromHour: number;
  alertToHour: number;
  alertWeekends: boolean;
  alertAfterMinutes: number;
};

/** Off until an Admin connects the phone system. */
const DEFAULTS: Stored = {
  enabled: false,
  host: "",
  port: 5038,
  username: "",
  passwordSealed: null,
  subnet: "",
  alertFromHour: DEFAULT_ALERT_RULES.fromHour,
  alertToHour: DEFAULT_ALERT_RULES.toHour,
  alertWeekends: DEFAULT_ALERT_RULES.weekends,
  alertAfterMinutes: DEFAULT_ALERT_RULES.afterMinutes,
};

async function stored(): Promise<Stored> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  return { ...DEFAULTS, ...(row?.value as Partial<Stored> | undefined) };
}

/** As Settings shows it: never the password, only whether one is saved. */
export async function getTelephonySettings() {
  const { passwordSealed, ...rest } = await stored();
  return { ...rest, hasPassword: passwordSealed !== null };
}

/** With the password readable, to sign in to the phone system. Server only. */
export async function getTelephonyConfig() {
  const { passwordSealed, ...rest } = await stored();
  const password = passwordSealed ? unseal(passwordSealed) : null;
  return { ...rest, password, ready: rest.enabled && !!rest.host && !!rest.username && !!password };
}

export async function putTelephonySettings(input: z.output<typeof telephonySettings>, actor: Actor) {
  const current = await stored();
  const { password, ...rest } = input;
  const passwordSealed = !rest.username ? null : password ? seal(password) : current.passwordSealed;
  const value: Stored = { ...rest, passwordSealed };
  await db.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  await audit(actor, "update", "settings", KEY, `Changed telephony settings: ${rest.enabled ? "on" : "off"}, ${rest.host || "no server"}`);
  return getTelephonySettings();
}

/** The settings as entered, the saved password standing in for a blank one: to test before saving. */
export async function withSavedPassword(input: z.output<typeof telephonySettings>) {
  const current = await stored();
  return { ...input, password: input.password ?? (current.passwordSealed ? unseal(current.passwordSealed) : null) };
}
