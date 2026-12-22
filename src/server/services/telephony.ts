import { and, asc, eq, gte, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { expandCidr } from "@/lib/discovery";
import { isPlaceholderEmail } from "@/lib/people";
import { nextAlert, type AlertRules, type PhoneReading } from "@/lib/telephony";
import type { telephonySettings } from "@/lib/schemas";
import type { z } from "zod";
import { audit, type Actor } from "../audit";
import { db } from "../db";
import { assets, employees, phoneChecks, phones, phoneStrays, users } from "../db/schema";
import { badRequest, one } from "../http";
import { getMailConfig } from "../mail/config";
import { queueEmail } from "../mail/outbox";
import { phoneEmail } from "../mail/templates";
import { pingProbe, pool, reverseDns } from "../monitor/probes";
import { AmiError, readPhones, withAmi } from "../telephony/ami";
import { getTelephonyConfig, withSavedPassword } from "../telephony/config";
import { accountsWithRole, notify as bell } from "./notifications";

const DAY_MS = 86_400_000;
const SWEEP_EVERY_MS = 15 * 60_000;
const KEEP_DAYS = 30;

/** The last read and the last look over the network, for the page to say how fresh it is. */
const state = globalThis as typeof globalThis & { telephony?: { syncedAt: Date | null; error: string | null; sweptAt: Date | null; sweeping: boolean } };
const status = () => (state.telephony ??= { syncedAt: null, error: null, sweptAt: null, sweeping: false });

const message = (error: unknown) => (error instanceof AmiError ? error.message : `Could not read the phone system: ${(error as Error).message}`);

/** Signs in with the settings given (the saved password where left blank) and counts the extensions. */
export async function testConnection(input: z.output<typeof telephonySettings>) {
  const config = await withSavedPassword(input);
  if (!config.host || !config.username || !config.password) throw badRequest("Enter the server, the user name and the password");
  try {
    const found = await withAmi({ host: config.host, port: config.port, username: config.username, password: config.password }, readPhones);
    return { ok: true as const, extensions: found.length, online: found.filter((p) => p.state === "online").length };
  } catch (error) {
    return { ok: false as const, error: message(error) };
  }
}

/**
 * Reads every extension from the phone system and keeps it: its name, address, model and state, and
 * a check for its history. An important one offline for some minutes in a row within office hours is
 * told by the bell and one email for all of them, and again when it is back (see nextAlert).
 * Extensions removed from the phone system go.
 */
export async function syncPhones(now = new Date()) {
  const config = await getTelephonyConfig();
  if (!config.ready) return { synced: false as const };
  let found: PhoneReading[];
  try {
    found = await withAmi({ host: config.host, port: config.port, username: config.username, password: config.password! }, readPhones);
  } catch (error) {
    status().error = message(error);
    return { synced: false as const, error: status().error };
  }
  const rules: AlertRules = { fromHour: config.alertFromHour, toHour: config.alertToHour, weekends: config.alertWeekends, afterMinutes: config.alertAfterMinutes };
  const before = await db.select().from(phones);
  const down: (typeof phones.$inferSelect)[] = [];
  const back: (typeof phones.$inferSelect)[] = [];
  for (const reading of found) {
    const was = before.find((p) => p.extension === reading.extension);
    const online = reading.state === "online";
    // Only an important phone is watched for alerts; the others keep a clean slate.
    const next = was?.important
      ? nextAlert({ failures: was.failures, onlineStreak: was.onlineStreak, alerted: was.alerted, alertedAt: was.alertedAt }, online, now, rules)
      : { failures: 0, onlineStreak: 0, alerted: false, alertedAt: was?.alertedAt ?? null, tell: null };
    const { tell: what, ...alertState } = next;
    const values = { ...reading, ...alertState, checkedAt: now, ...(online ? { lastSeenAt: now } : {}) };
    const [row] = was
      ? await db.update(phones).set(values).where(eq(phones.id, was.id)).returning()
      : await db.insert(phones).values(values).returning();
    await db.insert(phoneChecks).values({ phoneId: row.id, checkedAt: now, online, latencyMs: reading.latencyMs });
    if (what === "phone_down") down.push(row);
    if (what === "phone_up") back.push(row);
  }
  const gone = before.filter((p) => !found.some((f) => f.extension === p.extension)).map((p) => p.id);
  if (gone.length) await db.delete(phones).where(inArray(phones.id, gone));
  if (down.length) await tell("phone_down", down, now);
  if (back.length) await tell("phone_up", back, now);
  status().syncedAt = now;
  status().error = null;
  return { synced: true as const, extensions: found.length };
}

/** The bell for each phone, and one email for all of them, to every Admin and IT Admin. */
async function tell(kind: "phone_down" | "phone_up", list: (typeof phones.$inferSelect)[], now: Date) {
  const people = await accountsWithRole(["admin", "it_admin"]);
  for (const phone of list) await bell(people, kind, { actor: null, link: "/network/telephony", params: { extension: phone.extension, name: phone.name || phone.extension } });
  try {
    const people = (await db.select({ email: users.email }).from(users).where(and(inArray(users.role, ["admin", "it_admin"]), or(isNull(users.banned), eq(users.banned, false))))).filter(
      (u) => !isPlaceholderEmail(u.email),
    );
    if (!people.length) return;
    const { appUrl } = await getMailConfig();
    const email = phoneEmail(kind, { phones: list.map((p) => ({ extension: p.extension, name: p.name, ip: p.ip })), at: now, open: (locale) => `${appUrl}/${locale}/network/telephony` });
    await queueEmail(people.map((p) => ({ kind, to: p.email, ...email })));
  } catch (error) {
    console.error("Could not prepare the phone email:", error);
  }
}

/**
 * Pings every address on the phones' network and keeps those that answer but no extension is
 * registered from: a phone that lost its account, or something that should not be there.
 */
export async function sweepSubnet(now = new Date()) {
  const config = await getTelephonyConfig();
  if (!config.ready || !config.subnet || status().sweeping) return { swept: false as const };
  status().sweeping = true;
  try {
    const answering: string[] = [];
    await pool(expandCidr(config.subnet), 32, async (ip) => {
      if ((await pingProbe(ip, 1000)).up) answering.push(ip);
    });
    const registered = new Set((await db.select({ ip: phones.ip }).from(phones)).map((p) => p.ip));
    const strays = answering.filter((ip) => !registered.has(ip));
    for (const ip of strays) {
      await db
        .insert(phoneStrays)
        .values({ ip, hostname: await reverseDns(ip), firstSeenAt: now, lastSeenAt: now })
        .onConflictDoUpdate({ target: phoneStrays.ip, set: { lastSeenAt: now } });
    }
    // Gone from the network, or now a registered phone: no longer a stray.
    await db.delete(phoneStrays).where(strays.length ? notInArray(phoneStrays.ip, strays) : sql`true`);
    status().sweptAt = now;
    return { swept: true as const, answering: answering.length, strays: strays.length };
  } finally {
    status().sweeping = false;
  }
}

/** Called each minute by the jobs: the phones every minute, the network every quarter hour. */
export async function runTelephony(now = new Date()) {
  const config = await getTelephonyConfig();
  if (!config.ready) return;
  await syncPhones(now);
  const swept = status().sweptAt;
  if (config.subnet && (!swept || now.getTime() - swept.getTime() >= SWEEP_EVERY_MS)) void sweepSubnet(now).catch((e) => console.error("Phone network sweep failed:", e));
}

export async function pruneTelephony(now = new Date()) {
  await db.delete(phoneChecks).where(lt(phoneChecks.checkedAt, new Date(now.getTime() - KEEP_DAYS * DAY_MS)));
}

/**
 * The phones, each with its last day hour by hour, the employee its name matches in the directory
 * and the asset at its address; the addresses answering that no phone is on; and how fresh it is.
 */
export async function telephonyStatus(now = new Date()) {
  const config = await getTelephonyConfig();
  const since = new Date(now.getTime() - DAY_MS);
  // Written in, not a parameter, so the grouping and the selection are the same expression.
  const from = sql.raw(`'${since.toISOString()}'::timestamptz`);
  const hour = sql<number>`least(23, floor(extract(epoch from ${phoneChecks.checkedAt} - ${from}) / 3600))::int`;
  const [list, hours, people, devices, strays] = await Promise.all([
    db.select().from(phones).orderBy(asc(sql`length(${phones.extension})`), asc(phones.extension)),
    db
      .select({ phoneId: phoneChecks.phoneId, hour, checks: sql<number>`count(*)::int`, up: sql<number>`count(*) filter (where ${phoneChecks.online})::int` })
      .from(phoneChecks)
      .where(gte(phoneChecks.checkedAt, since))
      .groupBy(phoneChecks.phoneId, hour),
    db.select({ id: employees.id, name: employees.name }).from(employees).where(eq(employees.active, true)),
    db.select({ id: assets.id, name: assets.name, ip: assets.ipAddress }).from(assets),
    db.select().from(phoneStrays).orderBy(asc(phoneStrays.ip)),
  ]);
  const byName = new Map(people.map((p) => [p.name.trim().toLowerCase(), p.id]));
  return {
    configured: !!config.host && !!config.username && config.password !== null,
    enabled: config.enabled,
    subnet: config.subnet,
    // Kept with the phones, so a restart does not forget it.
    syncedAt: status().syncedAt ?? list.reduce<Date | null>((latest, p) => (p.checkedAt && (!latest || p.checkedAt > latest) ? p.checkedAt : latest), null),
    sweptAt: status().sweptAt,
    error: status().error,
    phones: list.map((row) => {
      const { failures, alerted, alertedAt, onlineStreak, ...p } = row;
      void [failures, alerted, alertedAt, onlineStreak];
      const mine = hours.filter((h) => h.phoneId === p.id);
      const asset = p.ip ? devices.find((d) => d.ip === p.ip) : undefined;
      return {
        ...p,
        employeeId: (p.name && byName.get(p.name.trim().toLowerCase())) || null,
        assetId: asset?.id ?? null,
        assetName: asset?.name ?? null,
        history: Array.from({ length: 24 }, (_, i) => {
          const h = mine.find((x) => x.hour === i);
          return h ? (h.up === h.checks ? "up" : h.up === 0 ? "down" : "mixed") : null;
        }),
      };
    }),
    strays,
  };
}

/** Marks a phone important, or not: an important one's going offline is told. */
export async function setImportant(id: number, important: boolean, actor: Actor) {
  const row = one(await db.update(phones).set({ important, failures: 0, onlineStreak: 0, alerted: false }).where(eq(phones.id, id)).returning());
  await audit(actor, "update", "phone", id, `${important ? "Marked" : "Unmarked"} extension ${row.extension} as important`);
  return row;
}

/** Reads the phone system now, then looks over the network in the background. */
export async function refreshNow() {
  const result = await syncPhones();
  void sweepSubnet().catch((e) => console.error("Phone network sweep failed:", e));
  return result;
}
