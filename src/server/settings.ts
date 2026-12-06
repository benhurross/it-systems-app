import { eq } from "drizzle-orm";
import type { z } from "zod";
import { DEFAULT_MONITOR_SETTINGS } from "@/lib/monitor";
import { labelPrinterSettings, monitorSettings, organisationSettings, siteWatchSettings, slaSettings, ticketSettings, toolSettings } from "@/lib/schemas";
import { DEFAULT_BAD_WORDS } from "@/lib/site-watch";
import { DEFAULT_SLA } from "@/lib/sla";
import { DEFAULT_TEAM_SETTINGS, teamSettings } from "@/lib/team";
import { DEFAULT_SECURITY, securitySettings } from "@/lib/security";
import { audit, type Actor } from "./audit";
import { db } from "./db";
import { settings } from "./db/schema";

const SETTINGS = {
  sla: { schema: slaSettings, defaults: DEFAULT_SLA },
  monitoring: { schema: monitorSettings, defaults: DEFAULT_MONITOR_SETTINGS },
  // Website watch: checked every 5 minutes for words that should never be on a company site.
  siteWatch: { schema: siteWatchSettings, defaults: { enabled: true, intervalMinutes: 5, badWords: DEFAULT_BAD_WORDS } },
  organisation: { schema: organisationSettings, defaults: { name: "AP Plus", fiscalYearStartMonth: 1 } },
  tickets: { schema: ticketSettings, defaults: { autoCloseDays: 3 } },
  tools: { schema: toolSettings, defaults: {} },
  // Team Management's emails: the Admins' own, through /api/team/settings, not the settings API.
  team: { schema: teamSettings, defaults: DEFAULT_TEAM_SETTINGS },
  // Signing in: one sign-in at a time, and signing out after so many minutes without activity.
  security: { schema: securitySettings, defaults: DEFAULT_SECURITY },
  labelPrinter: { schema: labelPrinterSettings, defaults: { host: "", port: 9100, widthMm: 50, heightMm: 25, dpi: 203 as const, owner: "AP Plus IT" } },
};

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;

/** The stored value, or the default when nothing has been saved. */
export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return (row ? SETTINGS[key].schema.parse(row.value) : SETTINGS[key].defaults) as SettingValue<K>;
}

export async function putSetting<K extends SettingKey>(key: K, value: unknown, actor: Actor): Promise<SettingValue<K>> {
  const parsed = SETTINGS[key].schema.parse(value) as SettingValue<K>;
  await db
    .insert(settings)
    .values({ key, value: parsed })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed } });
  await audit(actor, "update", "settings", key, `Changed ${key} settings`);
  return parsed;
}

