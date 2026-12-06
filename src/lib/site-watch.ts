/**
 * Website watch: what a page shows, reduced to what matters for spotting a hacked site, and how it
 * differs from the copy IT approved. Pure, so the checker and the tests share it.
 */

/** How a page is fetched: as an office computer, a phone, Google's crawler, and a visitor from a Google search. */
export const SITE_VIEWS = ["desktop", "phone", "googlebot", "search"] as const;
export type SiteView = (typeof SITE_VIEWS)[number];

export const SITE_FINDINGS = [
  "offsite_redirect",
  "bad_words",
  "cloaking",
  "unreachable",
  "foreign_code",
  "dns_changed",
  "content_changed",
  "cert_changed",
  "cert_expiring",
] as const;
export type SiteFinding = (typeof SITE_FINDINGS)[number];

export const SITE_SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type SiteSeverity = (typeof SITE_SEVERITIES)[number];

export const FINDING_SEVERITY: Record<SiteFinding, SiteSeverity> = {
  offsite_redirect: "critical",
  bad_words: "critical",
  cloaking: "critical",
  unreachable: "high",
  foreign_code: "high",
  dns_changed: "high",
  content_changed: "medium",
  cert_changed: "medium",
  cert_expiring: "low",
};

/** What is compared from one view of a page. */
export type PageFingerprint = {
  finalUrl: string;
  status: number;
  title: string;
  description: string;
  /** The visible text, a line per block, with spaces tidied. */
  lines: string[];
  /** Other websites the page loads code or frames from. */
  codeHosts: string[];
  /** Other websites the page links to. */
  linkHosts: string[];
  /** Signs of hidden or obfuscated code in the page's own scripts. */
  suspicious: string[];
};

/** Words that do not belong on a company website, in English and Arabic; IT may add to them. */
export const DEFAULT_BAD_WORDS = [
  "hacked by",
  "defaced by",
  "owned by hacker",
  "casino",
  "gambling",
  "betting",
  "poker",
  "slot gacor",
  "online slots",
  "judi",
  "togel",
  "viagra",
  "cialis",
  "porn",
  "xxx",
  "escort",
  "كازينو",
  "قمار",
  "مراهنات",
  "إباحي",
  "سكس",
  "تم الاختراق",
];

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", copy: "©", reg: "®", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"' };

export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const tidy = (text: string) => decodeEntities(text).replace(/\s+/g, " ").trim();

function attribute(tag: string, name: string) {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? decodeEntities(match[2] ?? match[3] ?? match[4] ?? "") : null;
}

/** The host of a link on the page, or null for one to the page's own site, an anchor, or mail. */
function foreignHost(href: string, base: URL, own: string) {
  try {
    const url = new URL(href, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return sameSite(url.hostname, own) ? null : url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** The same website: the same host, with or without "www.", or one of its subdomains. */
export function sameSite(host: string, own: string) {
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
  const a = bare(host);
  const b = bare(own);
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/** Tricks hacked pages use to hide what their code does or where it sends people. */
const SUSPICIOUS: [string, RegExp][] = [
  ["eval", /\beval\s*\(/],
  ["atob", /\batob\s*\(/],
  ["fromCharCode", /String\.fromCharCode\s*\(/],
  ["unescape", /\bunescape\s*\(/],
  ["document.write", /document\.write\s*\(/],
  ["location", /(window|document|top)\.location(\.href)?\s*=|location\.replace\s*\(/],
  ["hex", /(\\x[0-9a-f]{2}){12,}/i],
];

/** Reads a page's HTML into what is compared. */
export function fingerprint(html: string, finalUrl: string, status: number): PageFingerprint {
  const base = new URL(finalUrl);
  const own = base.hostname;
  const codeHosts = new Set<string>();
  const linkHosts = new Set<string>();
  const suspicious = new Set<string>();

  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
  // The page's own scripts: read for tricks, then left out of the text.
  for (const match of withoutComments.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const src = attribute(`<script ${match[1]}>`, "src");
    if (src) {
      const host = foreignHost(src, base, own);
      if (host) codeHosts.add(host);
    }
    for (const [name, pattern] of SUSPICIOUS) if (pattern.test(match[2])) suspicious.add(name);
  }
  for (const match of withoutComments.matchAll(/<(iframe|frame|embed|object)\b[^>]*>/gi)) {
    const src = attribute(match[0], "src") ?? attribute(match[0], "data");
    if (src) {
      const host = foreignHost(src, base, own);
      if (host) codeHosts.add(host);
    }
  }
  const refresh = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/i.exec(withoutComments);
  if (refresh) {
    const target = /url\s*=\s*['"]?([^'">]+)/i.exec(attribute(refresh[0], "content") ?? "");
    if (target && foreignHost(target[1], base, own)) suspicious.add("refresh");
  }
  for (const match of withoutComments.matchAll(/<a\b[^>]*>/gi)) {
    const href = attribute(match[0], "href");
    if (href) {
      const host = foreignHost(href, base, own);
      if (host) linkHosts.add(host);
    }
  }

  const title = tidy(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(withoutComments)?.[1] ?? "");
  const metaDescription = [...withoutComments.matchAll(/<meta\b[^>]*>/gi)].find((m) => /name\s*=\s*["']?description/i.test(m[0]));
  const description = tidy(metaDescription ? (attribute(metaDescription[0], "content") ?? "") : "");

  const body = /<body\b[^>]*>([\s\S]*)<\/body\s*>/i.exec(withoutComments)?.[1] ?? withoutComments;
  const text = body
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<\/?(p|div|section|article|header|footer|nav|main|aside|li|ul|ol|h[1-6]|tr|td|th|table|br|hr|form|button|label|option|figure|figcaption|blockquote|dd|dt)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const lines = text
    .split("\n")
    .map(tidy)
    .filter((line) => line.length > 0);

  return { finalUrl, status, title, description, lines, codeHosts: [...codeHosts].sort(), linkHosts: [...linkHosts].sort(), suspicious: [...suspicious].sort() };
}

/** The bad words found in what a page says: its title, description, text and link words. */
export function badWordsIn(page: Pick<PageFingerprint, "title" | "description" | "lines">, words: string[]) {
  const haystack = ` ${[page.title, page.description, ...page.lines].join(" \n ").toLowerCase()} `;
  return words.filter((word) => {
    const w = word.trim().toLowerCase();
    if (!w) return false;
    // Latin words whole, so "class" holds no "ass"; Arabic and other scripts as written.
    if (/^[\x20-\x7e]+$/.test(w)) return new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i").test(haystack);
    return haystack.includes(w);
  });
}

/** Lines in one list and not the other, in page order, at most `limit`. */
export function lineChanges(before: string[], after: string[], limit = 40) {
  const had = new Set(before);
  const has = new Set(after);
  return {
    added: after.filter((l) => !had.has(l)).slice(0, limit),
    removed: before.filter((l) => !has.has(l)).slice(0, limit),
  };
}

export const sameContent = (a: PageFingerprint, b: PageFingerprint) =>
  a.title === b.title && a.description === b.description && a.lines.length === b.lines.length && a.lines.every((l, i) => l === b.lines[i]);

/** What a check found, with what each needs to explain itself. */
export type Finding = { kind: SiteFinding; details: Record<string, unknown> };

export type CheckInput = {
  /** The page as it was asked for. */
  url: string;
  /** Each view as fetched, or why it could not be. */
  views: Partial<Record<SiteView, { page: PageFingerprint; chain: string[] } | { error: string }>>;
  cert: { fingerprint: string; issuer: string; validTo: string } | null;
  /** The name servers answering for the site's domain. */
  nameServers: string[];
  /** The copy IT approved; null before the first approval. */
  baseline: { page: PageFingerprint; cert: { fingerprint: string; issuer: string } | null; nameServers?: string[] } | null;
  badWords: string[];
  now: Date;
};

const DAY_MS = 86_400_000;
export const CERT_WARNING_DAYS = 21;

/** Everything wrong with a page as fetched, against the approved copy where there is one. */
export function assess(input: CheckInput): Finding[] {
  const found: Finding[] = [];
  const own = new URL(input.url).hostname;
  const desktop = input.views.desktop;
  if (!desktop || "error" in desktop || desktop.page.status >= 400) {
    found.push({ kind: "unreachable", details: { error: desktop && "error" in desktop ? desktop.error : null, status: desktop && !("error" in desktop) ? desktop.page.status : null } });
    return found;
  }
  const page = desktop.page;
  const finalHost = new URL(page.finalUrl).hostname;
  if (!sameSite(finalHost, own)) found.push({ kind: "offsite_redirect", details: { chain: desktop.chain, to: finalHost } });

  const words = badWordsIn(page, input.badWords);
  const approvedWords = input.baseline ? badWordsIn(input.baseline.page, input.badWords) : [];
  const newWords = words.filter((w) => !approvedWords.includes(w));
  if (newWords.length) found.push({ kind: "bad_words", details: { words: newWords, lines: page.lines.filter((l) => badWordsIn({ title: "", description: "", lines: [l] }, newWords).length).slice(0, 10) } });

  // What Google, phones and search visitors are shown, against what an office computer is.
  const allowedCode = new Set([...page.codeHosts, ...(input.baseline?.page.codeHosts ?? [])]);
  const cloaked: { view: SiteView; to?: string; words?: string[]; code?: string[] }[] = [];
  for (const view of SITE_VIEWS) {
    const other = input.views[view];
    if (view === "desktop" || !other || "error" in other) continue;
    const to = new URL(other.page.finalUrl).hostname;
    const theirWords = badWordsIn(other.page, input.badWords).filter((w) => !words.includes(w) && !approvedWords.includes(w));
    const code = other.page.codeHosts.filter((h) => !allowedCode.has(h));
    if (!sameSite(to, own) || theirWords.length || code.length) {
      cloaked.push({ view, ...(sameSite(to, own) ? {} : { to }), ...(theirWords.length ? { words: theirWords } : {}), ...(code.length ? { code } : {}) });
    }
  }
  if (cloaked.length) found.push({ kind: "cloaking", details: { views: cloaked } });

  if (input.cert) {
    const daysLeft = Math.floor((Date.parse(input.cert.validTo) - input.now.getTime()) / DAY_MS);
    if (daysLeft < CERT_WARNING_DAYS) found.push({ kind: "cert_expiring", details: { validTo: input.cert.validTo, daysLeft } });
  }

  const base = input.baseline;
  if (!base) return found;

  const newCode = page.codeHosts.filter((h) => !base.page.codeHosts.includes(h));
  const newTricks = page.suspicious.filter((s) => !base.page.suspicious.includes(s));
  if (newCode.length || newTricks.length) found.push({ kind: "foreign_code", details: { hosts: newCode, tricks: newTricks } });

  if (!sameContent(page, base.page)) {
    found.push({
      kind: "content_changed",
      details: {
        ...lineChanges(base.page.lines, page.lines),
        ...(page.title !== base.page.title ? { title: { before: base.page.title, after: page.title } } : {}),
        ...(page.description !== base.page.description ? { description: { before: base.page.description, after: page.description } } : {}),
        newLinks: page.linkHosts.filter((h) => !base.page.linkHosts.includes(h)),
      },
    });
  }
  if (input.cert && base.cert && input.cert.fingerprint !== base.cert.fingerprint) {
    found.push({ kind: "cert_changed", details: { before: base.cert.issuer, after: input.cert.issuer, validTo: input.cert.validTo } });
  }
  // The domain taken over: its name servers replaced. Its addresses are not compared, for a site
  // behind a delivery network (CloudFront, Cloudflare) moves between many addresses all the time.
  const before = base.nameServers ?? [];
  if (before.length && input.nameServers.length && !input.nameServers.some((n) => before.includes(n))) {
    found.push({ kind: "dns_changed", details: { before, after: input.nameServers } });
  }
  return found;
}

/** The worst of a page's findings, for its status. */
export function worst(kinds: SiteFinding[]): SiteSeverity | null {
  for (const severity of SITE_SEVERITIES) if (kinds.some((k) => FINDING_SEVERITY[k] === severity)) return severity;
  return null;
}

type Words = (key: string, values?: Record<string, string | number>) => string;

/**
 * A finding in a sentence, in the reader's language: the website page and the alert emails share it.
 * `t` reads the "website" messages.
 */
export function describeFinding(t: Words, kind: SiteFinding, details: Record<string, unknown>): string {
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String).join(", ") : "");
  switch (kind) {
    case "offsite_redirect":
      return t("website.summary.offsite_redirect", { to: String(details.to ?? "") });
    case "bad_words":
      return t("website.summary.bad_words", { words: list(details.words) });
    case "cloaking": {
      const views = (details.views as { view: SiteView; to?: string; words?: string[]; code?: string[] }[] | undefined) ?? [];
      return t("website.summary.cloaking", {
        views: views.map((v) => t(`website.views.${v.view}`)).join(", "),
        what: views.map((v) => v.to ?? (v.words ?? v.code ?? []).join(", ")).filter(Boolean).join("; "),
      });
    }
    case "unreachable":
      return details.status ? t("website.summary.unreachableStatus", { status: Number(details.status) }) : t("website.summary.unreachable", { error: String(details.error ?? "") });
    case "foreign_code": {
      const hosts = list(details.hosts);
      const tricks = list(details.tricks);
      return [hosts && t("website.summary.foreign_code", { hosts }), tricks && t("website.summary.hidden_code", { tricks })].filter(Boolean).join(" ");
    }
    case "content_changed":
      return t("website.summary.content_changed", { added: (details.added as unknown[] | undefined)?.length ?? 0, removed: (details.removed as unknown[] | undefined)?.length ?? 0 });
    case "cert_changed":
      return t("website.summary.cert_changed", { before: String(details.before ?? ""), after: String(details.after ?? "") });
    case "cert_expiring":
      return t("website.summary.cert_expiring", { days: Number(details.daysLeft ?? 0) });
    case "dns_changed":
      return t("website.summary.dns_changed", { before: list(details.before), after: list(details.after) });
  }
}
