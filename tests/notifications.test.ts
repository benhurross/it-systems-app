import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { projectCreate, projectInput } from "@/lib/schemas";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const bell = await import("@/server/services/notifications");
const tickets = await import("@/server/services/tickets");
const team = await import("@/server/services/team");
const projects = await import("@/server/services/projects");

let admin: Awaited<ReturnType<typeof asUser>>;
let omar: Awaited<ReturnType<typeof asUser>>;
let faisal: Awaited<ReturnType<typeof asUser>>;
let employee: Awaited<ReturnType<typeof asUser>>;
beforeAll(async () => {
  await seedDemo(NOW);
  [admin, omar, faisal, employee] = await Promise.all(["admin@applus.test", "it@applus.test", "it2@applus.test", "employee@applus.test"].map(asUser));
}, 120_000);

const latest = async (userId: string) => (await bell.myNotifications(userId)).list[0];
const ticketInput = {
  type: "incident" as const,
  subject: "Printer jams",
  description: "The second-floor printer jams on every job.",
  issueType: "hardware",
  location: "jeddah",
  priority: "high" as const,
  assetId: null,
};

describe("the bell", () => {
  it("tells IT of a new ticket, the assignee of one given to them, and the requester of IT's reply and fix", async () => {
    const opened = await tickets.createTicket(employee, { ...ticketInput, requesterId: null, assigneeId: null });
    expect(await latest(admin.id)).toMatchObject({ kind: "ticket_new", actorName: employee.name, link: `/tickets/${opened.id}`, readAt: null });
    expect(await latest(admin.id)).toMatchObject({ params: { title: "Printer jams" } });

    await tickets.updateTicket(admin, opened.id, { assigneeId: omar.id });
    expect(await latest(omar.id)).toMatchObject({ kind: "ticket_assigned", actorName: admin.name, link: `/tickets/${opened.id}` });

    await tickets.addComment(omar, opened.id, { body: "On my way with a new drum." });
    expect(await latest(employee.id)).toMatchObject({ kind: "ticket_reply", link: `/requests/${opened.id}` });
    // Not told of one's own comment.
    expect((await latest(omar.id)).kind).toBe("ticket_assigned");

    await tickets.updateTicket(omar, opened.id, { status: "in_progress" });
    await tickets.updateTicket(omar, opened.id, { status: "resolved", resolution: "Drum replaced" });
    expect(await latest(employee.id)).toMatchObject({ kind: "ticket_resolved", actorName: omar.name, link: `/requests/${opened.id}` });
  });

  it("tells a member of a task given to them, and the manager when it is done", async () => {
    const task = await team.createTask(
      { title: "Label the new switches", description: null, requester: "it_manager", requesterName: null, priority: "medium", confidential: false, dueDate: null, startDate: null, projectId: null, phaseId: null, assigneeIds: [faisal.id] },
      admin,
    );
    expect(await latest(faisal.id)).toMatchObject({ kind: "task_assigned", link: `/my-work?task=${task.id}`, params: { title: "Label the new switches" } });
    await team.actOnTask(task.id, { action: "start" }, faisal);
    await team.actOnTask(task.id, { action: "done", text: null }, faisal);
    expect(await latest(admin.id)).toMatchObject({ kind: "task_done", actorName: faisal.name, link: `/team?task=${task.id}` });
  });

  it("tells a new project owner, and those on it of a change of health and of updates", async () => {
    const p = await projects.createProject(
      projectCreate.parse({ name: "Backup overhaul", description: null, ownerId: omar.id, status: "planned", startDate: "2026-12-01", dueDate: "2027-01-19", phases: ["Planning"] }),
      admin,
    );
    expect(await latest(omar.id)).toMatchObject({ kind: "project_owner", link: `/projects/${p.id}`, params: { project: "Backup overhaul" } });

    await projects.updateProject(p.id, projectInput.parse({ name: "Backup overhaul", status: "active", ownerId: omar.id, health: "at_risk" }), admin);
    const changes = (await bell.myNotifications(omar.id)).list.filter((n) => n.kind === "project_changed").map((n) => n.params);
    expect(changes).toEqual(expect.arrayContaining([expect.objectContaining({ field: "status", value: "active" }), expect.objectContaining({ field: "health", value: "at_risk" })]));

    await projects.addUpdate(p.id, { kind: "update", body: "Tapes ordered" }, omar);
    expect(await latest(admin.id)).toMatchObject({ kind: "project_update", actorName: omar.name, params: { project: "Backup overhaul", text: "Tapes ordered" } });
  });

  it("is read one at a time or all at once, each only by its own person, and cleared after 90 days", async () => {
    const before = await bell.myNotifications(omar.id);
    expect(before.unread).toBeGreaterThan(1);
    const one = before.list[0];
    await expect(bell.markRead(faisal.id, one.id)).rejects.toMatchObject({ status: 404 });
    await bell.markRead(omar.id, one.id);
    expect((await bell.myNotifications(omar.id)).unread).toBe(before.unread - 1);
    expect((await bell.markAllRead(omar.id)).read).toBe(before.unread - 1);
    expect((await bell.myNotifications(omar.id)).unread).toBe(0);

    await db.update(s.notifications).set({ createdAt: new Date(Date.now() - 91 * 86_400_000) }).where(eq(s.notifications.id, one.id));
    await bell.pruneNotifications(new Date());
    expect((await bell.myNotifications(omar.id)).list.some((n) => n.id === one.id)).toBe(false);
  });

  it("is not sent to the person who did it, nor to a disabled account", async () => {
    await db.update(s.users).set({ banned: true }).where(eq(s.users.id, faisal.id));
    const before = (await bell.myNotifications(faisal.id)).list.length;
    await bell.notify([faisal.id, admin.id], "task_comment", { actor: admin, link: "/team", params: { title: "X" } });
    expect((await bell.myNotifications(faisal.id)).list.length).toBe(before);
    await db.update(s.users).set({ banned: false }).where(eq(s.users.id, faisal.id));
  });
});
