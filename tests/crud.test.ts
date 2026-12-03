import { assetSpecs } from "@/lib/asset-specs";
import { projectCreate, projectInput } from "@/lib/schemas";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { changeInput } from "@/lib/schemas";
import { createTestDb } from "./helpers/db";

vi.mock("@/server/db", async () => ({ db: await createTestDb() }));

const { seedDemo } = await import("@/server/seed/demo");
const { asUser, NOW } = await import("./helpers/seeded");
const assets = await import("@/server/services/assets");
const changes = await import("@/server/services/changes");
const finance = await import("@/server/services/finance");
const kb = await import("@/server/services/kb");
const lookupsService = await import("@/server/services/lookups");
const licenses = await import("@/server/services/licenses");
const people = await import("@/server/services/people");
const projects = await import("@/server/services/projects");
const risk = await import("@/server/services/risk");
const { listAudit } = await import("@/server/services/audit-log");

let user: Awaited<ReturnType<typeof asUser>>;
beforeAll(async () => {
  await seedDemo(NOW);
  user = await asUser("it@applus.test");
}, 120_000);

describe("create, read and update for every register", () => {
  it("assets", async () => {
    const input = {
      name: "LT-TEST",
      category: "end_user",
      type: "laptop",
      manufacturer: "dell",
      model: "Latitude 7450",
      serial: "TEST123",
      status: "in_stock" as const,
      location: "jeddah",
      room: "Server room",
      planId: null,
      assignedTo: null,
      purchaseId: null,
      purchaseDate: "2026-09-01",
      purchaseCost: 4500,
      warrantyEnd: "2029-09-01",
      supportStatus: "supported" as const,
      criticality: "low" as const,
      ipAddress: null,
      macAddress: null,
      anydeskId: "123456789",
      os: "Windows 11 Pro",
      specs: { ...assetSpecs.parse(undefined), cpu: "intel_core_i5", ramGb: 16, os: "win11_pro", screenInches: 27 },
      notes: null,
      monitorMethod: "none" as const,
      monitorPort: null,
    };
    const created = await assets.createAsset(input, user);
    // Saved as its type has it, the operating system written out for lists and exports.
    expect(created.os).toBe("Windows 11 Pro");
    expect(created.specs).toMatchObject({ cpu: "intel_core_i5", ramGb: 16 });
    const updated = await assets.updateAsset(created.id, { ...input, notes: "Spare" }, user);
    expect(updated.notes).toBe("Spare");
    expect(updated.anydeskId).toBe("123456789");
    expect((await assets.listAssets()).some((a) => a.name === "LT-TEST")).toBe(true);
    const rel = await assets.createRelationship({ sourceId: created.id, targetId: 1, type: "depends_on" }, user);
    expect((await assets.listRelationships(created.id)).map((r) => r.id)).toEqual([rel.id]);
    await assets.deleteRelationship(rel.id, user);
    expect(await assets.listRelationships(created.id)).toEqual([]);
  });

  it("a value typed in an asset form's dropdown joins its list, once", async () => {
    const xeon = await lookupsService.addLookupValue("processor", "Intel Xeon Silver", user);
    expect(xeon).toMatchObject({ list: "processor", code: "intel_xeon_silver", labelEn: "Intel Xeon Silver", active: true });
    // The same name again, in any case, is the same entry; a seeded one is found too.
    expect((await lookupsService.addLookupValue("processor", "intel xeon silver ", user)).id).toBe(xeon.id);
    expect((await lookupsService.addLookupValue("processor", "Intel Core i5", user)).code).toBe("intel_core_i5");
    expect((await lookupsService.addLookupValue("storage_type", "H.D.D.", user)).code).toBe("hdd");
    // A new name whose code is taken gets a numbered one.
    expect((await lookupsService.addLookupValue("storage_type", "HDD خارجي", user)).code).toBe("hdd_2");
    expect((await lookupsService.listLookups()).filter((l) => l.list === "processor" && l.code.startsWith("intel_xeon_silver"))).toHaveLength(1);
  });

  it("knowledge articles", async () => {
    const input = { title: "Test article", category: "email", issueType: "email", symptoms: "S", cause: null, resolution: "R", status: "draft" as const, reviewDue: null };
    const created = await kb.createArticle(user, input);
    const updated = await kb.updateArticle(user, created.id, { ...input, status: "published" });
    expect(updated.status).toBe("published");
    expect((await kb.getArticle(user, created.id)).authorName).toBe("Omar Haddad");
  });

  it("changes", async () => {
    expect((await changes.listChanges()).length).toBe(12);
    const [first] = await changes.listChanges();
    expect(await changes.getChange(first.id)).toMatchObject({ id: first.id });
    const requested = (await changes.listChanges()).find((c) => c.status === "requested")!;
    const input = changeInput.parse({ ...requested, plannedAt: requested.plannedAt.toISOString(), notes: "Moved to Thursday" });
    const updated = await changes.updateChange(requested.id, input, user);
    expect(updated.notes).toBe("Moved to Thursday");
  });

  it("licences", async () => {
    const input = { product: "Test Suite", vendorId: null, version: "1", type: "subscription" as const, seats: 3, purchaseDate: null, expiryDate: "2027-01-01", cost: 100, owner: "it", reference: null, notes: null };
    const created = await licenses.createLicense(input, user);
    const updated = await licenses.updateLicense(created.id, { ...input, seats: 5 }, user);
    expect(updated.seats).toBe(5);
  });

  it("vendors, contracts and purchases", async () => {
    const vendorInput = { name: "Test Vendor", category: "hardware", contactName: null, email: "sales@vendor.test", phone: null, website: "https://vendor.test", active: true, notes: null };
    const vendor = await finance.createVendor(vendorInput, user);
    expect((await finance.updateVendor(vendor.id, { ...vendorInput, active: false }, user)).active).toBe(false);
    expect((await finance.listVendors()).length).toBe(11);

    const contractInput = { title: "Test contract", vendorId: vendor.id, category: "services", location: null, startDate: "2026-01-01", endDate: "2026-12-31", annualCost: 1200, autoRenew: false, notes: null };
    const contract = await finance.createContract(contractInput, user);
    expect((await finance.updateContract(contract.id, { ...contractInput, autoRenew: true }, user)).autoRenew).toBe(true);
    expect((await finance.listContracts()).find((c) => c.id === contract.id)?.vendorName).toBe("Test Vendor");

    const purchaseInput = { title: "Test purchase", category: "hardware", vendorId: vendor.id, requestedFor: null, quantity: 1, amount: 99, hardware: true, notes: null };
    const purchase = await finance.createPurchase(purchaseInput, user);
    expect((await finance.updatePurchase(purchase.id, { ...purchaseInput, quantity: 2 }, user)).quantity).toBe(2);
    expect((await finance.listPurchases()).find((p) => p.id === purchase.id)?.requestedByName).toBe("Omar Haddad");
    expect((await finance.budgetSummary()).fiscalYear).toBe(Number(new Date().toISOString().slice(0, 4)));

    // Deleted: the purchase and the contract, then the vendor, whose other records stay.
    const other = await finance.createPurchase({ ...purchaseInput, title: "Kept purchase" }, user);
    await finance.deletePurchase(purchase.id, user);
    expect((await finance.listPurchases()).some((p) => p.id === purchase.id)).toBe(false);
    await finance.deleteContract(contract.id, user);
    expect((await finance.listContracts()).some((c) => c.id === contract.id)).toBe(false);
    await finance.deleteVendor(vendor.id, user);
    expect((await finance.listVendors()).some((v) => v.id === vendor.id)).toBe(false);
    expect((await finance.listPurchases()).find((p) => p.id === other.id)).toMatchObject({ vendorId: null });
    await expect(finance.deleteVendor(vendor.id, user)).rejects.toThrow();
  });

  it("projects and their phases", async () => {
    const admin = await asUser("admin@applus.test");
    const input = { name: "CRUD project", description: null, ownerId: null, status: "planned" as const, startDate: null, dueDate: null };
    const project = await projects.createProject(projectCreate.parse(input), admin);
    expect((await projects.updateProject(project.id, projectInput.parse({ ...input, status: "active" }), admin)).status).toBe("active");
    const phase = await projects.createPhase(project.id, { name: "Only phase", startDate: null, endDate: null }, admin);
    await projects.deletePhase(phase.id, admin);
    expect((await projects.getProject(project.id, admin)).phases).toEqual([]);
    expect((await projects.listProjects(admin)).some((p) => p.name === "CRUD project")).toBe(true);
  });

  it("risks and vulnerabilities", async () => {
    const input = { title: "Test risk", category: "cyber", assetId: null, description: "D", controls: null, likelihood: 2, impact: 3, treatment: null, ownerId: null, status: "open" as const, reviewDate: null };
    const created = await risk.createRisk(input, user);
    expect((await risk.updateRisk(created.id, { ...input, likelihood: 5 }, user)).likelihood).toBe(5);
    expect((await risk.listRisks()).length).toBe(13);
    expect((await risk.listVulnerabilities()).length).toBe(15);
  });

  it("employees, joiners and leavers", async () => {
    const input = { name: "Test Person", email: "test.person@applus.test", department: "sales", location: "jeddah", jobTitle: "Account Manager", employeeNumber: "4321", phone: null, mobile: "+966 55 123 4567", active: true };
    const created = await people.createEmployee(input, user);
    expect(created.mobile).toBe("+966 55 123 4567");
    expect((await people.updateEmployee(created.id, { ...input, jobTitle: "Sales Lead" }, user)).jobTitle).toBe("Sales Lead");
    expect((await people.listEmployees()).length).toBe(66);
    expect((await people.listJoiners()).length).toBe(4);
    expect((await people.listLeavers())[0]).toHaveProperty("name");
  });

  it("filters the audit log by date in Riyadh days", async () => {
    const today = await listAudit({ from: "2026-09-29", to: "2026-09-29" });
    expect(today.length).toBeGreaterThan(0);
    expect(await listAudit({ from: "2020-01-01", to: "2020-01-02" })).toEqual([]);
  });
});
