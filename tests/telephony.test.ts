import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { callerName, pjsipPhone, readMessages, sipPhone } from "@/lib/telephony";
import { createTestDb } from "./helpers/db";
import { fakeAmi } from "./helpers/fake-ami";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const telephony = await import("@/server/services/telephony");
const { putTelephonySettings } = await import("@/server/telephony/config");
const { myNotifications } = await import("@/server/services/notifications");

describe("reading the Manager Interface", () => {
  it("splits what arrives into messages, keeping a part message for the next read", () => {
    const { messages, rest, greeting } = readMessages("Asterisk Call Manager/2.10.3\r\nResponse: Success\r\nActionID: 1\r\n\r\nEvent: PeerEntry\r\nObjectName: 101");
    expect(greeting).toBe("Asterisk Call Manager/2.10.3");
    expect(messages).toEqual([{ Response: "Success", ActionID: "1" }]);
    expect(rest).toBe("Event: PeerEntry\r\nObjectName: 101");
  });

  it("reads a phone's name, address, model and state, from chan_sip and from PJSIP", () => {
    expect(callerName('"Front Desk" <105>', "105")).toBe("Front Desk");
    expect(callerName("<105>", "105")).toBe("");
    expect(callerName('"105" <105>', "105")).toBe("");
    expect(sipPhone({ ObjectName: "105", IPaddress: "192.168.220.21", Status: "OK (14 ms)" }, { Callerid: '"Front Desk" <105>', "SIP-Useragent": "Yealink SIP-T21P_E2 52.84.0.15" })).toEqual({
      extension: "105",
      name: "Front Desk",
      ip: "192.168.220.21",
      via: null,
      technology: "sip",
      userAgent: "Yealink SIP-T21P_E2 52.84.0.15",
      state: "online",
      latencyMs: 14,
    });
    expect(sipPhone({ ObjectName: "106", IPaddress: "192.168.220.22", Status: "UNREACHABLE" }, null).state).toBe("unreachable");
    // Behind a router doing NAT: the phone system sees the router; the phone's own address is in its contact.
    expect(sipPhone({ ObjectName: "110", IPaddress: "192.168.1.98", Status: "OK (5 ms)" }, { "Reg-Contact": "sip:110@192.168.220.45:5060;transport=udp" })).toMatchObject({
      ip: "192.168.220.45",
      via: "192.168.1.98",
    });
    expect(sipPhone({ ObjectName: "107", IPaddress: "-none-", Status: "UNKNOWN" }, null)).toMatchObject({ state: "offline", ip: null });
    expect(pjsipPhone("201", { Callerid: '"Store" <201>' }, [{ URI: "sip:201@192.168.220.40:5060", Status: "Reachable", RoundtripUsec: "8500", UserAgent: "Grandstream GXP1610" }])).toMatchObject({
      name: "Store",
      ip: "192.168.220.40",
      state: "online",
      latencyMs: 9,
      technology: "pjsip",
    });
    expect(pjsipPhone("202", null, []).state).toBe("offline");
  });
});

describe("an older phone system (Asterisk 1.4, as on Elastix 2 on CentOS 5)", () => {
  it("is read the same: its lists without EventList markers, and PJSIP not there", async () => {
    const old = await fakeAmi({ asterisk14: true, phones: [{ extension: "301", name: "Reception", ip: "192.168.220.31", status: "OK (4 ms)" }, { extension: "302", name: "Store", ip: null }] });
    try {
      const { withAmi, readPhones } = await import("@/server/telephony/ami");
      const found = await withAmi({ host: "127.0.0.1", port: old.port, username: "itapp", password: "s3cret" }, readPhones);
      expect(found).toEqual([
        { extension: "301", name: "Reception", ip: "192.168.220.31", via: null, technology: "sip", userAgent: null, state: "online", latencyMs: 4 },
        { extension: "302", name: "Store", ip: null, via: null, technology: "sip", userAgent: null, state: "offline", latencyMs: null },
      ]);
    } finally {
      await old.close();
    }
  });
});

let ami: Awaited<ReturnType<typeof fakeAmi>>;
let admin: Awaited<ReturnType<typeof asUser>>;
beforeAll(async () => {
  await seedDemo(NOW);
  admin = await asUser("admin@applus.test");
  ami = await fakeAmi({
    phones: [
      { extension: "101", name: "Front Desk", ip: "192.168.220.21", agent: "Yealink SIP-T21P_E2" },
      { extension: "102", name: "Server Room", ip: "192.168.220.22", nat: "192.168.1.98" },
      { extension: "103", name: "Spare", ip: null },
      { extension: "201", name: "Store", ip: "192.168.220.40", pjsip: true },
    ],
  });
}, 120_000);
afterAll(() => ami.close());

const settings = (more: Record<string, unknown> = {}) => ({ enabled: true, host: "127.0.0.1", port: ami.port, username: "itapp", password: "s3cret", subnet: "", ...more });
const phone = async (extension: string) => (await db.select().from(s.phones).where(eq(s.phones.extension, extension)))[0];

describe("the phones", () => {
  it("are not read until the phone system is connected, and a wrong password says so", async () => {
    expect(await telephony.syncPhones()).toEqual({ synced: false });
    await expect(telephony.testConnection(settings({ password: "wrong" }))).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/refused the sign-in/) });
    await expect(telephony.testConnection(settings({ port: 1 }))).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/Could not reach/) });
    await expect(telephony.testConnection(settings())).resolves.toEqual({ ok: true, extensions: 4, online: 3 });
  });

  it("are read from the phone system, extensions only, with their names, addresses, models and state", async () => {
    await putTelephonySettings(settings(), admin);
    // The test keeps the saved password, so a blank one when saving again keeps it.
    await putTelephonySettings(settings({ password: null }), admin);
    expect(await telephony.syncPhones(new Date())).toEqual({ synced: true, extensions: 4 });
    expect(await phone("101")).toMatchObject({ name: "Front Desk", ip: "192.168.220.21", userAgent: "Yealink SIP-T21P_E2", state: "online", latencyMs: 12, technology: "sip" });
    expect(await phone("103")).toMatchObject({ state: "offline", ip: null, lastSeenAt: null });
    expect(await phone("102")).toMatchObject({ ip: "192.168.220.22", via: "192.168.1.98" });
    expect(await phone("201")).toMatchObject({ name: "Store", technology: "pjsip", state: "online" });
    expect(await phone("provider-trunk")).toBeUndefined();
    const shown = await telephony.telephonyStatus();
    expect(shown).toMatchObject({ configured: true, enabled: true, error: null });
    expect(shown.phones.map((p) => p.extension)).toEqual(["101", "102", "103", "201"]);
    expect(shown.phones[0].history[23]).toBe("up");
  });

  it("tell IT when an important one is offline two checks in a row, and when it is back", async () => {
    const serverRoom = await phone("102");
    await telephony.setImportant(serverRoom.id, true, admin);
    ami.state.phones = ami.state.phones.map((p) => (p.extension === "102" ? { ...p, status: "UNREACHABLE" } : p));
    const told = async () => (await myNotifications(admin.id)).list.filter((n) => n.kind === "phone_down" || n.kind === "phone_up").map((n) => n.kind);
    await telephony.syncPhones(new Date());
    expect(await told()).toEqual([]);
    await telephony.syncPhones(new Date());
    expect(await told()).toEqual(["phone_down"]);
    expect((await myNotifications(admin.id)).list[0]).toMatchObject({ link: "/network/telephony", params: { extension: "102", name: "Server Room" } });
    // Still down: told once.
    await telephony.syncPhones(new Date());
    expect(await told()).toEqual(["phone_down"]);
    const emails = await db.select().from(s.emails).where(eq(s.emails.kind, "phone_down"));
    expect(emails.length).toBeGreaterThan(0);
    ami.state.phones = ami.state.phones.map((p) => (p.extension === "102" ? { ...p, status: "OK (9 ms)" } : p));
    await telephony.syncPhones(new Date());
    expect(await told()).toEqual(["phone_up", "phone_down"]);
    // An unimportant phone going down is only shown.
    ami.state.phones = ami.state.phones.map((p) => (p.extension === "101" ? { ...p, status: "UNREACHABLE" } : p));
    await telephony.syncPhones(new Date());
    await telephony.syncPhones(new Date());
    expect(await told()).toEqual(["phone_up", "phone_down"]);
    expect(await phone("101")).toMatchObject({ state: "unreachable" });
  });

  it("drop an extension removed from the phone system, and keep the list when it cannot be reached", async () => {
    ami.state.phones = ami.state.phones.filter((p) => p.extension !== "103");
    await telephony.syncPhones(new Date());
    expect(await phone("103")).toBeUndefined();
    await putTelephonySettings(settings({ password: "wrong" }), admin);
    expect(await telephony.syncPhones(new Date())).toMatchObject({ synced: false, error: expect.stringMatching(/refused/) });
    expect((await telephony.telephonyStatus()).error).toMatch(/refused/);
    expect((await db.select().from(s.phones)).length).toBe(3);
  });
});
