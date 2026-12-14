import { Socket } from "node:net";
import { isExtension, pjsipPhone, readMessages, sipPhone, writeAction, type AmiMessage, type PhoneReading } from "@/lib/telephony";

const TIMEOUT_MS = 10_000;

export class AmiError extends Error {
  constructor(
    readonly reason: "connect" | "login" | "timeout" | "closed",
    message: string,
  ) {
    super(message);
  }
}

type Reply = { response: AmiMessage; events: AmiMessage[] };

/**
 * One connection to the Manager Interface: logged in, asked, logged off. Actions are answered one
 * at a time; a list ("EventList: start") is gathered until its "...Complete" event.
 */
export async function withAmi<T>(config: { host: string; port: number; username: string; password: string }, run: (ask: (fields: Record<string, string>) => Promise<Reply>) => Promise<T>): Promise<T> {
  const socket = new Socket();
  let buffer = "";
  let waiting: { id: string; reply?: Reply; listing: boolean; done: (r: Reply) => void; fail: (e: Error) => void } | null = null;
  let closed: Error | null = null;
  let counter = 0;

  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    const { messages, rest } = readMessages(buffer + chunk);
    buffer = rest;
    for (const m of messages) {
      if (!waiting || m.ActionID !== waiting.id) continue;
      if (m.Response) {
        waiting.reply = { response: m, events: [] };
        waiting.listing = /start/i.test(m.EventList ?? "") || /follow/i.test(m.Message ?? "");
        if (!waiting.listing || m.Response === "Error") waiting.done(waiting.reply);
      } else if (waiting.reply) {
        if (/Complete$/.test(m.Event ?? "") || /^Complete$/i.test(m.EventList ?? "")) waiting.done(waiting.reply);
        else waiting.reply.events.push(m);
      }
    }
  });
  const fail = (error: Error) => {
    closed ??= error;
    waiting?.fail(error);
  };
  socket.on("error", (e) => fail(new AmiError("connect", `Could not reach the phone system: ${(e as NodeJS.ErrnoException).code ?? e.message}`)));
  socket.on("close", () => fail(new AmiError("closed", "The phone system closed the connection")));

  const ask = (fields: Record<string, string>) =>
    new Promise<Reply>((resolve, reject) => {
      if (closed) return reject(closed);
      const id = `itapp-${++counter}`;
      const timer = setTimeout(() => reject(new AmiError("timeout", `The phone system did not answer ${fields.Action} in time`)), TIMEOUT_MS);
      waiting = {
        id,
        listing: false,
        done: (r) => {
          clearTimeout(timer);
          waiting = null;
          resolve(r);
        },
        fail: (e) => {
          clearTimeout(timer);
          waiting = null;
          reject(e);
        },
      };
      socket.write(writeAction({ ...fields, ActionID: id }));
    });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new AmiError("timeout", "The phone system did not answer in time"));
    }, TIMEOUT_MS);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("error", (e) => {
      clearTimeout(timer);
      reject(new AmiError("connect", `Could not reach the phone system: ${(e as NodeJS.ErrnoException).code ?? e.message}`));
    });
    socket.connect(config.port, config.host);
  });
  try {
    const login = await ask({ Action: "Login", Username: config.username, Secret: config.password, Events: "off" });
    if (login.response.Response !== "Success") throw new AmiError("login", `The phone system refused the sign-in: ${login.response.Message ?? "check the user name and password"}`);
    return await run(ask);
  } finally {
    if (!closed) await ask({ Action: "Logoff" }).catch(() => undefined);
    socket.destroy();
  }
}

/** Every extension, SIP and PJSIP, with its phonebook name, address, model and state. */
export async function readPhones(ask: (fields: Record<string, string>) => Promise<Reply>): Promise<PhoneReading[]> {
  const found = new Map<string, PhoneReading>();
  // chan_sip (Elastix 2, and many later): a list, then each peer's details for its name and model.
  const sip = await ask({ Action: "SIPpeers" });
  if (sip.response.Response === "Success") {
    for (const entry of sip.events.filter((e) => e.Event === "PeerEntry" && isExtension(e.ObjectName ?? ""))) {
      const details = await ask({ Action: "SIPshowpeer", Peer: entry.ObjectName });
      found.set(entry.ObjectName, sipPhone(entry, details.response.Response === "Success" ? details.response : null));
    }
  }
  // PJSIP (Elastix 4 and later): each endpoint's details and the contact its phone registered.
  const pjsip = await ask({ Action: "PJSIPShowEndpoints" });
  if (pjsip.response.Response === "Success") {
    for (const entry of pjsip.events.filter((e) => e.Event === "EndpointList" && isExtension(e.ObjectName ?? ""))) {
      if (found.has(entry.ObjectName)) continue;
      const details = await ask({ Action: "PJSIPShowEndpoint", Endpoint: entry.ObjectName });
      const detail = details.events.find((e) => e.Event === "EndpointDetail") ?? null;
      found.set(entry.ObjectName, pjsipPhone(entry.ObjectName, detail, details.events.filter((e) => e.Event === "ContactStatusDetail")));
    }
  }
  return [...found.values()].toSorted((a, b) => Number(a.extension) - Number(b.extension) || a.extension.localeCompare(b.extension));
}
