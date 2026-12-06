import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { isWeekend, nextWorkday, workdaysUntil } from "@/lib/dates";
import { evaluationScore, spreadPhases, withinPhase } from "@/lib/projects";
import { projectCreate, projectInput, projectItemInput } from "@/lib/schemas";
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
const project = (name: string, more: Record<string, unknown> = {}) =>
  projectCreate.parse({ name, description: null, ownerId: null, status: "active", startDate: "2026-12-01", dueDate: "2027-01-19", phases: PHASES, ...more });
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

describe("working days", () => {
  it("leave out Friday and Saturday", () => {
    expect(isWeekend("2026-12-04")).toBe(true); // Friday
    expect(isWeekend("2026-12-05")).toBe(true); // Saturday
    expect(isWeekend("2026-12-06")).toBe(false); // Sunday
    expect(nextWorkday("2026-12-03")).toBe("2026-12-06"); // Thursday → Sunday
    expect(workdaysUntil("2026-12-03", "2026-12-03")).toBe(0);
    expect(workdaysUntil("2026-12-03", "2026-12-06")).toBe(1); // due Sunday, seen on Thursday
    expect(workdaysUntil("2026-12-01", "2026-12-10")).toBe(7);
    expect(workdaysUntil("2026-12-06", "2026-12-03")).toBe(-1); // due Thursday, a working day late on Sunday
  });
});

describe("phases", () => {
  it("share out the project's working days among them, one after another, leaving the weekend out", () => {
    // Tuesday 1 to Thursday 10 December: 8 working days, for Friday 4 and Saturday 5 do not count.
    expect(spreadPhases("2026-12-01", "2026-12-10", 2)).toEqual([
      { startDate: "2026-12-01", endDate: "2026-12-06" },
      { startDate: "2026-12-07", endDate: "2026-12-10" },
    ]);
    // No phase starts or ends on a weekend.
    for (const phase of spreadPhases("2026-12-01", "2027-01-19", 5)) {
      expect(isWeekend(phase.startDate!)).toBe(false);
      expect(isWeekend(phase.endDate!)).toBe(false);
    }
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

describe("the project page", () => {
  it("is changed by an Admin or the project's owner; members on it post updates, not decisions", async () => {
    const p = await projects.createProject(project("Endpoint tool evaluation", { type: "evaluation", ownerId: omar.id }), admin);
    const [planning] = (await projects.getProject(p.id, admin)).phases;
    await team.createTask({ ...task({ projectId: p.id, phaseId: planning.id, assigneeIds: [faisal.id] }) }, admin);

    // Omar owns it: he changes what it is, its scope and health, but not who owns it, nor deletes it.
    const edit = projectInput.parse({ name: "Endpoint tool evaluation", status: "active", type: "evaluation", ownerId: omar.id, health: "at_risk", inScope: ["Patch management", "", "Inventory"], outOfScope: ["Mobile devices"] });
    const changed = await projects.updateProject(p.id, edit, omar);
    expect(changed).toMatchObject({ health: "at_risk", inScope: ["Patch management", "Inventory"], outOfScope: ["Mobile devices"] });
    // The form sends a line each, or nothing when left empty.
    expect(projectInput.parse({ name: "X", status: "planned", inScope: "One\n\nTwo", outOfScope: null })).toMatchObject({ inScope: ["One", "Two"], outOfScope: [] });
    await expect(projects.updateProject(p.id, { ...edit, ownerId: faisal.id }, omar)).rejects.toMatchObject({ status: 403 });
    await expect(projects.deleteProject(p.id, omar)).rejects.toMatchObject({ status: 403 });
    expect((await projects.getProject(p.id, omar))).toMatchObject({ mayEdit: true, mayPlan: false });

    // Faisal is on it (a task): he sees it, posts an update, but changes nothing and decides nothing.
    expect((await projects.getProject(p.id, faisal))).toMatchObject({ mayEdit: false, mayPlan: false });
    await expect(projects.updateProject(p.id, edit, faisal)).rejects.toMatchObject({ status: 403 });
    await expect(projects.addItem(p.id, projectItemInput.parse({ kind: "risk", title: "Licence cost" }), faisal)).rejects.toMatchObject({ status: 403 });
    const update = await projects.addUpdate(p.id, { kind: "update", body: "Trial licence received" }, faisal);
    await expect(projects.addUpdate(p.id, { kind: "decision", body: "We buy it" }, faisal)).rejects.toMatchObject({ status: 403 });
    // His own update he takes back; the owner may take back anyone's.
    await projects.deleteUpdate(update.id, faisal);
    const another = await projects.addUpdate(p.id, { kind: "update", body: "Demo booked" }, faisal);
    await projects.deleteUpdate(another.id, omar);
    // Not on it: nothing.
    await expect(projects.addUpdate(p.id, { kind: "update", body: "Hi" }, itAdmin)).rejects.toMatchObject({ status: 404 });
  });

  it("scores an evaluation by its weighted areas and records the recommendation", async () => {
    const p = await projects.createProject(project("Backup tool evaluation", { type: "evaluation" }), admin);
    const add = (title: string, weight: number, score: number | null) => projects.addItem(p.id, projectItemInput.parse({ kind: "criterion", title, detail: `Review ${title}`, weight, score }), admin);
    const patching = await add("Patch management", 3, 4);
    await add("Inventory", 1, 2);
    await add("Reporting", 2, null);
    // (3x4 + 1x2) / (3+1) = 3.5 of 5; 14 of 20 = 70%. Unscored areas do not count.
    expect((await projects.getProject(p.id, admin)).evaluation).toEqual({ outOf5: 3.5, percent: 70, scored: 2, areas: 3 });
    expect(evaluationScore([])).toBeNull();
    await projects.updateItem(patching.id, projectItemInput.parse({ kind: "criterion", title: "Patch management", weight: 3, score: 5 }), admin);
    expect((await projects.getProject(p.id, admin)).evaluation).toMatchObject({ outOf5: 4.3, percent: 85 });
    // Reordered: the second area first.
    const [first, second] = (await projects.getProject(p.id, admin)).criteria;
    await projects.moveItem(second.id, "up", admin);
    expect((await projects.getProject(p.id, admin)).criteria.map((c) => c.id).slice(0, 2)).toEqual([second.id, first.id]);

    await projects.setRecommendation(p.id, { recommendation: "adopt_with_conditions", note: "If the price holds" }, admin);
    const decided = await projects.getProject(p.id, admin);
    expect(decided).toMatchObject({ recommendation: "adopt_with_conditions", recommendationNote: "If the price holds", decidedByName: "Sara Al-Harbi" });
    expect(decided.updates[0]).toMatchObject({ kind: "decision", body: "Recommendation: adopt with conditions. If the price holds" });
    // Listed with its score.
    expect((await projects.listProjects(admin)).find((x) => x.id === p.id)!.evaluation).toMatchObject({ percent: 85 });
  });

  it("keeps lists of deliverables, risks, links and people", async () => {
    const p = await projects.createProject(project("Printer rollout"), admin);
    await projects.addItem(p.id, projectItemInput.parse({ kind: "deliverable", title: "New printers installed", done: true }), admin);
    await projects.addItem(p.id, projectItemInput.parse({ kind: "risk", title: "Late delivery", detail: "Order early", level: "high" }), admin);
    await projects.addItem(p.id, projectItemInput.parse({ kind: "link", title: "Vendor site", url: "https://example.com/" }), admin);
    // A link must be a web address, and only http or https.
    expect(projectItemInput.safeParse({ kind: "link", title: "No address" }).success).toBe(false);
    expect(projectItemInput.safeParse({ kind: "link", title: "Script", url: "javascript:alert(1)" }).success).toBe(false);
    const [someone] = await db.select().from(s.employees).limit(1);
    await projects.addPerson(p.id, { employeeId: someone.id, role: "sponsor" }, admin);
    await projects.addPerson(p.id, { employeeId: someone.id, role: "sponsor" }, admin);
    const detail = await projects.getProject(p.id, admin);
    expect(detail.deliverables).toEqual([expect.objectContaining({ title: "New printers installed", done: true })]);
    expect(detail.risks).toEqual([expect.objectContaining({ title: "Late delivery", level: "high" })]);
    expect(detail.links).toEqual([expect.objectContaining({ url: "https://example.com/" })]);
    expect(detail.people).toEqual([expect.objectContaining({ employeeId: someone.id, role: "sponsor", name: someone.name })]);
    await projects.removePerson(detail.people[0].id, admin);
    expect((await projects.getProject(p.id, admin)).people).toEqual([]);
  });

  it("keeps a project's documents to those who see it, and lets only its editors add them", async () => {
    const { checkAttachmentAccess } = await import("@/server/services/attachments");
    const p = await projects.createProject(project("Docs project", { ownerId: omar.id }), admin);
    await expect(checkAttachmentAccess("project", p.id, omar, "edit")).resolves.toBeUndefined();
    await expect(checkAttachmentAccess("project", p.id, faisal, "view")).rejects.toMatchObject({ status: 404 });
    await expect(checkAttachmentAccess("asset", 1, faisal, "edit")).resolves.toBeUndefined();
  });
});
