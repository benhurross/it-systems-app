import { lookup, resolveNs } from "node:dns/promises";
import { isIP } from "node:net";
import { connect } from "node:tls";
import { and, desc, eq, gte, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { isPlaceholderEmail } from "@/lib/people";
import {
  assess,
  FINDING_SEVERITY,
  fingerprint,
  sameContent,
  SITE_VIEWS,
  worst,
  type CheckInput,
  type Finding,
  type PageFingerprint,
  type SiteFinding,
  type SiteView,
} from "@/lib/site-watch";
import type { watchedPageInput } from "@/lib/schemas";
import type { z } from "zod";
import { audit, type Actor } from "../audit";
import type { SessionUser } from "../auth";
import { db } from "../db";
import { employees, pageChecks, pageSnapshots, siteAlerts, users, watchedPages, type SiteBaseline } from "../db/schema";
import { badRequest, notFound, one } from "../http";
import { getMailConfig } from "../mail/config";
import { queueEmail } from "../mail/outbox";
import { siteEmail } from "../mail/templates";
import { getSetting } from "../settings";
import { accountsWithRole, notify as bell } from "./notifications";
import { createTicket } from "./tickets";

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 5_000_000;
const MAX_REDIRECTS = 10;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const KEEP_DAYS = 90;
/** A page is down only after this many failed checks in a row, so one network blip is not an alert. */
export const DOWN_AFTER = 2;

const AGENTS: Record<SiteView, { userAgent: string; referer?: string }> = {
  desktop: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
  phone: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" },
  googlebot: { userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
  search: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", referer: "https://www.google.com/" },
};

type Page = typeof watchedPages.$inferSelect;
type Fetched = { page: PageFingerprint; chain: string[]; html: string; latencyMs: number } | { error: string };

async function readCapped(response: Response) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => undefined);
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Fetches a page as one kind of visitor, following its redirects one by one to see where it ends. */
async function fetchView(url: string, view: SiteView): Promise<Fetched> {
  const started = Date.now();
  const chain = [url];
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(current, {
        redirect: "manual",
        headers: { "user-agent": AGENTS[view].userAgent, accept: "text/html,*/*", ...(AGENTS[view].referer ? { referer: AGENTS[view].referer } : {}) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        current = new URL(location, current).href;
        chain.push(current);
        continue;
      }
      const html = await readCapped(response);
      return { page: fingerprint(html, current, response.status), chain, html, latencyMs: Date.now() - started };
    }
    return { error: "Too many redirects" };
  } catch (error) {
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    return { error: cause?.code ?? cause?.message ?? (error as Error).message };
  }
}

/** The site's certificate, as a browser would check it; null for plain http or when it fails the check. */
function certificateOf(url: string): Promise<CheckInput["cert"]> {
  const { protocol, hostname, port } = new URL(url);
  if (protocol !== "https:") return Promise.resolve(null);
  return new Promise((resolve) => {
    const socket = connect({ host: hostname, port: Number(port) || 443, servername: hostname, timeout: TIMEOUT_MS }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      const issuer = cert.issuer ? [cert.issuer.O, cert.issuer.CN].filter(Boolean).join(" · ") : "";
      resolve(cert?.fingerprint256 ? { fingerprint: cert.fingerprint256, issuer, validTo: new Date(cert.valid_to).toISOString() } : null);
    });
    socket.on("error", () => resolve(null));
    socket.on("timeout", () => {
      socket.destroy();
      resolve(null);
    });
  });
}

/**
 * The name servers answering for the page's domain: asked of the host, then of each parent in turn,
 * for www.example.com has none of its own. Empty for an address given as an IP, or when none answer.
 */
async function nameServersOf(url: string) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return [];
  const labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    try {
      const found = await resolveNs(labels.slice(i).join("."));
      if (found.length) return [...new Set(found.map((n) => n.toLowerCase().replace(/\.$/, "")))].sort();
    } catch {
      // No name servers here: try the parent.
    }
  }
  return [];
}

async function addressesOf(url: string) {
  try {
    return (await lookup(new URL(url).hostname, { all: true })).map((a) => a.address).sort();
  } catch {
    return [];
  }
}

/** Checks one page now: fetched four ways, compared, recorded; new alerts are told at once. */
export async function checkPage(page: Page, now = new Date()) {
  const settings = await getSetting("siteWatch");
  const [fetched, cert, addresses, nameServers] = await Promise.all([
    Promise.all(SITE_VIEWS.map(async (view) => [view, await fetchView(page.url, view)] as const)),
    certificateOf(page.url),
    addressesOf(page.url),
    nameServersOf(page.url),
  ]);
  // A copy approved before name servers were kept takes the ones it has now.
  if (page.baseline && !page.baseline.nameServers?.length && nameServers.length) {
    page = { ...page, baseline: { ...page.baseline, nameServers } };
    await db.update(watchedPages).set({ baseline: page.baseline }).where(eq(watchedPages.id, page.id));
  }
  const views = Object.fromEntries(fetched) as Record<SiteView, Fetched>;
  const findings = assess({ url: page.url, views, cert, nameServers, baseline: page.baseline, badWords: settings.badWords, now });
  const desktop = views.desktop;
  const reached = !("error" in desktop) && desktop.page.status < 400;
  const failures = reached ? 0 : page.failures + 1;
  // One failed check is a blip; the second in a row is the site being down.
  const counted = findings.filter((f) => f.kind !== "unreachable" || failures >= DOWN_AFTER);

  const snapshotId = reached ? await keepSnapshot(page.id, desktop.html, desktop.page, now) : null;
  const opened = await recordAlerts(page, counted, reached, snapshotId, now);
  const kinds = counted.map((f) => f.kind);
  const severity = worst(kinds.filter((k) => k !== "cert_expiring"));
  const status = kinds.includes("unreachable")
    ? "down"
    : severity === "critical" || severity === "high"
      ? "alert"
      : severity === "medium"
        ? "changed"
        : page.baseline
          ? "ok"
          : "new";

  const [row] = await db
    .update(watchedPages)
    .set({
      status,
      failures,
      checkedAt: now,
      latencyMs: "error" in desktop ? null : desktop.latencyMs,
      httpStatus: "error" in desktop ? null : desktop.page.status,
      finalUrl: "error" in desktop ? null : desktop.page.finalUrl,
      ...(cert ? { certValidTo: new Date(cert.validTo), certIssuer: cert.issuer, certFingerprint: cert.fingerprint } : {}),
      ...(addresses.length ? { addresses } : {}),
      ...(nameServers.length ? { nameServers } : {}),
    })
    .where(eq(watchedPages.id, page.id))
    .returning();
  await db.insert(pageChecks).values({ pageId: page.id, checkedAt: now, httpStatus: row.httpStatus, latencyMs: row.latencyMs, findings: kinds });
  if (opened.length) await tell(row, opened, now);
  return { ...row, findings: counted };
}

/** Keeps a copy of the page when what it shows differs from the last copy kept. */
async function keepSnapshot(pageId: number, html: string, page: PageFingerprint, now: Date) {
  const [last] = await db.select().from(pageSnapshots).where(eq(pageSnapshots.pageId, pageId)).orderBy(desc(pageSnapshots.takenAt), desc(pageSnapshots.id)).limit(1);
  if (last && sameContent(last.page, page) && last.page.codeHosts.join() === page.codeHosts.join() && last.page.finalUrl === page.finalUrl) return last.id;
  const [row] = await db.insert(pageSnapshots).values({ pageId, takenAt: now, html: html.slice(0, 2_000_000), page }).returning({ id: pageSnapshots.id });
  return row.id;
}

/**
 * Opens an alert for each new finding and updates those still open; resolves those gone. While the
 * page cannot be reached, only its being down is known, so the other alerts are left as they are.
 */
async function recordAlerts(page: Page, findings: Finding[], reached: boolean, snapshotId: number | null, now: Date) {
  const open = await db.select().from(siteAlerts).where(and(eq(siteAlerts.pageId, page.id), ne(siteAlerts.status, "resolved")));
  const opened: (typeof siteAlerts.$inferSelect)[] = [];
  for (const finding of findings) {
    const existing = open.find((a) => a.kind === finding.kind);
    if (existing) {
      await db.update(siteAlerts).set({ details: finding.details, lastSeenAt: now, ...(snapshotId ? { snapshotId } : {}) }).where(eq(siteAlerts.id, existing.id));
    } else {
      const [row] = await db
        .insert(siteAlerts)
        .values({ pageId: page.id, kind: finding.kind, severity: FINDING_SEVERITY[finding.kind], details: finding.details, snapshotId, openedAt: now, lastSeenAt: now, notifiedAt: now })
        .returning();
      opened.push(row);
    }
  }
  const resolve = reached ? open.filter((a) => !findings.some((f) => f.kind === a.kind)) : [];
  if (resolve.length) {
    await db.update(siteAlerts).set({ status: "resolved", resolvedAt: now }).where(inArray(siteAlerts.id, resolve.map((a) => a.id)));
  }
  return opened;
}

/** The bell and an email to every Admin and IT Admin. */
async function tell(page: Page, alerts: (typeof siteAlerts.$inferSelect)[], now: Date, again = false) {
  const people = await accountsWithRole(["admin", "it_admin"]);
  for (const alert of alerts) {
    await bell(people, "site_alert", { actor: null, link: `/website?page=${page.id}`, params: { page: page.name, finding: alert.kind, severity: alert.severity } });
  }
  try {
    const recipients = (
      await db
        .select({ email: users.email })
        .from(users)
        .where(and(inArray(users.role, ["admin", "it_admin"]), or(isNull(users.banned), eq(users.banned, false))))
    ).filter((u) => !isPlaceholderEmail(u.email));
    if (recipients.length === 0) return;
    const { appUrl } = await getMailConfig();
    const email = siteEmail({
      page: { name: page.name, url: page.url },
      findings: alerts.map((a) => ({ kind: a.kind, severity: a.severity, details: a.details })),
      at: now,
      again,
      open: (locale) => `${appUrl}/${locale}/website?page=${page.id}`,
    });
    await queueEmail(recipients.map((r) => ({ kind: "site_alert" as const, to: r.email, ...email })));
  } catch (error) {
    console.error("Could not prepare the website alert email:", error);
  }
}

/** Open alerts nobody has acknowledged are told again each hour; a certificate reminder, each day. */
export async function remindOpenAlerts(now = new Date()) {
  const due = await db
    .select({ alert: siteAlerts, page: watchedPages })
    .from(siteAlerts)
    .innerJoin(watchedPages, eq(watchedPages.id, siteAlerts.pageId))
    .where(and(eq(siteAlerts.status, "open"), eq(watchedPages.enabled, true), lt(siteAlerts.notifiedAt, new Date(now.getTime() - HOUR_MS))));
  const byPage = new Map<number, { page: Page; alerts: (typeof siteAlerts.$inferSelect)[] }>();
  for (const { alert, page } of due) {
    if (alert.severity === "low" && now.getTime() - (alert.notifiedAt?.getTime() ?? 0) < DAY_MS) continue;
    const entry = byPage.get(page.id) ?? { page, alerts: [] };
    entry.alerts.push(alert);
    byPage.set(page.id, entry);
  }
  for (const { page, alerts } of byPage.values()) {
    await db.update(siteAlerts).set({ notifiedAt: now }).where(inArray(siteAlerts.id, alerts.map((a) => a.id)));
    await tell(page, alerts, now, true);
  }
}

/** One round: every page due for its check, then the reminders. Called each minute by the jobs. */
export async function runSiteChecks(now = new Date()) {
  const settings = await getSetting("siteWatch");
  if (!settings.enabled) return;
  const due = new Date(now.getTime() - settings.intervalMinutes * 60_000 + 30_000);
  const pages = await db
    .select()
    .from(watchedPages)
    .where(and(eq(watchedPages.enabled, true), or(isNull(watchedPages.checkedAt), lt(watchedPages.checkedAt, due))));
  for (const page of pages) await checkPage(page, now);
  await remindOpenAlerts(now);
}

export async function pruneSiteHistory(now = new Date()) {
  const before = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
  await db.delete(pageChecks).where(lt(pageChecks.checkedAt, before));
  await db.delete(siteAlerts).where(and(eq(siteAlerts.status, "resolved"), lt(siteAlerts.resolvedAt, before)));
  // Old copies go, but not the one an open alert shows.
  const kept = db.select({ id: siteAlerts.snapshotId }).from(siteAlerts);
  const old = await db.select({ id: pageSnapshots.id }).from(pageSnapshots).where(lt(pageSnapshots.takenAt, before));
  const inUse = new Set((await kept).map((k) => k.id));
  const drop = old.map((o) => o.id).filter((id) => !inUse.has(id));
  if (drop.length) await db.delete(pageSnapshots).where(inArray(pageSnapshots.id, drop));
}

// ---------------------------------------------------------------- what the website page shows and does

/** Every watched page with its open alerts and those resolved in the last 30 days. */
export async function listPages(now = new Date()) {
  const [pages, alerts] = await Promise.all([
    db.select().from(watchedPages).orderBy(watchedPages.name),
    db
      .select()
      .from(siteAlerts)
      .where(or(ne(siteAlerts.status, "resolved"), gte(siteAlerts.resolvedAt, new Date(now.getTime() - 30 * DAY_MS))))
      .orderBy(desc(siteAlerts.openedAt), desc(siteAlerts.id)),
  ]);
  const checks = await Promise.all(
    pages.map((p) =>
      db
        .select({ checkedAt: pageChecks.checkedAt, latencyMs: pageChecks.latencyMs, httpStatus: pageChecks.httpStatus, findings: pageChecks.findings })
        .from(pageChecks)
        .where(and(eq(pageChecks.pageId, p.id), gte(pageChecks.checkedAt, new Date(now.getTime() - DAY_MS))))
        .orderBy(pageChecks.checkedAt),
    ),
  );
  return pages.map(({ baseline, ...page }, i) => ({
    ...page,
    approved: baseline !== null,
    alerts: alerts.filter((a) => a.pageId === page.id),
    history: checks[i],
  }));
}

export async function addPage(input: z.infer<typeof watchedPageInput>, actor: Actor) {
  const row = one(await db.insert(watchedPages).values(input).returning());
  await audit(actor, "create", "watched_page", row.id, `Started watching ${row.url}`);
  return row;
}

export async function updatePage(id: number, input: z.infer<typeof watchedPageInput>, actor: Actor) {
  const current = one(await db.select().from(watchedPages).where(eq(watchedPages.id, id)));
  // A new address is a new page: its approved copy no longer applies.
  const moved = current.url !== input.url;
  const row = one(
    await db
      .update(watchedPages)
      .set({ ...input, ...(moved ? { baseline: null, baselineAt: null, baselineByName: null, status: "new" as const, failures: 0, checkedAt: null } : {}) })
      .where(eq(watchedPages.id, id))
      .returning(),
  );
  if (moved) await db.update(siteAlerts).set({ status: "resolved", resolvedAt: new Date() }).where(and(eq(siteAlerts.pageId, id), ne(siteAlerts.status, "resolved")));
  await audit(actor, "update", "watched_page", id, `Changed the watched page ${row.url}`);
  return row;
}

export async function deletePage(id: number, actor: Actor) {
  const row = one(await db.delete(watchedPages).where(eq(watchedPages.id, id)).returning());
  await audit(actor, "delete", "watched_page", id, `Stopped watching ${row.url}`);
  return row;
}

export async function checkPageNow(id: number) {
  return checkPage(one(await db.select().from(watchedPages).where(eq(watchedPages.id, id))));
}

/** What IT approves after changing the site themselves. */
const APPROVABLE: SiteFinding[] = ["content_changed", "foreign_code", "cert_changed", "dns_changed", "bad_words"];

/**
 * The page as last seen becomes the approved copy: what it says and loads, its certificate and its
 * domain's name servers. Alerts about differences from the old copy close; then it is checked again at once.
 */
export async function approvePage(id: number, actor: Actor) {
  const page = one(await db.select().from(watchedPages).where(eq(watchedPages.id, id)));
  const [latest] = await db.select().from(pageSnapshots).where(eq(pageSnapshots.pageId, id)).orderBy(desc(pageSnapshots.takenAt), desc(pageSnapshots.id)).limit(1);
  if (!latest || page.status === "down") throw badRequest("The page has not been reached yet: check it first");
  const baseline: SiteBaseline = {
    page: latest.page,
    cert: page.certFingerprint ? { fingerprint: page.certFingerprint, issuer: page.certIssuer ?? "" } : null,
    nameServers: page.nameServers,
  };
  const now = new Date();
  await db.update(watchedPages).set({ baseline, baselineAt: now, baselineByName: actor.name }).where(eq(watchedPages.id, id));
  await db
    .update(siteAlerts)
    .set({ status: "resolved", resolvedAt: now })
    .where(and(eq(siteAlerts.pageId, id), ne(siteAlerts.status, "resolved"), inArray(siteAlerts.kind, APPROVABLE)));
  await audit(actor, "approve", "watched_page", id, `Approved ${page.url} as it now looks`);
  return checkPage(one(await db.select().from(watchedPages).where(eq(watchedPages.id, id))));
}

export async function acknowledgeSiteAlert(id: number, actor: Actor) {
  const alert = one(await db.select().from(siteAlerts).where(eq(siteAlerts.id, id)));
  if (alert.status !== "open") throw badRequest("This alert is no longer open");
  const row = one(
    await db
      .update(siteAlerts)
      .set({ status: "acknowledged", acknowledgedBy: actor.id, acknowledgedByName: actor.name, acknowledgedAt: new Date() })
      .where(eq(siteAlerts.id, id))
      .returning(),
  );
  await audit(actor, "acknowledge", "site_alert", id, `Acknowledged the ${alert.kind.replace(/_/g, " ")} alert on a watched page`);
  return row;
}

/** Opens a security incident for the alert, once: a second request returns the same ticket. */
export async function siteAlertTicket(id: number, user: SessionUser) {
  const [found] = await db.select({ alert: siteAlerts, page: watchedPages }).from(siteAlerts).innerJoin(watchedPages, eq(watchedPages.id, siteAlerts.pageId)).where(eq(siteAlerts.id, id));
  if (!found) throw notFound();
  const { alert, page } = found;
  if (alert.ticketId) return { id: alert.ticketId };
  if (!user.employeeId) throw badRequest("Your account is not linked to an employee record");
  const [me] = await db.select({ location: employees.location }).from(employees).where(eq(employees.id, user.employeeId));
  const ticket = await createTicket(user, {
    type: "incident",
    subject: `Website alert: ${page.name} (${alert.kind.replace(/_/g, " ")})`,
    description: `Website watch raised this ${alert.severity} alert at ${alert.openedAt.toISOString()} for ${page.url}.\n\n${JSON.stringify(alert.details, null, 2).slice(0, 3000)}`,
    issueType: "security",
    location: me?.location ?? "",
    priority: alert.severity === "low" ? "medium" : alert.severity,
    requesterId: user.employeeId,
    assigneeId: null,
    assetId: null,
  });
  await db.update(siteAlerts).set({ ticketId: ticket.id }).where(eq(siteAlerts.id, id));
  return { id: ticket.id };
}

/** A copy of the page kept by a check: its text and its HTML, shown as text, never run. */
export async function snapshot(id: number) {
  return one(await db.select().from(pageSnapshots).where(eq(pageSnapshots.id, id)));
}
