import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assess, badWordsIn, DEFAULT_BAD_WORDS, fingerprint, sameSite } from "@/lib/site-watch";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const watch = await import("@/server/services/site-watch");
const { myNotifications } = await import("@/server/services/notifications");

const HOME = `<!doctype html><html><head><title>Northwind Logistics</title><meta name="description" content="Freight and storage in Jeddah">
<script src="/assets/site.js"></script><script>window.dataLayer = [];</script></head>
<body><header><a href="/">Home</a><a href="https://www.linkedin.com/company/northwind">LinkedIn</a></header>
<main><h1>Moving goods since 1998</h1><p>Warehousing &amp; freight across the Kingdom.</p></main><footer>© Northwind</footer></body></html>`;

describe("reading a page", () => {
  it("keeps its title, description, visible text and the websites it loads from or links to", () => {
    const page = fingerprint(HOME.replace("</main>", '<script src="https://cdn.example.net/x.js"></script></main>'), "https://northwind.test/", 200);
    expect(page).toMatchObject({
      title: "Northwind Logistics",
      description: "Freight and storage in Jeddah",
      lines: ["Home LinkedIn", "Moving goods since 1998", "Warehousing & freight across the Kingdom.", "© Northwind"],
      codeHosts: ["cdn.example.net"],
      linkHosts: ["www.linkedin.com"],
      suspicious: [],
    });
    // Hidden code: an obfuscated redirect, read from the page's own scripts.
    expect(fingerprint('<script>eval(atob("ZG9j"));window.location="https://x.test"</script>', "https://northwind.test/", 200).suspicious).toEqual(["atob", "eval", "location"]);
  });

  it("finds bad words whole, in English and Arabic, and treats www and subdomains as the same site", () => {
    const page = { title: "", description: "", lines: ["Classes for first aid", "Best online slots here", "كازينو"] };
    expect(badWordsIn(page, DEFAULT_BAD_WORDS)).toEqual(["online slots", "كازينو"]);
    expect(badWordsIn({ title: "", description: "", lines: ["A classic class"] }, ["ass"])).toEqual([]);
    expect(sameSite("www.northwind.test", "northwind.test")).toBe(true);
    expect(sameSite("shop.northwind.test", "www.northwind.test")).toBe(true);
    expect(sameSite("northwind-casino.test", "northwind.test")).toBe(false);
  });

  it("lets a site behind a delivery network move between addresses, but alerts when its name servers change", () => {
    const page = fingerprint(HOME, "https://northwind.test/", 200);
    const input = (nameServers: string[]) => ({
      url: "https://northwind.test/",
      views: { desktop: { page, chain: ["https://northwind.test/"] } },
      cert: null,
      nameServers,
      baseline: { page, cert: null, nameServers: ["ns-1.awsdns-01.org", "ns-2.awsdns-02.com"] },
      badWords: DEFAULT_BAD_WORDS,
      now: NOW,
    });
    // CloudFront hands out new addresses all the time; the name servers stay.
    expect(assess(input(["ns-1.awsdns-01.org", "ns-2.awsdns-02.com"]))).toEqual([]);
    expect(assess(input(["ns-2.awsdns-02.com", "ns-3.awsdns-03.net"]))).toEqual([]);
    // Moved to someone else's name servers: the domain was taken.
    expect(assess(input(["ns1.parked.example", "ns2.parked.example"]))).toEqual([
      { kind: "dns_changed", details: { before: ["ns-1.awsdns-01.org", "ns-2.awsdns-02.com"], after: ["ns1.parked.example", "ns2.parked.example"] } },
    ]);
    // Not known (an address given as an IP, or no answer): nothing said.
    expect(assess(input([]))).toEqual([]);
  });

  it("calls a page that tells Google something else cloaked, and an old certificate expiring", () => {
    const page = fingerprint(HOME, "https://northwind.test/", 200);
    const spam = fingerprint(HOME.replace("Moving goods", "Judi slot gacor"), "https://northwind.test/", 200);
    const found = assess({
      url: "https://northwind.test/",
      views: { desktop: { page, chain: ["https://northwind.test/"] }, googlebot: { page: spam, chain: [] }, phone: { page: { ...page, finalUrl: "https://bad.test/" }, chain: [] } },
      cert: { fingerprint: "AA", issuer: "Test CA", validTo: new Date(NOW.getTime() + 5 * 86_400_000).toISOString() },
      nameServers: [],
      baseline: null,
      badWords: DEFAULT_BAD_WORDS,
      now: NOW,
    });
    expect(found.map((f) => f.kind)).toEqual(["cloaking", "cert_expiring"]);
    expect(found[0].details).toEqual({ views: [{ view: "phone", to: "bad.test" }, { view: "googlebot", words: ["slot gacor", "judi"] }] });
  });
});

// A website of our own, whose page each test changes.
let site: Server;
let base = "";
const served = { html: HOME, status: 200, redirect: null as string | null, forGoogle: null as string | null };
let admin: Awaited<ReturnType<typeof asUser>>;
let itAdmin: Awaited<ReturnType<typeof asUser>>;

beforeAll(async () => {
  await seedDemo(NOW);
  [admin, itAdmin] = await Promise.all(["admin@applus.test", "it3@applus.test"].map(asUser));
  site = createServer((req, res) => {
    if (served.redirect && !req.url?.startsWith("/elsewhere")) {
      res.writeHead(302, { location: served.redirect }).end();
      return;
    }
    const google = /Googlebot/.test(req.headers["user-agent"] ?? "");
    res.writeHead(served.status, { "content-type": "text/html; charset=utf-8" }).end(google && served.forGoogle ? served.forGoogle : served.html);
  });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
}, 120_000);
afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())));

const alertsOf = (pageId: number) => db.select().from(s.siteAlerts).where(eq(s.siteAlerts.pageId, pageId)).orderBy(desc(s.siteAlerts.id));
const page = async (id: number) => (await db.select().from(s.watchedPages).where(eq(s.watchedPages.id, id)))[0];

describe("website watch", () => {
  it("is approved once, then alerts IT of a change, a bad word, a redirect away, what Google sees and the page going down", async () => {
    const added = await watch.addPage({ name: "Home page", url: base, enabled: true }, admin);
    expect(await watch.checkPageNow(added.id)).toMatchObject({ status: "new", httpStatus: 200, findings: [] });
    await expect(watch.approvePage(added.id, itAdmin)).resolves.toMatchObject({ status: "ok" });
    expect(await page(added.id)).toMatchObject({ baselineByName: itAdmin.name });

    // Someone edits the text: a medium alert with what changed, told by the bell.
    served.html = HOME.replace("since 1998", "since 1999");
    expect(await watch.checkPageNow(added.id)).toMatchObject({ status: "changed" });
    const [changed] = await alertsOf(added.id);
    expect(changed).toMatchObject({ kind: "content_changed", severity: "medium", status: "open" });
    expect(changed.details).toMatchObject({ added: ["Moving goods since 1999"], removed: ["Moving goods since 1998"] });
    expect((await myNotifications(admin.id)).list[0]).toMatchObject({ kind: "site_alert", link: `/website?page=${added.id}`, params: { page: "Home page", finding: "content_changed" } });
    const emails = await db.select().from(s.emails).where(eq(s.emails.kind, "site_alert"));
    expect(emails.length).toBeGreaterThan(0);

    // It was IT's own edit: approved, the alert closes.
    await watch.approvePage(added.id, admin);
    expect((await alertsOf(added.id)).find((a) => a.id === changed.id)).toMatchObject({ status: "resolved" });

    // Hacked: spam words and a script from elsewhere.
    served.html = HOME.replace("</main>", '<p>Best online slots</p><script src="https://evil.example/x.js"></script></main>');
    expect(await watch.checkPageNow(added.id)).toMatchObject({ status: "alert" });
    const kinds = (await alertsOf(added.id)).filter((a) => a.status === "open").map((a) => a.kind);
    expect(kinds).toEqual(expect.arrayContaining(["bad_words", "foreign_code", "content_changed"]));

    // Shown to Google only.
    served.html = HOME.replace("since 1998", "since 1999");
    served.forGoogle = served.html.replace("Moving goods", "Casino bonus");
    await watch.checkPageNow(added.id);
    const open = (await alertsOf(added.id)).filter((a) => a.status === "open").map((a) => a.kind);
    expect(open).toEqual(["cloaking"]);
    served.forGoogle = null;

    // Sent to another website.
    served.redirect = `http://localhost:${new URL(base).port}/elsewhere`;
    await watch.checkPageNow(added.id);
    expect((await alertsOf(added.id))[0]).toMatchObject({ kind: "offsite_redirect", severity: "critical" });
    served.redirect = null;

    // Down: one failed check is a blip; the second is an alert. Back up, it resolves.
    served.status = 503;
    expect(await watch.checkPageNow(added.id)).toMatchObject({ status: "ok", failures: 1 });
    expect(await watch.checkPageNow(added.id)).toMatchObject({ status: "down", failures: 2 });
    expect((await alertsOf(added.id))[0]).toMatchObject({ kind: "unreachable", status: "open" });
    served.status = 200;
    expect(await watch.checkPageNow(added.id)).toMatchObject({ status: "ok" });
    expect((await alertsOf(added.id)).every((a) => a.status === "resolved")).toBe(true);
  });

  it("reminds each hour until acknowledged, keeps copies, and opens a ticket once", async () => {
    served.html = HOME;
    const p = await watch.addPage({ name: "About", url: `${base}about`, enabled: true }, admin);
    await watch.checkPageNow(p.id);
    await watch.approvePage(p.id, admin);
    served.html = HOME.replace("Northwind Logistics", "Hacked by nobody");
    await watch.checkPageNow(p.id);
    const [alert] = (await alertsOf(p.id)).filter((a) => a.kind === "bad_words");
    expect(alert.snapshotId).not.toBeNull();
    const copy = await watch.snapshot(alert.snapshotId!);
    expect(copy.page.title).toBe("Hacked by nobody");

    const before = (await myNotifications(itAdmin.id)).list.length;
    await watch.remindOpenAlerts(new Date(Date.now() + 30 * 60_000));
    expect((await myNotifications(itAdmin.id)).list.length).toBe(before);
    await watch.remindOpenAlerts(new Date(Date.now() + 61 * 60_000));
    expect((await myNotifications(itAdmin.id)).list.length).toBeGreaterThan(before);

    // Acknowledged, it is not told again.
    await watch.acknowledgeSiteAlert(alert.id, itAdmin);
    const told = async () => (await myNotifications(itAdmin.id)).list.filter((n) => n.params.finding === "bad_words" && n.params.page === "About").length;
    const once = await told();
    await watch.remindOpenAlerts(new Date(Date.now() + 3 * 3_600_000));
    expect(await told()).toBe(once);

    const ticket = await watch.siteAlertTicket(alert.id, admin);
    expect(await watch.siteAlertTicket(alert.id, admin)).toEqual(ticket);
    const [row] = await db.select().from(s.tickets).where(eq(s.tickets.id, ticket.id));
    expect(row).toMatchObject({ type: "incident", issueType: "security", priority: "critical" });

    // A new address is a new page: approved again from the start.
    const moved = await watch.updatePage(p.id, { name: "About", url: `${base}about-us`, enabled: true }, admin);
    expect(moved).toMatchObject({ status: "new", baseline: null });
    served.html = HOME;
  });

  it("checks only the pages that are due, and none while turned off", async () => {
    const { putSetting } = await import("@/server/settings");
    const pages = await db.select().from(s.watchedPages);
    const checked = new Map(pages.map((p) => [p.id, p.checkedAt?.getTime()]));
    await watch.runSiteChecks(new Date(Date.now() + 60_000));
    // Checked a moment ago: not due again for five minutes.
    for (const p of await db.select().from(s.watchedPages).where(eq(s.watchedPages.enabled, true))) {
      if (checked.get(p.id)) expect(p.checkedAt?.getTime()).toBe(checked.get(p.id));
    }
    await putSetting("siteWatch", { enabled: false, intervalMinutes: 5, badWords: DEFAULT_BAD_WORDS }, admin);
    await watch.runSiteChecks(new Date(Date.now() + 3_600_000));
    for (const p of await db.select().from(s.watchedPages)) if (checked.get(p.id)) expect(p.checkedAt?.getTime()).toBe(checked.get(p.id));
  });
});
