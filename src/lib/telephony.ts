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
