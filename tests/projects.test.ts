import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { spreadPhases, withinPhase } from "@/lib/projects";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { db } = await import("@/server/db");
const s = await import("@/server/db/schema");
const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const projects = await import("@/server/services/projects");
const team = await import("@/server/services/team");

let admin: Awaited<ReturnType<typeof asUser>>;
let omar: Awaited<ReturnType<typeof asUser>>;
let faisal: Awaited<ReturnType<typeof asUser>>;
let itAdmin: Awaited<ReturnType<typeof asUser>>;
beforeAll(async () => {
  await seedDemo(NOW);
  [admin, omar, faisal, itAdmin] = await Promise.all(["admin@applus.test", "it@applus.test", "it2@applus.test", "it3@applus.test"].map(asUser));
}, 120_000);

const PHASES = ["Planning", "Procurement", "Implementation", "Testing", "Handover"];
const project = (name: string) => ({ name, description: null, ownerId: null, status: "active" as const, startDate: "2026-12-01", dueDate: "2027-01-19", phases: PHASES });
const task = (more: Record<string, unknown>) => ({
  title: "A task",
  description: null,
  requester: "it_manager" as const,
  requesterName: null,
  priority: "medium" as const,
  confidential: false,
  dueDate: null,
  startDate: null,
  projectId: null,
  phaseId: null,
  assigneeIds: [omar.id],
  ...more,
});

describe("phases", () => {
  it("share out the project's days among them, one after another", () => {
    expect(spreadPhases("2026-12-01", "2026-12-10", 2)).toEqual([
      { startDate: "2026-12-01", endDate: "2026-12-05" },
      { startDate: "2026-12-06", endDate: "2026-12-10" },
    ]);
    expect(spreadPhases(null, "2026-12-10", 2)).toEqual([
      { startDate: null, endDate: null },
      { startDate: null, endDate: null },
    ]);
    expect(withinPhase({ startDate: "2026-12-02", dueDate: "2026-12-05" }, { startDate: "2026-12-01", endDate: "2026-12-05" })).toBe(true);
    expect(withinPhase({ startDate: "2026-11-30", dueDate: "2026-12-05" }, { startDate: "2026-12-01", endDate: "2026-12-05" })).toBe(false);
    expect(withinPhase({ startDate: null, dueDate: "2027-01-01" }, { startDate: null, endDate: null })).toBe(true);
  });
});

describe("projects", () => {
  it("are created and changed by an Admin alone, starting with their phases", async () => {
    await expect(projects.createProject(project("Not mine"), itAdmin)).rejects.toMatchObject({ status: 403 });
    await expect(projects.createProject(project("Not mine"), omar)).rejects.toMatchObject({ status: 403 });
    const p = await projects.createProject(project("Firewall upgrade"), admin);
    const { phases } = await projects.getProject(p.id, admin);
    expect(phases.map((x) => x.name)).toEqual(PHASES);
    expect(phases[0]).toMatchObject({ startDate: "2026-12-01", position: 0 });
    expect(phases.at(-1)).toMatchObject({ endDate: "2027-01-19", position: 4 });
    await expect(projects.createPhase(p.id, { name: "Extra", startDate: null, endDate: null }, itAdmin)).rejects.toMatchObject({ status: 403 });

    // Moved, renamed, removed.
    await projects.movePhase(phases[1].id, "up", admin);
    expect((await projects.getProject(p.id, admin)).phases.map((x) => x.name).slice(0, 2)).toEqual(["Procurement", "Planning"]);
    await projects.updatePhase(phases[4].id, { name: "Go-live", startDate: phases[4].startDate, endDate: phases[4].endDate }, admin);
    expect((await projects.getProject(p.id, admin)).phases.at(-1)!.name).toBe("Go-live");
  });

  it("have Team Management tasks in their phases, dated within them, rolling their progress up", async () => {
    const p = await projects.createProject(project("Wi-Fi refresh"), admin);
    const [planning, procurement] = (await projects.getProject(p.id, admin)).phases;
    // Outside its phase: refused on the date's field.
    await expect(team.createTask(task({ projectId: p.id, phaseId: planning.id, startDate: "2026-11-25", dueDate: "2026-12-05" }), admin)).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ["startDate"], message: "validation.outsidePhase" })],
    });
    await expect(team.createTask(task({ projectId: p.id, phaseId: planning.id, startDate: "2026-12-02", dueDate: "2027-01-10" }), admin)).rejects.toMatchObject({
      issues: [expect.objectContaining({ path: ["dueDate"] })],
    });
    // Another project's phase: refused.
    const other = await projects.createProject(project("Other"), admin);
    await expect(team.createTask(task({ projectId: other.id, phaseId: planning.id }), admin)).rejects.toMatchObject({ issues: [expect.objectContaining({ path: ["phaseId"] })] });

    const survey = await team.createTask(
      task({ title: "Site survey", projectId: p.id, phaseId: planning.id, startDate: planning.startDate, dueDate: planning.endDate, assigneeIds: [omar.id, faisal.id] }),
      admin,
    );
    await team.createTask(task({ title: "Order access points", projectId: p.id, phaseId: procurement.id, startDate: procurement.startDate, dueDate: procurement.endDate }), admin);
    // On Omar's board, with its project and phase.
    const mine = (await team.listTasks(omar)).find((x) => x.id === survey.id)!;
    expect(mine).toMatchObject({ projectName: "Wi-Fi refresh", phaseName: "Planning", startDate: planning.startDate });

    // Done and confirmed: the phase and the project move on.
    await team.actOnTask(survey.id, { action: "done", text: null }, omar);
    await team.actOnTask(survey.id, { action: "confirm", text: null }, admin);
    const detail = await projects.getProject(p.id, admin);
    expect(detail).toMatchObject({ taskCount: 3, doneCount: 1 });
    expect(detail.phases[0]).toMatchObject({ taskCount: 2, doneCount: 1, progress: 50 });
    expect(detail.phases[1]).toMatchObject({ taskCount: 1, doneCount: 0, progress: 0 });

    // A phase removed: its tasks stay in the project, in no phase.
    await projects.deletePhase(procurement.id, admin);
    expect((await projects.getProject(p.id, admin)).tasks.find((x) => x.title === "Order access points")).toMatchObject({ phaseId: null });
    // The project deleted: its tasks go with it.
    await projects.deleteProject(p.id, admin);
    expect(await db.select().from(s.teamTasks).where(eq(s.teamTasks.projectId, p.id))).toEqual([]);
  });

  it("are seen by the Admins and those involved; a confidential task by its member and the Admins", async () => {
    const p = await projects.createProject(project("Data centre move"), admin);
    const [planning] = (await projects.getProject(p.id, admin)).phases;
    // Nobody but the Admins is on it yet.
    expect((await projects.listProjects(omar)).some((x) => x.id === p.id)).toBe(false);
    await expect(projects.getProject(p.id, omar)).rejects.toMatchObject({ status: 404 });

    await team.createTask(task({ title: "Rack plan", projectId: p.id, phaseId: planning.id }), admin);
    await team.createTask(task({ title: "Vendor contracts", projectId: p.id, phaseId: planning.id, confidential: true, assigneeIds: [faisal.id] }), admin);
    // Omar is on it: he sees the project and its timeline, but not Faisal's confidential task.
    expect((await projects.listProjects(omar)).some((x) => x.id === p.id)).toBe(true);
    expect((await projects.getProject(p.id, omar)).tasks.map((x) => x.title)).toEqual(["Rack plan"]);
    expect((await projects.getProject(p.id, faisal)).tasks.map((x) => x.title).sort()).toEqual(["Rack plan", "Vendor contracts"]);
    expect((await projects.getProject(p.id, admin)).tasks).toHaveLength(2);
    // An IT Admin not on it does not see it.
    await expect(projects.getProject(p.id, itAdmin)).rejects.toMatchObject({ status: 404 });
  });
});
