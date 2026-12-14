import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";

/** A phone as the fake phone system knows it: chan_sip (Elastix 2) or PJSIP (Elastix 4). */
export type FakePhone = { extension: string; name: string; ip: string | null; status?: string; agent?: string; pjsip?: boolean; nat?: string };

/**
 * A stand-in for Asterisk's Manager Interface, answering the actions the app sends: Login, Logoff,
 * SIPpeers, SIPshowpeer, PJSIPShowEndpoints and PJSIPShowEndpoint. Its phones can be changed between reads.
 */
export async function fakeAmi(options: { username?: string; secret?: string; phones: FakePhone[]; asterisk14?: boolean }) {
  const user = options.username ?? "itapp";
  const secret = options.secret ?? "s3cret";
  const state = { phones: options.phones, logins: 0 };
  const reply = (fields: Record<string, string | number>) => `${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`;
  const server: Server = createServer((socket) => {
    let authed = false;
    let buffer = "";
    socket.write(options.asterisk14 ? "Asterisk Call Manager/1.0\r\n" : "Asterisk Call Manager/2.10.3\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let end: number;
      while ((end = buffer.indexOf("\r\n\r\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 4);
        const m = Object.fromEntries(block.split("\r\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
        const id = m.ActionID;
        const sip = state.phones.filter((p) => !p.pjsip);
        const pj = state.phones.filter((p) => p.pjsip);
        switch (m.Action) {
          case "Login":
            authed = m.Username === user && m.Secret === secret;
            if (authed) state.logins++;
            socket.write(reply(authed ? { Response: "Success", ActionID: id, Message: "Authentication accepted" } : { Response: "Error", ActionID: id, Message: "Authentication failed" }));
            break;
          case "Logoff":
            socket.write(reply({ Response: "Goodbye", ActionID: id }));
            socket.end();
            break;
          default:
            if (!authed) {
              socket.write(reply({ Response: "Error", ActionID: id, Message: "Permission denied" }));
            } else if (m.Action === "SIPpeers") {
              let out = reply(options.asterisk14 ? { Response: "Success", ActionID: id, Message: "Peer status list will follow" } : { Response: "Success", ActionID: id, EventList: "start", Message: "Peer status list will follow" });
              // A trunk too, which is not an extension.
              for (const p of [...sip, { extension: "provider-trunk", name: "", ip: "10.0.0.1", status: "OK (20 ms)" }])
                out += reply({ Event: "PeerEntry", ActionID: id, ObjectName: p.extension, IPaddress: ("nat" in p && p.nat) || p.ip || "-none-", IPport: p.ip ? 5060 : 0, Status: p.status ?? (p.ip ? "OK (12 ms)" : "UNKNOWN") });
              out += reply(options.asterisk14 ? { Event: "PeerlistComplete", ActionID: id, ListItems: sip.length + 1 } : { Event: "PeerlistComplete", ActionID: id, EventList: "Complete", ListItems: sip.length + 1 });
              socket.write(out);
            } else if (m.Action === "SIPshowpeer") {
              const p = sip.find((x) => x.extension === m.Peer);
              socket.write(
                p
                  ? reply({
                      Response: "Success",
                      ActionID: id,
                      ObjectName: p.extension,
                      Callerid: `"${p.name}" <${p.extension}>`,
                      "Address-IP": p.nat ?? p.ip ?? "(null)",
                      "Reg-Contact": p.ip ? `sip:${p.extension}@${p.ip}:5060` : "",
                      "SIP-Useragent": p.agent ?? "",
                      Status: p.status ?? "OK (12 ms)",
                    })
                  : reply({ Response: "Error", ActionID: id, Message: "Peer not found" }),
              );
            } else if (options.asterisk14 && m.Action?.startsWith("PJSIP")) {
              socket.write(reply({ Response: "Error", ActionID: id, Message: "Invalid/unknown command" }));
            } else if (m.Action === "PJSIPShowEndpoints") {
              let out = reply({ Response: "Success", ActionID: id, EventList: "start", Message: "A listing of Endpoints follows" });
              for (const p of pj) out += reply({ Event: "EndpointList", ActionID: id, ObjectName: p.extension, DeviceState: p.ip ? "Not in use" : "Unavailable" });
              out += reply({ Event: "EndpointListComplete", ActionID: id, EventList: "Complete", ListItems: pj.length });
              socket.write(out);
            } else if (m.Action === "PJSIPShowEndpoint") {
              const p = pj.find((x) => x.extension === m.Endpoint)!;
              let out = reply({ Response: "Success", ActionID: id, EventList: "start", Message: "Following are Events for each object associated with the Endpoint" });
              out += reply({ Event: "EndpointDetail", ActionID: id, ObjectName: p.extension, Callerid: `"${p.name}" <${p.extension}>` });
              if (p.ip) out += reply({ Event: "ContactStatusDetail", ActionID: id, URI: `sip:${p.extension}@${p.ip}:5060`, Status: p.status ?? "Reachable", RoundtripUsec: 8000, UserAgent: p.agent ?? "" });
              out += reply({ Event: "EndpointDetailComplete", ActionID: id, EventList: "Complete" });
              socket.write(out);
            } else {
              socket.write(reply({ Response: "Error", ActionID: id, Message: "Invalid/unknown command" }));
            }
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
