/**
 * Reading the phone system's Manager Interface (Asterisk AMI, as on Elastix): its messages, and the
 * phones they describe. Pure, so the client and the tests share it.
 */

export type AmiMessage = Record<string, string>;

/**
 * The whole messages in what has arrived, and what is left over for the next read. A message is
 * "Key: Value" lines ended by a blank line; the greeting line ("Asterisk Call Manager/2.10.3")
 * comes alone, first.
 */
export function readMessages(buffer: string): { messages: AmiMessage[]; rest: string; greeting?: string } {
  let text = buffer;
  let greeting: string | undefined;
  const first = /^Asterisk Call Manager\/[^\r\n]*\r?\n/.exec(text);
  if (first) {
    greeting = first[0].trim();
    text = text.slice(first[0].length);
  }
  const messages: AmiMessage[] = [];
  let end: number;
  while ((end = text.search(/\r?\n\r?\n/)) !== -1) {
    const block = text.slice(0, end);
    text = text.slice(end).replace(/^\r?\n\r?\n/, "");
    const message: AmiMessage = {};
    for (const line of block.split(/\r?\n/)) {
      const at = line.indexOf(":");
      if (at > 0) message[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    if (Object.keys(message).length) messages.push(message);
  }
  return { messages, rest: text, greeting };
}

/** An action as the Manager Interface takes it. Values are kept to one line. */
export function writeAction(fields: Record<string, string>) {
  return `${Object.entries(fields)
    .map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]+/g, " ")}`)
    .join("\r\n")}\r\n\r\n`;
}

/** The name in a caller ID ("Front Desk" <105>); the extension itself when there is none. */
export function callerName(callerId: string | undefined, extension: string) {
  const match = /^"?([^"<]*?)"?\s*<[^>]*>\s*$/.exec(callerId ?? "");
  const name = (match ? match[1] : (callerId ?? "")).trim();
  return name && name !== extension ? name : "";
}

export type PhoneState = "online" | "unreachable" | "offline";
export type PhoneReading = {
  extension: string;
  name: string;
  /** The phone's own address, as it says in its registration. */
  ip: string | null;
  /** Where the phone system sees it come from, when not its own address: a router doing NAT between them. */
  via: string | null;
  technology: "sip" | "pjsip";
  userAgent: string | null;
  state: PhoneState;
  latencyMs: number | null;
};

/** An extension, not a trunk: digits, as dialled. */
export const isExtension = (name: string) => /^\d{2,8}$/.test(name);

const usable = (ip: string | undefined) => (ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip !== "0.0.0.0" ? ip : null);

/** The address in a SIP contact (sip:105@192.168.220.21:5060;transport=udp). */
const contactAddress = (uri: string | undefined) => usable(/@([\d.]+)/.exec(uri ?? "")?.[1]);

/**
 * A chan_sip peer (Elastix 2): its SIPpeers entry and SIPshowpeer details. Status is "OK (12 ms)",
 * "LAGGED (900 ms)", "UNREACHABLE", "UNKNOWN" or "Unmonitored"; no address means not registered.
 * The address the phone system sees is a router's when one does NAT between them; the phone's own
 * is in the contact it registered (Reg-Contact), where the phone system keeps it.
 */
export function sipPhone(entry: AmiMessage, details: AmiMessage | null): PhoneReading {
  const extension = entry.ObjectName;
  const seen = usable(entry.IPaddress) ?? usable(details?.["Address-IP"]);
  const own = seen ? contactAddress(details?.["Reg-Contact"]) : null;
  const ip = own ?? seen;
  const status = entry.Status ?? details?.Status ?? "";
  const latency = /\((\d+) ms\)/.exec(status);
  const state: PhoneState = !ip ? "offline" : /^(OK|LAGGED|Unmonitored)/i.test(status) ? "online" : "unreachable";
  return {
    extension,
    name: callerName(details?.Callerid, extension),
    ip,
    via: own && seen !== own ? seen : null,
    technology: "sip",
    userAgent: details?.["SIP-Useragent"] || null,
    state,
    latencyMs: state === "online" && latency ? Number(latency[1]) : null,
  };
}

/**
 * A PJSIP endpoint (Elastix 4 and later): its EndpointDetail and the ContactStatusDetail of the
 * phone registered to it, whose URI holds its address (sip:105@192.168.220.21:5060).
 */
export function pjsipPhone(extension: string, detail: AmiMessage | null, contacts: AmiMessage[]): PhoneReading {
  const contact = contacts.find((c) => /reachable/i.test(c.Status ?? "")) ?? contacts[0];
  const ip = contactAddress(contact?.URI);
  const seen = usable(contact?.ViaAddress?.split(":")[0]);
  const reachable = /^reachable/i.test(contact?.Status ?? "") || /^(Created|Unknown)$/i.test(contact?.Status ?? "");
  const roundTrip = Number(contact?.RoundtripUsec);
  return {
    extension,
    name: callerName(detail?.Callerid, extension),
    ip,
    via: ip && seen && seen !== ip ? seen : null,
    technology: "pjsip",
    userAgent: contact?.UserAgent || null,
    state: !ip ? "offline" : reachable ? "online" : "unreachable",
    latencyMs: ip && reachable && roundTrip > 0 ? Math.max(1, Math.round(roundTrip / 1000)) : null,
  };
}

/**
 * When an important phone's being offline is told: within office hours (7:00 to 17:00 Riyadh time,
 * Sunday to Thursday, by default) and only after it has been offline that many minutes in a row, so
 * a short drop is never told. Set in Settings → Telephony.
 */
export type AlertRules = { fromHour: number; toHour: number; weekends: boolean; afterMinutes: number };
export const DEFAULT_ALERT_RULES: AlertRules = { fromHour: 7, toHour: 17, weekends: false, afterMinutes: 5 };
/** Back only once it has answered this many reads in a row, so a phone that flickers is not "back" each time. */
export const BACK_AFTER = 2;
/** A phone told offline is not told offline again within this many minutes, however often it drops. */
export const REALERT_MINUTES = 60;

const riyadhHour = (at: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "numeric", hourCycle: "h23" }).format(at));
const riyadhDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(at);
const weekend = (iso: string) => [5, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());

export function inOfficeHours(at: Date, rules: AlertRules) {
  const hour = riyadhHour(at);
  return (rules.weekends || !weekend(riyadhDay(at))) && hour >= rules.fromHour && hour < rules.toHour;
}

type AlertState = { failures: number; onlineStreak: number; alerted: boolean; alertedAt: Date | null };

/**
 * A phone's next alert state after a read. Offline minutes count only within office hours, and any
 * answer starts them again: a phone that drops now and then is never told. One told offline is told
 * back once it has answered twice in a row, within office hours; out of them it is cleared quietly.
 */
export function nextAlert(state: AlertState, online: boolean, now: Date, rules: AlertRules): AlertState & { tell: "phone_down" | "phone_up" | null } {
  const hours = inOfficeHours(now, rules);
  if (online) {
    const onlineStreak = state.onlineStreak + 1;
    if (state.alerted && onlineStreak >= BACK_AFTER) return { failures: 0, onlineStreak, alerted: false, alertedAt: state.alertedAt, tell: hours ? "phone_up" : null };
    return { ...state, failures: 0, onlineStreak, tell: null };
  }
  const failures = hours ? state.failures + 1 : 0;
  const rested = !state.alertedAt || now.getTime() - state.alertedAt.getTime() >= REALERT_MINUTES * 60_000;
  if (!state.alerted && hours && failures >= rules.afterMinutes && rested) return { failures, onlineStreak: 0, alerted: true, alertedAt: now, tell: "phone_down" };
  return { ...state, failures, onlineStreak: 0, tell: null };
}
