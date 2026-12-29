import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import type {
  AssetStatus,
  AttachmentEntity,
  AttachmentKind,
  ChangeStatus,
  Criticality,
  DeviceStatus,
  EmailKind,
  IdCardReason,
  IdCardStatus,
  EmailStatus,
  KbStatus,
  KpiLevel,
  KpiPeriod,
  KpiSource,
  KpiUnit,
  LicenseType,
  LookupList,
  ApiTokenScope,
  WorkstationItemState,
  WorkstationResult,
  MonitorMethod,
  Priority,
  NotificationKind,
  PatchBackup,
  PatchPostCheck,
  PatchReboot,
  PatchStatus,
  ProjectHealth,
  ProjectItemKind,
  ProjectPriority,
  ProjectRiskLevel,
  ProjectStatus,
  ProjectType,
  ProjectUpdateKind,
  Recommendation,
  StakeholderRole,
  PurchaseStatus,
  RelationType,
  RiskStatus,
  Severity,
  SupportStatus,
  TicketStatus,
  TicketType,
  VulnStatus,
} from "@/lib/domain";
import type { FontChoice } from "@/lib/id-card";
import type { ItFormKind } from "@/lib/it-forms";
import type { AssetSpecs } from "@/lib/asset-specs";
import type { KpiFilter } from "@/lib/kpi-register";
import type { LayerRole } from "@/lib/svg-plan";
import type { PlanKind, Requester, TaskEventKind, TaskPriority, TaskStatus as TeamTaskStatus } from "@/lib/team";
import type { PageFingerprint, SiteFinding, SiteSeverity } from "@/lib/site-watch";
import type { ToolAccessState, ToolKey } from "@/lib/tools";

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const money = () => numeric({ precision: 14, scale: 2, mode: "number" });
const day = () => date({ mode: "string" });

// ---------------------------------------------------------------- system

export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
});

/** Admin-editable reference lists, labelled in both languages. Records store the code. */
export const lookups = pgTable(
  "lookups",
  {
    id: id(),
    list: text().$type<LookupList>().notNull(),
    code: text().notNull(),
    labelEn: text().notNull(),
    labelAr: text().notNull(),
    sortOrder: integer().notNull().default(0),
    active: boolean().notNull().default(true),
  },
  (t) => [unique().on(t.list, t.code)],
);

/** Append-only record of every change. No endpoint updates or deletes it. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    userId: text(),
    userName: text().notNull(),
    action: text().notNull(),
    entity: text().notNull(),
    entityId: text(),
    summary: text().notNull(),
  },
  // By record: a ticket's (or asset's) history is read each time it is opened.
  (t) => [index().on(t.at), index().on(t.entity, t.entityId)],
);

// ---------------------------------------------------------------- people and accounts

/** The company directory: requesters, asset holders, joiners and leavers. Not everyone signs in. */
export const employees = pgTable("employees", {
  id: id(),
  name: text().notNull(),
  email: text().notNull().unique(),
  department: text().notNull(),
  location: text().notNull(),
  jobTitle: text().notNull(),
  /** The company ID number printed on the ID card. Not unique: old lists hold duplicates to correct. */
  employeeNumber: text(),
  phone: text(),
  /** Their mobile number, as written (+966 5x xxx xxxx). */
  mobile: text(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Better Auth tables (email and password, admin plugin). Field names follow Better Auth's models.
export const users = pgTable("users", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  role: text().notNull().default("employee"),
  banned: boolean().default(false),
  banReason: text(),
  banExpires: timestamp({ withTimezone: true }),
  employeeId: integer().references(() => employees.id, { onDelete: "set null" }),
  /** Their own photo for the name badge, in the uploads folder; `image` is its address. */
  photoKey: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable("sessions", {
  id: text().primaryKey(),
  token: text().notNull().unique(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  ipAddress: text(),
  userAgent: text(),
  impersonatedBy: text(),
  userId: text()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** The last time the person did something here (not a page refreshing itself): for signing out when idle. */
  lastActiveAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.userId)]);

export const accounts = pgTable("accounts", {
  id: text().primaryKey(),
  accountId: text().notNull(),
  providerId: text().notNull(),
  userId: text()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text(),
  refreshToken: text(),
  idToken: text(),
  accessTokenExpiresAt: timestamp({ withTimezone: true }),
  refreshTokenExpiresAt: timestamp({ withTimezone: true }),
  scope: text(),
  password: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.userId)]);

export const verifications = pgTable("verifications", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const joiners = pgTable("joiners", {
  id: id(),
  name: text().notNull(),
  email: text().notNull(),
  department: text().notNull(),
  location: text().notNull(),
  jobTitle: text().notNull(),
  employeeNumber: text(),
  /** Carried to their directory entry when onboarding completes. */
  phone: text(),
  mobile: text(),
  startDate: day().notNull(),
  tasks: jsonb().$type<Record<string, boolean>>().notNull().default({}),
  employeeId: integer().references(() => employees.id, { onDelete: "set null" }),
  completedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const leavers = pgTable("leavers", {
  id: id(),
  employeeId: integer()
    .notNull()
    .references(() => employees.id),
  resignationDate: day().notNull(),
  forwardTo: text(),
  tasks: jsonb().$type<Record<string, boolean>>().notNull().default({}),
  notes: text(),
  completedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- assets and CMDB

export const assets = pgTable(
  "assets",
  {
    id: id(),
    name: text().notNull(),
    category: text().notNull(),
    type: text().notNull(),
    manufacturer: text(),
    model: text(),
    serial: text(),
    status: text().$type<AssetStatus>().notNull().default("in_stock"),
    location: text().notNull(),
    /** The room or area it is in ("Server room"), as the floor plans name them; "" when not said. */
    room: text().notNull().default(""),
    /** The floor plan that room is on, when it was picked from one: where the asset shows on the map. */
    planId: integer().references(() => floorPlans.id, { onDelete: "set null" }),
    /** Where on that plan it was put by hand (fractions of the plan from its top left); null: in its room. */
    planX: real(),
    planY: real(),
    assignedTo: integer().references(() => employees.id, { onDelete: "set null" }),
    purchaseId: integer().references(() => purchases.id, { onDelete: "set null" }),
    purchaseDate: day(),
    purchaseCost: money(),
    warrantyEnd: day(),
    supportStatus: text().$type<SupportStatus>().notNull().default("supported"),
    criticality: text().$type<Criticality>().notNull().default("medium"),
    ipAddress: text(),
    macAddress: text(),
    /** For remote support with the AnyDesk app. */
    anydeskId: text(),
    os: text(),
    /** When IT confirmed it cannot be repaired, and why: only then is it due for replacement. */
    beyondRepairAt: timestamp({ withTimezone: true }),
    beyondRepairReason: text(),
    beyondRepairBy: text(),
    /** Processor, memory, drives, ports, operating system, screen: what the asset's type has (lib/asset-specs). */
    specs: jsonb().$type<AssetSpecs>().notNull().default({} as AssetSpecs),
    notes: text(),
    monitorMethod: text().$type<MonitorMethod>().notNull().default("none"),
    monitorPort: integer(),
    monitorStatus: text().$type<DeviceStatus>().notNull().default("unknown"),
    monitorLatencyMs: integer(),
    monitorFailures: smallint().notNull().default(0),
    monitorCheckedAt: timestamp({ withTimezone: true }),
    /** When a tag for it was last printed, to see which assets are still to be tagged. */
    tagPrintedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.assignedTo), index().on(t.category)],
);

export const assetMovements = pgTable("asset_movements", {
  id: id(),
  assetId: integer()
    .notNull()
    .references(() => assets.id, { onDelete: "cascade" }),
  fromLocation: text(),
  toLocation: text().notNull(),
  fromRoom: text().notNull().default(""),
  toRoom: text().notNull().default(""),
  fromEmployeeId: integer().references(() => employees.id, { onDelete: "set null" }),
  toEmployeeId: integer().references(() => employees.id, { onDelete: "set null" }),
  reason: text().notNull(),
  movedBy: text().notNull(),
  movedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const relationships = pgTable(
  "relationships",
  {
    id: id(),
    sourceId: integer()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    targetId: integer()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    type: text().$type<RelationType>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.sourceId, t.targetId, t.type)],
);

// ---------------------------------------------------------------- service desk

export const tickets = pgTable(
  "tickets",
  {
    id: id(),
    type: text().$type<TicketType>().notNull(),
    status: text().$type<TicketStatus>().notNull().default("open"),
    priority: text().$type<Priority>().notNull().default("medium"),
    issueType: text().notNull(),
    location: text().notNull(),
    /** How the request reached IT (the "channel" list); null when nobody recorded it. */
    channel: text(),
    subject: text().notNull(),
    description: text().notNull(),
    requesterId: integer()
      .notNull()
      .references(() => employees.id),
    assigneeId: text().references(() => users.id, { onDelete: "set null" }),
    assetId: integer().references(() => assets.id, { onDelete: "set null" }),
    dueAt: timestamp({ withTimezone: true }).notNull(),
    resolvedAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    resolution: text(),
    satisfaction: smallint(),
    reopenCount: smallint().notNull().default(0),
    createdBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.status), index().on(t.requesterId), index().on(t.createdAt), index().on(t.assigneeId)],
);

export const ticketComments = pgTable("ticket_comments", {
  id: id(),
  ticketId: integer()
    .notNull()
    .references(() => tickets.id, { onDelete: "cascade" }),
  authorId: text().references(() => users.id, { onDelete: "set null" }),
  authorName: text().notNull(),
  body: text().notNull(),
  createdAt: createdAt(),
}, (t) => [index().on(t.ticketId)]);

export const kbArticles = pgTable("kb_articles", {
  id: id(),
  title: text().notNull(),
  category: text().notNull(),
  issueType: text(),
  symptoms: text().notNull(),
  cause: text(),
  resolution: text().notNull(),
  status: text().$type<KbStatus>().notNull().default("draft"),
  reviewDue: day(),
  authorId: text().references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const changes = pgTable("changes", {
  id: id(),
  title: text().notNull(),
  assetId: integer().references(() => assets.id, { onDelete: "set null" }),
  description: text().notNull(),
  reason: text().notNull(),
  risk: text().$type<"low" | "medium" | "high">().notNull(),
  rollbackPlan: text().notNull(),
  plannedAt: timestamp({ withTimezone: true }).notNull(),
  status: text().$type<ChangeStatus>().notNull().default("requested"),
  result: text().$type<"successful" | "rolled_back" | "failed">(),
  vendor: text(),
  ticketId: integer().references(() => tickets.id, { onDelete: "set null" }),
  requestedBy: text().references(() => users.id, { onDelete: "set null" }),
  approvedBy: text().references(() => users.id, { onDelete: "set null" }),
  implementedAt: timestamp({ withTimezone: true }),
  notes: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- software and finance

export const vendors = pgTable("vendors", {
  id: id(),
  name: text().notNull(),
  category: text().notNull(),
  contactName: text(),
  email: text(),
  phone: text(),
  website: text(),
  active: boolean().notNull().default(true),
  notes: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const licenses = pgTable("licenses", {
  id: id(),
  product: text().notNull(),
  vendorId: integer().references(() => vendors.id, { onDelete: "set null" }),
  version: text(),
  type: text().$type<LicenseType>().notNull(),
  seats: integer().notNull(),
  purchaseDate: day(),
  expiryDate: day(),
  cost: money(),
  owner: text(),
  /** A reference to where the key is kept, never the key itself. */
  reference: text(),
  notes: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const licenseInstalls = pgTable(
  "license_installs",
  {
    id: id(),
    licenseId: integer()
      .notNull()
      .references(() => licenses.id, { onDelete: "cascade" }),
    assetId: integer()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.licenseId, t.assetId)],
);

export const contracts = pgTable("contracts", {
  id: id(),
  title: text().notNull(),
  vendorId: integer().references(() => vendors.id, { onDelete: "set null" }),
  category: text().notNull(),
  location: text(),
  startDate: day().notNull(),
  endDate: day().notNull(),
  annualCost: money().notNull(),
  autoRenew: boolean().notNull().default(false),
  notes: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const purchases = pgTable("purchases", {
  id: id(),
  title: text().notNull(),
  category: text().notNull(),
  vendorId: integer().references(() => vendors.id, { onDelete: "set null" }),
  requestedFor: integer().references(() => employees.id, { onDelete: "set null" }),
  quantity: integer().notNull().default(1),
  amount: money().notNull(),
  status: text().$type<PurchaseStatus>().notNull().default("requested"),
  hardware: boolean().notNull().default(false),
  requestedBy: text().references(() => users.id, { onDelete: "set null" }),
  approvedBy: text().references(() => users.id, { onDelete: "set null" }),
  decidedAt: timestamp({ withTimezone: true }),
  orderedAt: timestamp({ withTimezone: true }),
  receivedAt: timestamp({ withTimezone: true }),
  notes: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const budgets = pgTable(
  "budgets",
  {
    id: id(),
    fiscalYear: integer().notNull(),
    category: text().notNull(),
    amount: money().notNull(),
  },
  (t) => [unique().on(t.fiscalYear, t.category)],
);

// ---------------------------------------------------------------- projects

export const projects = pgTable("projects", {
  id: id(),
  name: text().notNull(),
  /** Its purpose: why it is done. */
  description: text(),
  ownerId: text().references(() => users.id, { onDelete: "set null" }),
  status: text().$type<ProjectStatus>().notNull().default("planned"),
  type: text().$type<ProjectType>().notNull().default("implementation"),
  priority: text().$type<ProjectPriority>().notNull().default("medium"),
  health: text().$type<ProjectHealth>().notNull().default("on_track"),
  startDate: day(),
  dueDate: day(),
  /** What it covers, and what it leaves out: a line each. */
  inScope: jsonb().$type<string[]>().notNull().default([]),
  outOfScope: jsonb().$type<string[]>().notNull().default([]),
  budgetPlanned: money(),
  budgetSpent: money(),
  /** An evaluation's outcome, why, and who decided when. */
  recommendation: text().$type<Recommendation>(),
  recommendationNote: text(),
  decidedByName: text(),
  decidedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * A project's lists, each in its own order: the areas an evaluation scores (weighted 1-5, scored
 * 1-5), what is to be delivered (ticked when it is), what may go wrong (a level, and closed when no
 * longer a worry), and links to read more.
 */
export const projectItems = pgTable(
  "project_items",
  {
    id: id(),
    projectId: integer()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text().$type<ProjectItemKind>().notNull(),
    position: smallint().notNull().default(0),
    /** The area, the deliverable, the risk, or the link's label. */
    title: text().notNull(),
    /** What to review; what it is; how it is handled. */
    detail: text(),
    weight: smallint(),
    score: smallint(),
    notes: text(),
    url: text(),
    level: text().$type<ProjectRiskLevel>(),
    done: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.projectId, t.kind)],
);

/** People a project matters to: its sponsor, who asked for it, and who is kept informed. */
export const projectPeople = pgTable(
  "project_people",
  {
    id: id(),
    projectId: integer()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    employeeId: integer()
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    role: text().$type<StakeholderRole>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.projectId), unique().on(t.projectId, t.employeeId, t.role)],
);

/** What happened on a project, in a line or two: an update anyone on it may post, a decision its owner or an Admin records. */
export const projectUpdates = pgTable(
  "project_updates",
  {
    id: id(),
    projectId: integer()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text().$type<ProjectUpdateKind>().notNull().default("update"),
    body: text().notNull(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    userName: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.projectId, t.createdAt)],
);

/**
 * A project's phases, in order (Planning, Procurement, …), each with the days it runs. Its tasks are
 * Team Management tasks, dated within it; a phase is finished when all its tasks are confirmed.
 */
export const projectPhases = pgTable(
  "project_phases",
  {
    id: id(),
    projectId: integer()
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text().notNull(),
    position: smallint().notNull().default(0),
    startDate: day(),
    endDate: day(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.projectId)],
);

// ---------------------------------------------------------------- risk and security

export const risks = pgTable("risks", {
  id: id(),
  title: text().notNull(),
  category: text().notNull(),
  assetId: integer().references(() => assets.id, { onDelete: "set null" }),
  description: text().notNull(),
  controls: text(),
  likelihood: smallint().notNull(),
  impact: smallint().notNull(),
  treatment: text(),
  ownerId: text().references(() => users.id, { onDelete: "set null" }),
  status: text().$type<RiskStatus>().notNull().default("open"),
  reviewDate: day(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const vulnerabilities = pgTable("vulnerabilities", {
  id: id(),
  title: text().notNull(),
  severity: text().$type<Severity>().notNull(),
  assetId: integer().references(() => assets.id, { onDelete: "set null" }),
  description: text(),
  detectedOn: day().notNull(),
  detectionMethod: text(),
  status: text().$type<VulnStatus>().notNull().default("open"),
  deadline: day().notNull(),
  resolvedOn: day(),
  resolution: text(),
  ownerId: text().references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------- monitoring and discovery

export const monitorChecks = pgTable(
  "monitor_checks",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    assetId: integer()
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    checkedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    up: boolean().notNull(),
    latencyMs: integer(),
  },
  // By time too: the network page and the dashboard read the last day of every device's checks.
  (t) => [index().on(t.assetId, t.checkedAt), index().on(t.checkedAt)],
);

export const alerts = pgTable("alerts", {
  id: id(),
  assetId: integer()
    .notNull()
    .references(() => assets.id, { onDelete: "cascade" }),
  kind: text().$type<"down" | "degraded">().notNull(),
  status: text().$type<"open" | "acknowledged" | "resolved">().notNull().default("open"),
  openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  acknowledgedBy: text().references(() => users.id, { onDelete: "set null" }),
  acknowledgedAt: timestamp({ withTimezone: true }),
  resolvedAt: timestamp({ withTimezone: true }),
  ticketId: integer().references(() => tickets.id, { onDelete: "set null" }),
});

export const discoveryRuns = pgTable("discovery_runs", {
  id: id(),
  cidr: text().notNull(),
  status: text().$type<"running" | "done" | "failed">().notNull().default("running"),
  total: integer().notNull(),
  scanned: integer().notNull().default(0),
  error: text(),
  startedBy: text().references(() => users.id, { onDelete: "set null" }),
  startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp({ withTimezone: true }),
});

export const discoveryHosts = pgTable("discovery_hosts", {
  id: id(),
  runId: integer()
    .notNull()
    .references(() => discoveryRuns.id, { onDelete: "cascade" }),
  ip: text().notNull(),
  hostname: text(),
  mac: text(),
  openPorts: integer().array().notNull().default([]),
  latencyMs: integer(),
});

export const dailyChecks = pgTable(
  "daily_checks",
  {
    id: id(),
    date: day().notNull(),
    item: text().notNull(),
    done: boolean().notNull().default(false),
    note: text(),
    checkedBy: text().references(() => users.id, { onDelete: "set null" }),
    checkedByName: text(),
    checkedAt: timestamp({ withTimezone: true }),
  },
  (t) => [unique().on(t.date, t.item)],
);

// ---------------------------------------------------------------- workstation checks

/** One checklist item as it was found, its wording kept as it stood on the day. */
export type WorkstationItem = { code: string; labelEn: string; labelAr: string; state: WorkstationItemState; note: string };

/**
 * IT's check of a desk against the IT standard. The employee sees it once, at their next Windows
 * sign-in (or in the app), until they say they have read it. `readCodeHash` is the hash of the code
 * sent with the message last shown: only whoever was shown it can mark it read.
 */
export const workstationChecks = pgTable(
  "workstation_checks",
  {
    id: id(),
    assetId: integer().references(() => assets.id, { onDelete: "set null" }),
    /** The computer's name, as Windows gives it: messages for people the app cannot match go by it. */
    computerName: text().notNull(),
    employeeId: integer().references(() => employees.id, { onDelete: "set null" }),
    employeeName: text(),
    result: text().$type<WorkstationResult>().notNull(),
    items: jsonb().$type<WorkstationItem[]>().notNull(),
    message: text().notNull().default(""),
    checkedBy: text().references(() => users.id, { onDelete: "set null" }),
    checkedByName: text().notNull(),
    checkedAt: createdAt(),
    readCodeHash: text(),
    readAt: timestamp({ withTimezone: true }),
    /** Who said they read it: the Windows account, or the app's user. */
    readBy: text(),
    /** Where: the computer's name, or "app". */
    readOn: text(),
  },
  (t) => [index().on(t.employeeId), index().on(t.computerName), index().on(t.assetId)],
);

// ---------------------------------------------------------------- devices seen at sign-in

/**
 * The latest a Windows PC said of itself when someone signed in to it (the sign-in script): its
 * name, serial number and MAC, the address it came from, and who signed in. One row per PC, kept
 * by `deviceKey` (its serial, else its MAC, else its name), overwritten each time: no history.
 * `assetId` is the inventory record it matched, by serial, then MAC, then name.
 */
export const deviceSightings = pgTable(
  "device_sightings",
  {
    id: id(),
    deviceKey: text().notNull().unique(),
    computerName: text().notNull(),
    serial: text(),
    mac: text(),
    ip: text(),
    account: text().notNull().default(""),
    assetId: integer().references(() => assets.id, { onDelete: "set null" }),
    matchedBy: text().$type<"serial" | "mac" | "name">(),
    firstSeenAt: createdAt(),
    seenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.assetId)],
);

// ---------------------------------------------------------------- IT forms

/**
 * One of IT's paper forms as filled in the app (incident/repair, IT & ERP request, credentials,
 * scheduled maintenance), kept to print again. `data` is the form's fields, checked by its schema
 * in lib/it-forms; `employeeName` is who it is about, as the form names them.
 */
export const itForms = pgTable(
  "it_forms",
  {
    id: id(),
    kind: text().$type<ItFormKind>().notNull(),
    employeeId: integer().references(() => employees.id, { onDelete: "set null" }),
    employeeName: text().notNull().default(""),
    assetId: integer().references(() => assets.id, { onDelete: "set null" }),
    data: jsonb().$type<Record<string, unknown>>().notNull(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    createdByName: text().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.employeeId), index().on(t.kind)],
);

// ---------------------------------------------------------------- floor plans

/**
 * A floor's plan: the drawing (a PDF under UPLOADS_DIR, at `storageKey`) and its network outlets.
 * `switches` says which asset each switch number on the plan is (S4 is the core switch, say).
 */
export type PlanRoom = { text: string; x: number; y: number };

export const floorPlans = pgTable("floor_plans", {
  id: id(),
  name: text().notNull(),
  fileName: text().notNull(),
  size: integer().notNull(),
  storageKey: text().notNull().unique(),
  /** The page's size in points, and the size an outlet's mark is drawn at. */
  pageWidth: real().notNull(),
  pageHeight: real().notNull(),
  markWidth: real().notNull().default(10),
  markHeight: real().notNull().default(9),
  switches: jsonb().$type<Record<string, number>>().notNull().default({}),
  /** What the drawing is: a PDF, or an SVG shown in 3D. */
  format: text().$type<"pdf" | "svg">().notNull().default("pdf"),
  /** Where the server room's rack stands, in fractions of the plan; null until placed. */
  rack: jsonb().$type<{ x: number; y: number } | null>(),
  /** How each layer of an SVG is shown, where chosen: raised as walls, as glass, or flat. */
  layers: jsonb().$type<Record<string, LayerRole>>().notNull().default({}),
  /** The room names an SVG drawing has, where they stand (fractions of the plan); null until read. */
  rooms: jsonb().$type<PlanRoom[] | null>(),
  updatedByName: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * A room IT added to the list by hand: on a floor plan (though not drawn on it), or on none. The
 * drawings' own room names are kept on their plans; these are the rest.
 */
export const extraRooms = pgTable("extra_rooms", {
  id: id(),
  name: text().notNull(),
  planId: integer().references(() => floorPlans.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

/**
 * A wall point: where it is on the plan (fractions of the page from its top left), the patch panel
 * port it is wired to and the switch port that is patched to, and what is plugged into it.
 */
export const networkOutlets = pgTable(
  "network_outlets",
  {
    id: id(),
    planId: integer()
      .notNull()
      .references(() => floorPlans.id, { onDelete: "cascade" }),
    panel: smallint(),
    panelPort: smallint(),
    switchNo: smallint(),
    switchPort: smallint(),
    x: real().notNull(),
    y: real().notNull(),
    room: text().notNull().default(""),
    assetId: integer().references(() => assets.id, { onDelete: "set null" }),
    note: text().notNull().default(""),
    /** The labels as the drawing had them, when they were tidied to be read. */
    written: text().notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.planId), index().on(t.assetId)],
);

// ---------------------------------------------------------------- KPIs

/** Quarterly figures entered by hand; the other KPIs are computed from tickets. */
export const kpiActuals = pgTable(
  "kpi_actuals",
  {
    id: id(),
    year: integer().notNull(),
    quarter: smallint().notNull(),
    kpi: text().notNull(),
    value: numeric({ precision: 10, scale: 2, mode: "number" }).notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.year, t.quarter, t.kpi)],
);

/**
 * The KPI register: each KPI, whose it is, what it measures and where its figure comes from.
 * Baselines, targets and weights are set for each year in `kpiYears`; figures in `kpiFigures`.
 */
export const kpis = pgTable("kpis", {
  id: id(),
  /** The register's own ID for it, as 2-DM-IT-01. */
  code: text().notNull().unique(),
  name: text().notNull(),
  /** Its name in Arabic, when given; the English one is shown otherwise. */
  nameAr: text().notNull().default(""),
  level: text().$type<KpiLevel>().notNull().default("department"),
  department: text().notNull().default("IT"),
  /** Who it applies to, as the register says: IT Manager, Cyber Security Officer. */
  role: text().notNull().default(""),
  /** The account it belongs to, for "My KPIs". */
  ownerId: text().references(() => users.id, { onDelete: "set null" }),
  definition: text().notNull().default(""),
  formula: text().notNull().default(""),
  higherIsBetter: boolean().notNull().default(true),
  /** As the register words it: Monthly, Monthly / Quarterly. */
  frequency: text().notNull().default(""),
  period: text().$type<KpiPeriod>().notNull().default("month"),
  unit: text().$type<KpiUnit>().notNull().default("percent"),
  /** Whether the target is for each month or quarter, or for the year's total (training hours). */
  targetFor: text().$type<"period" | "year">().notNull().default("period"),
  source: text().$type<KpiSource>().notNull().default("manual"),
  /** For figures from tickets: which tickets count. */
  filter: jsonb().$type<KpiFilter>().notNull().default({}),
  dataSource: text().notNull().default(""),
  reviewer: text().notNull().default(""),
  redFlag: text().notNull().default(""),
  notes: text().notNull().default(""),
  sortOrder: integer().notNull().default(0),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A KPI's baseline, target and weight for one year; a year without them takes the latest before it. */
export const kpiYears = pgTable(
  "kpi_years",
  {
    id: id(),
    kpiId: integer()
      .notNull()
      .references(() => kpis.id, { onDelete: "cascade" }),
    year: integer().notNull(),
    baseline: numeric({ precision: 12, scale: 4, mode: "number" }),
    /** Why there is no baseline yet, as "To be established after implementation". */
    baselineNote: text().notNull().default(""),
    target: numeric({ precision: 12, scale: 4, mode: "number" }).notNull(),
    /** Its share of its owner's score, in percent. */
    weight: numeric({ precision: 6, scale: 2, mode: "number" }),
  },
  (t) => [unique().on(t.kpiId, t.year)],
);

/**
 * A KPI's figure for a month (1 to 12) or a quarter (1 to 4): counted (48 of 50) or a value. A figure
 * entered for a KPI worked out from tickets stands in its place; a note alone explains the one worked out.
 */
export const kpiFigures = pgTable(
  "kpi_figures",
  {
    id: id(),
    kpiId: integer()
      .notNull()
      .references(() => kpis.id, { onDelete: "cascade" }),
    year: integer().notNull(),
    period: smallint().notNull(),
    numerator: numeric({ precision: 14, scale: 4, mode: "number" }),
    denominator: numeric({ precision: 14, scale: 4, mode: "number" }),
    value: numeric({ precision: 14, scale: 4, mode: "number" }),
    note: text().notNull().default(""),
    updatedBy: text(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.kpiId, t.year, t.period)],
);

/** Keys for other systems to read the KPIs (the board's dashboard): kept as a hash, shown once. */
export const apiTokens = pgTable("api_tokens", {
  id: id(),
  name: text().notNull(),
  /** SHA-256 of the key; the first characters are kept to tell keys apart. */
  hash: text().notNull().unique(),
  prefix: text().notNull(),
  /** What it reaches: the KPIs, or only the workstation messages shown at Windows sign-in. */
  scope: text().$type<ApiTokenScope>().notNull().default("kpis"),
  createdBy: text(),
  createdAt: createdAt(),
  lastUsedAt: timestamp({ withTimezone: true }),
  revokedAt: timestamp({ withTimezone: true }),
});

// ---------------------------------------------------------------- email

/** Every email the app sends, kept as an outbox: what went, to whom, and whether it arrived at the mail server. */
export const emails = pgTable(
  "emails",
  {
    id: id(),
    kind: text().$type<EmailKind>().notNull(),
    recipient: text().notNull(),
    subject: text().notNull(),
    html: text().notNull(),
    text: text().notNull(),
    status: text().$type<EmailStatus>().notNull().default("pending"),
    attempts: smallint().notNull().default(0),
    error: text(),
    ticketId: integer().references(() => tickets.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    lastAttemptAt: timestamp({ withTimezone: true }),
    sentAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.status), index().on(t.createdAt), index().on(t.ticketId)],
);

/**
 * A link in an email that acts without signing in. Only a hash of its token is stored, so the
 * table cannot be used to forge one. Each works once, for one person and one ticket, until it expires.
 */
export const emailLinks = pgTable("email_links", {
  id: id(),
  tokenHash: text().notNull().unique(),
  kind: text().$type<"resolution">().notNull(),
  ticketId: integer()
    .notNull()
    .references(() => tickets.id, { onDelete: "cascade" }),
  employeeId: integer()
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  usedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index().on(t.ticketId)]);

// ---------------------------------------------------------------- files

/**
 * A document attached to an asset, purchase or contract. The file itself is on disk under
 * UPLOADS_DIR, at `storageKey`, a random name; the name shown is the one it was uploaded with.
 */
export const attachments = pgTable(
  "attachments",
  {
    id: id(),
    entity: text().$type<AttachmentEntity>().notNull(),
    entityId: integer().notNull(),
    kind: text().$type<AttachmentKind>().notNull(),
    name: text().notNull(),
    contentType: text().notNull(),
    size: integer().notNull(),
    storageKey: text().notNull().unique(),
    uploadedBy: text().references(() => users.id, { onDelete: "set null" }),
    uploadedByName: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.entity, t.entityId)],
);

// ---------------------------------------------------------------- ID cards

/**
 * An ID card to print, for an employee or a joiner not yet in the directory. The text is a copy
 * of their details that IT may adjust for the card (a shorter name, say) without changing the
 * record. The cropped photo is a file under UPLOADS_DIR.
 */
export const idCards = pgTable(
  "id_cards",
  {
    id: id(),
    employeeId: integer().references(() => employees.id, { onDelete: "cascade" }),
    joinerId: integer().references(() => joiners.id, { onDelete: "cascade" }),
    ticketId: integer().references(() => tickets.id, { onDelete: "set null" }),
    reason: text().$type<IdCardReason>().notNull(),
    note: text(),
    photoKey: text(),
    name: text().notNull(),
    designation: text().notNull(),
    number: text(),
    nameFont: text().$type<FontChoice>().notNull().default("auto"),
    nameSize: real(),
    designationFont: text().$type<FontChoice>().notNull().default("auto"),
    designationSize: real(),
    status: text().$type<IdCardStatus>().notNull().default("requested"),
    printedAt: timestamp({ withTimezone: true }),
    printedBy: text(),
    /** Set by IT for a card nobody asked for. A requested card is handed over when its request closes. */
    handedOverAt: timestamp({ withTimezone: true }),
    handedOverBy: text(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.employeeId), index().on(t.joinerId), index().on(t.ticketId)],
);

// ---------------------------------------------------------------- tools

/**
 * A person's own exception for a tool: allowed or blocked whatever the tool's setting, or asked
 * for (with the ticket the request opened). One row per person and tool.
 */
export const toolAccess = pgTable(
  "tool_access",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tool: text().$type<ToolKey>().notNull(),
    state: text().$type<ToolAccessState>().notNull(),
    ticketId: integer().references(() => tickets.id, { onDelete: "set null" }),
    decidedBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.userId, t.tool)],
);

/** Each time a tool produced a file: who and when, never what. For counts in Settings. */
export const toolUses = pgTable(
  "tool_uses",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    tool: text().$type<ToolKey>().notNull(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.tool, t.at)],
);

// ---------------------------------------------------------------- team management

/**
 * A task the IT manager gives a member of the team, from himself or on an executive's behalf. Seen
 * by the Admins and the member it is for; a confidential one by them alone, as any other.
 */
export const teamTasks = pgTable(
  "team_tasks",
  {
    id: id(),
    title: text().notNull(),
    description: text(),
    assigneeId: text().references(() => users.id, { onDelete: "set null" }),
    createdById: text().references(() => users.id, { onDelete: "set null" }),
    createdByName: text().notNull(),
    requester: text().$type<Requester>().notNull().default("it_manager"),
    requesterName: text(),
    priority: text().$type<TaskPriority>().notNull().default("medium"),
    dueDate: day(),
    status: text().$type<TeamTaskStatus>().notNull().default("todo"),
    progress: smallint().notNull().default(0),
    confidential: boolean().notNull().default(false),
    /** Copies of one task given to several members share this; null for a task given to one. */
    groupId: text(),
    /** A project's task: the project and phase it is in, and the day it starts (it is due on dueDate). */
    projectId: integer().references(() => projects.id, { onDelete: "cascade" }),
    phaseId: integer().references(() => projectPhases.id, { onDelete: "set null" }),
    startDate: day(),
    startedAt: timestamp({ withTimezone: true }),
    doneAt: timestamp({ withTimezone: true }),
    confirmedAt: timestamp({ withTimezone: true }),
    confirmedByName: text(),
    /** The Riyadh day its due or overdue reminder last went, so it goes once a day. */
    remindedOn: day(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.assigneeId), index().on(t.status), index().on(t.groupId), index().on(t.projectId), index().on(t.phaseId)],
);

/** A task's timeline: what was done to it, by whom; a note is the manager's alone. */
export const teamTaskEvents = pgTable(
  "team_task_events",
  {
    id: id(),
    taskId: integer()
      .notNull()
      .references(() => teamTasks.id, { onDelete: "cascade" }),
    kind: text().$type<TaskEventKind>().notNull(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    userName: text().notNull(),
    text: text(),
    progress: smallint(),
    /** For a move or a change: from and to, as words the page translates. */
    detail: text(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.taskId)],
);

/** A member's own plan: work they mean to do, or days they are busy or away (an exam, leave). */
export const teamPlans = pgTable(
  "team_plans",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text().$type<PlanKind>().notNull().default("work"),
    title: text().notNull(),
    note: text(),
    startDate: day().notNull(),
    endDate: day().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId), index().on(t.startDate)],
);

/**
 * What happened that a person should know of, shown under the bell in the top bar: a ticket given
 * to them or resolved, a task given, sent back, done or due, a project they are on changed or
 * updated. Its words are written when shown, in the reader's language, from its kind and details.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text().$type<NotificationKind>().notNull(),
    /** Who did it, for their photo and name; null when it was the system (a reminder, say). */
    actorId: text().references(() => users.id, { onDelete: "set null" }),
    actorName: text(),
    /** What the words need: a reference, a title, a project, a status. */
    params: jsonb().$type<Record<string, string | number>>().notNull().default({}),
    /** Where it leads, without the language: /tickets/12, /my-work?task=3. */
    link: text().notNull(),
    readAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);

/** What a watched page is approved to look like: the page, its certificate and its domain's name servers. */
export type SiteBaseline = { page: PageFingerprint; cert: { fingerprint: string; issuer: string } | null; nameServers?: string[]; addresses?: string[] };

/**
 * A web page IT watches for being hacked: fetched every few minutes as a computer, a phone, Google
 * and a search visitor, and compared with the copy IT approved.
 */
export const watchedPages = pgTable("watched_pages", {
  id: id(),
  name: text().notNull(),
  url: text().notNull(),
  enabled: boolean().notNull().default(true),
  /** new: not approved yet; ok; changed: differs from the approved copy; alert: something wrong; down. */
  status: text().$type<"new" | "ok" | "changed" | "alert" | "down">().notNull().default("new"),
  failures: integer().notNull().default(0),
  checkedAt: timestamp({ withTimezone: true }),
  latencyMs: integer(),
  httpStatus: integer(),
  finalUrl: text(),
  certValidTo: timestamp({ withTimezone: true }),
  certIssuer: text(),
  certFingerprint: text(),
  addresses: jsonb().$type<string[]>().notNull().default([]),
  nameServers: jsonb().$type<string[]>().notNull().default([]),
  baseline: jsonb().$type<SiteBaseline>(),
  baselineAt: timestamp({ withTimezone: true }),
  baselineByName: text(),
  createdAt: createdAt(),
});

/** Each check of a watched page: whether it answered, how fast, and what was wrong. */
export const pageChecks = pgTable(
  "page_checks",
  {
    id: id(),
    pageId: integer()
      .notNull()
      .references(() => watchedPages.id, { onDelete: "cascade" }),
    checkedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    httpStatus: integer(),
    latencyMs: integer(),
    findings: jsonb().$type<SiteFinding[]>().notNull().default([]),
  },
  (t) => [index().on(t.pageId, t.checkedAt)],
);

/** A copy of a watched page, kept each time what it shows changes. */
export const pageSnapshots = pgTable(
  "page_snapshots",
  {
    id: id(),
    pageId: integer()
      .notNull()
      .references(() => watchedPages.id, { onDelete: "cascade" }),
    takenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    html: text().notNull(),
    page: jsonb().$type<PageFingerprint>().notNull(),
  },
  (t) => [index().on(t.pageId, t.takenAt)],
);

/** Something wrong with a watched page; open until it is gone, told again each hour until acknowledged. */
export const siteAlerts = pgTable(
  "site_alerts",
  {
    id: id(),
    pageId: integer()
      .notNull()
      .references(() => watchedPages.id, { onDelete: "cascade" }),
    kind: text().$type<SiteFinding>().notNull(),
    severity: text().$type<SiteSeverity>().notNull(),
    status: text().$type<"open" | "acknowledged" | "resolved">().notNull().default("open"),
    details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    snapshotId: integer().references(() => pageSnapshots.id, { onDelete: "set null" }),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    notifiedAt: timestamp({ withTimezone: true }),
    acknowledgedBy: text().references(() => users.id, { onDelete: "set null" }),
    acknowledgedByName: text(),
    acknowledgedAt: timestamp({ withTimezone: true }),
    resolvedAt: timestamp({ withTimezone: true }),
    ticketId: integer().references(() => tickets.id, { onDelete: "set null" }),
  },
  (t) => [index().on(t.pageId, t.status)],
);

/**
 * An extension on the phone system (Elastix), as its Manager Interface reports it: the phonebook
 * name, the IP the phone registered from, the phone's model, and whether it answers. Read every
 * minute; IT marks the ones whose going offline should be told.
 */
export const phones = pgTable("phones", {
  id: id(),
  extension: text().notNull().unique(),
  name: text().notNull().default(""),
  ip: text(),
  /** Where the phone system sees it come from, when a router does NAT in between. */
  via: text(),
  technology: text().$type<"sip" | "pjsip">().notNull().default("sip"),
  userAgent: text(),
  /** online: registered and answering; unreachable: registered but not answering; offline: not registered. */
  state: text().$type<"online" | "unreachable" | "offline">().notNull().default("offline"),
  latencyMs: integer(),
  /** Checks in a row not online; an important phone is told down at two. */
  failures: integer().notNull().default(0),
  important: boolean().notNull().default(false),
  /** Told down and not yet told back up. */
  alerted: boolean().notNull().default(false),
  /** When it was last told down: it is not told down again within the hour. */
  alertedAt: timestamp({ withTimezone: true }),
  /** Reads in a row it answered: it is told back after two. */
  onlineStreak: integer().notNull().default(0),
  lastSeenAt: timestamp({ withTimezone: true }),
  checkedAt: timestamp({ withTimezone: true }),
});

/** Each minute's state of each phone, for its last day on the Telephony page. */
export const phoneChecks = pgTable(
  "phone_checks",
  {
    id: id(),
    phoneId: integer()
      .notNull()
      .references(() => phones.id, { onDelete: "cascade" }),
    checkedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    online: boolean().notNull(),
    latencyMs: integer(),
  },
  (t) => [index().on(t.phoneId, t.checkedAt)],
);

/** Addresses answering on the phones' network that no extension is registered from. */
export const phoneStrays = pgTable("phone_strays", {
  ip: text().primaryKey(),
  hostname: text(),
  firstSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * Patch management: one check of a server's (or a device's) updates, as the patch log keeps it:
 * what was found, whether a backup was verified first, how it stands, whether it needs a reboot, the
 * check after, and the evidence (with screenshots attached).
 */
export const patchChecks = pgTable(
  "patch_checks",
  {
    id: id(),
    checkDate: date(),
    server: text().notNull(),
    assetId: integer().references(() => assets.id, { onDelete: "set null" }),
    /** Whether updates were found: null when not said. */
    updatesFound: boolean(),
    details: text().notNull().default(""),
    backupVerified: text().$type<PatchBackup>(),
    status: text().$type<PatchStatus>().notNull().default("pending"),
    rebootRequired: text().$type<PatchReboot>(),
    postCheck: text().$type<PatchPostCheck>(),
    evidence: text().notNull().default(""),
    createdByName: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.checkDate), index().on(t.server)],
);

/** Each report someone made: what, for which days, as what, by whom. The file itself is made again on asking. */
export const reportRuns = pgTable(
  "report_runs",
  {
    id: id(),
    report: text().notNull(),
    fromDate: day().notNull(),
    toDate: day().notNull(),
    format: text().$type<"pdf" | "xlsx">().notNull(),
    userId: text().references(() => users.id, { onDelete: "set null" }),
    userName: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.createdAt)],
);
