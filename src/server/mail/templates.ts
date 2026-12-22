import { createTranslator } from "next-intl";
import { formatDate, formatDateTime } from "@/lib/format";
import { describeFinding, type SiteFinding, type SiteSeverity } from "@/lib/site-watch";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";

/**
 * Emails are written once per language and sent with English first and Arabic below it, since
 * recipients read either. Everything taken from a record is escaped, so a ticket subject can never
 * add markup or links to a message.
 */

// Keys are checked by the messages test (both languages have the same ones), not by the type system:
// typing them from the full message files is more than the compiler can handle here.
export type Translator = (key: string, values?: Record<string, string | number>) => string;
const translator = (locale: "en" | "ar", messages: object) =>
  createTranslator({ locale, messages: messages as Record<string, unknown> }) as unknown as Translator;
export const translators = { en: translator("en", en), ar: translator("ar", ar) } as const;
export type Locale = keyof typeof translators;

export type Button = { label: string; href: string; primary?: boolean };
/** One language's part of an email. */
export type Section = {
  heading: string;
  paragraphs: string[];
  details?: [label: string, value: string][];
  buttons?: Button[];
  note?: string;
};

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const COLORS = { text: "#1e2022", muted: "#5c6b7c", border: "#e3e8ef", page: "#f7faff", brand: "#0047ba" };

function section(s: Section, locale: Locale) {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const align = locale === "ar" ? "right" : "left";
  const paragraphs = s.paragraphs
    .map((p) => `<p style="margin:0 0 12px;line-height:1.5">${escape(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const details = s.details?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 16px;border-collapse:collapse;width:100%">${s.details
        .map(
          ([label, value]) =>
            `<tr><td style="padding:6px 0;color:${COLORS.muted};width:35%;vertical-align:top">${escape(label)}</td><td dir="auto" style="padding:6px 0;vertical-align:top">${escape(value).replace(/\n/g, "<br>")}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const buttons = s.buttons?.length
    ? `<p style="margin:8px 0 4px">${s.buttons
        .map((b) =>
          b.primary
            ? `<a href="${escape(b.href)}" style="display:inline-block;margin:0 0 8px;padding:10px 18px;border-radius:8px;background:${COLORS.brand};color:#ffffff;text-decoration:none;font-weight:600">${escape(b.label)}</a>`
            : `<a href="${escape(b.href)}" style="display:inline-block;margin:0 0 8px;padding:9px 17px;border-radius:8px;border:1px solid ${COLORS.brand};color:${COLORS.brand};text-decoration:none;font-weight:600">${escape(b.label)}</a>`,
        )
        .join("&nbsp;&nbsp;")}</p>`
    : "";
  const note = s.note ? `<p style="margin:12px 0 0;color:${COLORS.muted};font-size:13px;line-height:1.5">${escape(s.note)}</p>` : "";
  return `<td dir="${dir}" lang="${locale}" style="padding:24px 28px;text-align:${align}"><h1 style="margin:0 0 12px;font-size:20px">${escape(s.heading)}</h1>${paragraphs}${details}${buttons}${note}</td>`;
}

function sectionText(s: Section) {
  return [
    s.heading,
    "",
    ...s.paragraphs,
    ...(s.details ?? []).map(([label, value]) => `${label}: ${value}`),
    ...(s.buttons ?? []).map((b) => `${b.label}: ${b.href}`),
    ...(s.note ? ["", s.note] : []),
  ].join("\n");
}

/** The whole message, as HTML and as plain text, from one section per language. */
export function render(content: Record<Locale, Section>) {
  const footer = { en: translators.en("email.footer"), ar: translators.ar("email.footer") };
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:0;background:${COLORS.page};font-family:'Segoe UI',Tahoma,Arial,sans-serif;font-size:15px;color:${COLORS.text}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.page}"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${COLORS.border};border-radius:12px"><tr><td style="padding:18px 28px;border-bottom:1px solid ${COLORS.border};font-weight:700;color:${COLORS.brand}">AP Plus IT</td></tr><tr>${section(content.en, "en")}</tr><tr><td style="border-top:1px solid ${COLORS.border};font-size:0;line-height:0">&nbsp;</td></tr><tr>${section(content.ar, "ar")}</tr></table><p style="margin:16px 0 0;color:${COLORS.muted};font-size:12px">${escape(footer.en)}</p><p dir="rtl" lang="ar" style="margin:4px 0 0;color:${COLORS.muted};font-size:12px">${escape(footer.ar)}</p></td></tr></table></body></html>`;
  const text = `${sectionText(content.en)}\n\n----------\n\n${sectionText(content.ar)}\n\n${footer.en}\n${footer.ar}\n`;
  return { html, text };
}

/** Builds each language's section from the same function, and a subject in both languages. */
export function bilingual(build: (t: Translator, locale: Locale) => Section & { subject: string }) {
  const parts = { en: build(translators.en, "en"), ar: build(translators.ar, "ar") };
  return { subject: `${parts.en.subject} | ${parts.ar.subject}`, ...render(parts) };
}

/** Confirms the app can reach the mail server. */
export function testEmail(senderName: string) {
  return bilingual((t) => ({
    subject: t("email.test.subject"),
    heading: t("email.test.heading"),
    paragraphs: [t("email.test.body", { name: senderName })],
  }));
}

/** To the requester when IT resolves their ticket: confirm the fix or say it is still a problem. */
export function resolutionEmail(p: {
  ref: string;
  subject: string;
  requester: string;
  resolver: string | null;
  resolution: string | null;
  closesOn: Date;
  link: (locale: Locale, answer: "fixed" | "not-fixed") => string;
}) {
  return bilingual((t, locale) => ({
    subject: t("email.resolution.subject", { ref: p.ref }),
    heading: t("email.resolution.heading"),
    paragraphs: [t("email.resolution.greeting", { name: p.requester }), t("email.resolution.body", { ref: p.ref })],
    details: [
      [t("email.resolution.request"), `${p.ref} ${p.subject}`],
      ...(p.resolver ? [[t("email.resolution.resolvedBy"), p.resolver] as [string, string]] : []),
      ...(p.resolution ? [[t("email.resolution.resolution"), p.resolution] as [string, string]] : []),
    ],
    buttons: [
      { label: t("email.resolution.fixed"), href: p.link(locale, "fixed"), primary: true },
      { label: t("email.resolution.notFixed"), href: p.link(locale, "not-fixed") },
    ],
    note: t("email.resolution.note", { date: formatDate(p.closesOn, locale) }),
  }));
}

/** What an IT email says about a ticket, in both languages; labels of reference lists come from the record. */
export type TicketFacts = {
  ref: string;
  type: "incident" | "request";
  subject: string;
  description: string;
  requester: string;
  department: Record<Locale, string>;
  location: Record<Locale, string>;
  issueType: Record<Locale, string>;
  priority: string;
};

const facts = (t: Translator, locale: Locale, f: TicketFacts): [string, string][] => [
  [t("email.ticket.subject"), `${f.ref} ${f.subject}`],
  [t("email.ticket.from"), `${f.requester} (${f.department[locale]})`],
  [t("email.ticket.location"), f.location[locale]],
  [t("email.ticket.issueType"), f.issueType[locale]],
  [t("email.ticket.priority"), t(`enums.priority.${f.priority}`)],
  [t("email.ticket.description"), f.description],
];

/** To each admin when a ticket arrives with nobody assigned: accept it, or hand it to someone on the team. */
export function newTicketEmail(p: {
  ticket: TicketFacts;
  staff: { id: string; name: string }[];
  link: (locale: Locale, to: string) => string;
  open: (locale: Locale) => string;
}) {
  return bilingual((t, locale) => ({
    subject: t("email.newTicket.subject", { type: p.ticket.type, ref: p.ticket.ref, subject: p.ticket.subject }),
    heading: t("email.newTicket.heading", { type: p.ticket.type, ref: p.ticket.ref }),
    paragraphs: [t("email.newTicket.body", { name: p.ticket.requester })],
    details: facts(t, locale, p.ticket),
    buttons: [
      { label: t("email.newTicket.accept"), href: p.link(locale, "me"), primary: true },
      ...p.staff.map((s) => ({ label: t("email.newTicket.assignTo", { name: s.name }), href: p.link(locale, s.id) })),
      { label: t("email.ticket.open"), href: p.open(locale) },
    ],
    note: t("email.newTicket.note"),
  }));
}

/** To the person a ticket was just assigned to. */
export function assignedEmail(p: { ticket: TicketFacts; by: string; open: (locale: Locale) => string }) {
  return bilingual((t, locale) => ({
    subject: t("email.assigned.subject", { ref: p.ticket.ref, subject: p.ticket.subject }),
    heading: t("email.assigned.heading", { ref: p.ticket.ref }),
    paragraphs: [t("email.assigned.body", { name: p.by })],
    details: facts(t, locale, p.ticket),
    buttons: [{ label: t("email.ticket.open"), href: p.open(locale), primary: true }],
  }));
}

export type TeamTaskFacts = { title: string; requester: string; requesterName: string | null; priority: string; dueDate: string | null; assignee: string | null };
export type TeamEmailKind = "assigned" | "done" | "due" | "overdue" | "returned";

/**
 * Team Management's emails: a task given or sent back (to the member), done and waiting for review,
 * due tomorrow or overdue (to the manager, and the member). `who` is the person named in the body.
 */
export function teamTaskEmail(kind: TeamEmailKind, p: { task: TeamTaskFacts; who: string; comment?: string | null; open: (locale: Locale) => string }) {
  return bilingual((t, locale) => ({
    subject: t(`email.team.${kind}.subject`, { title: p.task.title }),
    heading: t(`email.team.${kind}.heading`, { title: p.task.title }),
    paragraphs: [t(`email.team.${kind}.body`, { name: p.who }), ...(p.comment ? [`“${p.comment}”`] : [])],
    details: [
      [t("email.team.facts.title"), p.task.title],
      [t("email.team.facts.assignee"), p.task.assignee ?? "—"],
      [t("email.team.facts.requester"), [t(`team.requesters.${p.task.requester}`), p.task.requesterName].filter(Boolean).join(": ")],
      [t("email.team.facts.priority"), t(`team.priorities.${p.task.priority}`)],
      [t("email.team.facts.due"), p.task.dueDate ?? "—"],
    ],
    buttons: [{ label: t("email.team.open"), href: p.open(locale), primary: true }],
  }));
}

/** What an outage email says about the device; the location's label comes from the list, in both languages. */
export type DeviceFacts = { name: string; ref: string; address: string; method: "ping" | "tcp"; port: number | null; location: Record<Locale, string>; criticality: string };

/** To the IT team when a high or critical device stops answering network checks, and when it answers again. */
export function deviceEmail(kind: "down" | "up", p: { device: DeviceFacts; at: Date; since?: Date | null; open: (locale: Locale) => string }) {
  return bilingual((t, locale) => {
    const criticality = t(`enums.criticality.${p.device.criticality}`);
    return {
      subject: t(`email.device.${kind}.subject`, { name: p.device.name }),
      heading: t(`email.device.${kind}.heading`, { name: p.device.name }),
      paragraphs: [t(`email.device.${kind}.body`, { time: formatDateTime(p.at, locale), since: p.since ? formatDateTime(p.since, locale) : "—", criticality })],
      details: [
        [t("email.device.facts.device"), `${p.device.ref} ${p.device.name}`],
        [t("email.device.facts.address"), p.device.address],
        [t("email.device.facts.check"), p.device.method === "tcp" ? t("email.device.tcp", { port: p.device.port ?? "" }) : t("email.device.ping")],
        [t("email.device.facts.location"), p.device.location[locale]],
        [t("email.device.facts.criticality"), criticality],
      ],
      buttons: [{ label: t("email.device.open"), href: p.open(locale), primary: true }],
    };
  });
}

/** Something is wrong with a watched web page: what, how serious, and the way to the website page. */
export function siteEmail(p: {
  page: { name: string; url: string };
  findings: { kind: SiteFinding; severity: SiteSeverity; details: Record<string, unknown> }[];
  at: Date;
  again: boolean;
  open: (locale: Locale) => string;
}) {
  const top = p.findings.find((f) => f.severity === "critical") ?? p.findings.find((f) => f.severity === "high") ?? p.findings[0];
  return bilingual((t, locale) => ({
    subject: t(p.again ? "email.site.subjectAgain" : "email.site.subject", { name: p.page.name, what: t(`website.findings.${top.kind}`) }),
    heading: t("email.site.heading", { name: p.page.name }),
    paragraphs: [t("email.site.body", { time: formatDateTime(p.at, locale), url: p.page.url })],
    details: p.findings.map((f) => [`${t(`website.severity.${f.severity}`)}: ${t(`website.findings.${f.kind}`)}`, describeFinding(t, f.kind, f.details)] as [string, string]),
    buttons: [{ label: t("email.site.open"), href: p.open(locale), primary: true }],
    note: t("email.site.note"),
  }));
}

/** Important phones gone offline, or back: one email for all of them. */
export function phoneEmail(kind: "phone_down" | "phone_up", p: { phones: { extension: string; name: string; ip: string | null }[]; at: Date; open: (locale: Locale) => string }) {
  return bilingual((t, locale) => {
    const whoOf = (x: { extension: string; name: string }) => (x.name ? `${x.extension} ${x.name}` : x.extension);
    const who = p.phones.length === 1 ? whoOf(p.phones[0]) : t("email.phone.several", { count: p.phones.length });
    return {
      subject: t(`email.phone.${kind}.subject`, { who }),
      heading: t(`email.phone.${kind}.heading`, { who }),
      paragraphs: [t(`email.phone.${kind}.body`, { time: formatDateTime(p.at, locale), count: p.phones.length })],
      details: p.phones.map((x) => [whoOf(x), x.ip ?? "—"] as [string, string]),
      buttons: [{ label: t("email.phone.open"), href: p.open(locale), primary: true }],
    };
  });
}
