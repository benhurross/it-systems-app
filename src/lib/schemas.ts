import { z } from "zod";
import { isAnydeskId, normalizeAnydeskId } from "./anydesk";
import {
  ASSET_STATUSES,
  ATTACHMENT_ENTITIES,
  ATTACHMENT_KINDS,
  CHANGE_RESULTS,
  CHANGE_RISKS,
  CHANGE_STATUSES,
  CRITICALITIES,
  CSAT_SCORES,
  DAILY_CHECKS,
  ID_CARD_REASONS,
  KB_STATUSES,
  LICENSE_TYPES,
  LOOKUP_LISTS,
  KPI_LEVELS,
  KPI_PERIODS,
  KPI_SOURCES,
  KPI_UNITS,
  MONITOR_METHODS,
  PRIORITIES,
  PROJECT_HEALTH,
  PROJECT_ITEM_KINDS,
  PROJECT_PRIORITIES,
  PROJECT_RISK_LEVELS,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  PROJECT_UPDATE_KINDS,
  RECOMMENDATIONS,
  STAKEHOLDER_ROLES,
  PURCHASE_STATUSES,
  RELATION_TYPES,
  RISK_STATUSES,
  SEVERITIES,
  SMTP_SECURITY,
  SUPPORT_STATUSES,
  TICKET_STATUSES,
  TICKET_TYPES,
  VULN_STATUSES,
  WORKSTATION_ITEM_STATES,
  PATCH_BACKUP,
  PATCH_POST_CHECK,
  PATCH_REBOOT,
  PATCH_STATUSES,
} from "./domain";
import { NEEDS_EMPLOYEE, ROLES } from "./permissions";
import { assetSpecs } from "./asset-specs";
import { LABEL_DPIS } from "./label-sizes";
import { TOOL_KEYS, TOOL_MODES } from "./tools";

// Shared field shapes. Optional fields arrive as null (or are left out) and are stored as null.
const name = z.string().trim().min(1).max(200);
const body = z.string().trim().min(1).max(10_000);
const optionalText = z.string().trim().max(10_000).nullish().transform((v) => v || null);
const day = z.iso.date();
const optionalDay = z.iso.date().nullish().transform((v) => v ?? null);
const id = z.number().int().positive();
const optionalId = id.nullish().transform((v) => v ?? null);
/** A room or area, as a floor plan names it ("Server room"); "" when not said. */
const room = z.string().trim().max(120).nullish().transform((v) => v ?? "");
const optionalUser = z.string().min(1).nullish().transform((v) => v ?? null);
const amount = z.number().nonnegative().max(1e11);
const code = z.string().trim().min(1).max(60);

export const ticketCreate = z.object({
  type: z.enum(TICKET_TYPES),
  subject: name,
  description: body,
  issueType: code,
  location: code,
  /** How the request reached IT; set to "app" for anyone outside IT. */
  channel: code.nullish().transform((v) => v ?? null),
  priority: z.enum(PRIORITIES).default("medium"),
  requesterId: optionalId,
  assigneeId: optionalUser,
  assetId: optionalId,
});

export const ticketUpdate = z
  .object({
    status: z.enum(TICKET_STATUSES),
    priority: z.enum(PRIORITIES),
    issueType: code,
    channel: code.nullable(),
    assigneeId: optionalUser,
    assetId: optionalId,
    resolution: optionalText,
    satisfaction: z.union(CSAT_SCORES.map((s) => z.literal(s))).nullish(),
  })
  .partial()
  .refine((t) => t.status !== "resolved" || !!t.resolution, {
    message: "validation.resolutionRequired",
    path: ["resolution"],
  });

export const commentCreate = z.object({ body });

export const kbArticle = z.object({
  title: name,
  category: code,
  issueType: code.nullish().transform((v) => v ?? null),
  symptoms: body,
  cause: optionalText,
  resolution: body,
  status: z.enum(KB_STATUSES),
  reviewDue: optionalDay,
});

export const changeInput = z.object({
  title: name,
  assetId: optionalId,
  description: body,
  reason: body,
  risk: z.enum(CHANGE_RISKS),
  rollbackPlan: body,
  plannedAt: z.iso.datetime({ offset: true }),
  vendor: optionalText,
  ticketId: optionalId,
  notes: optionalText,
});

/** A workstation check as IT records it: the items as found; the result follows from them. */
export const workstationCheckInput = z.object({
  assetId: id,
  employeeId: optionalId,
  items: z
    .array(z.object({ code, state: z.enum(WORKSTATION_ITEM_STATES), note: z.string().trim().max(500).default("") }))
    .min(1)
    .max(100),
  message: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v ?? ""),
});

/**
 * Who has signed in to Windows, as the logon script reports it: the account's UPN
 * (someone@applus.com.sa), its short name, and the computer's name.
 */
export const workstationSignIn = z.object({
  upn: z.string().trim().max(200).default(""),
  user: z.string().trim().max(100).default(""),
  computer: z.string().trim().min(1).max(64),
  /** The PC's serial number (from its BIOS) and MAC, for matching it to the inventory. */
  serial: z.string().trim().max(100).optional(),
  mac: z.string().trim().max(40).optional(),
});

export const workstationRead = workstationSignIn.extend({ code: z.string().min(16).max(100) });

export const changeDecision = z
  .object({ status: z.enum(CHANGE_STATUSES), result: z.enum(CHANGE_RESULTS).nullish() })
  .refine((c) => c.status !== "implemented" || !!c.result, { message: "validation.resultRequired", path: ["result"] });

export const assetInput = z.object({
  name,
  category: code,
  type: code,
  manufacturer: code.nullish().transform((v) => v ?? null),
  model: optionalText,
  serial: optionalText,
  status: z.enum(ASSET_STATUSES),
  location: code,
  room,
  planId: optionalId,
  assignedTo: optionalId,
  purchaseId: optionalId,
  purchaseDate: optionalDay,
  purchaseCost: amount.nullish().transform((v) => v ?? null),
  warrantyEnd: optionalDay,
  supportStatus: z.enum(SUPPORT_STATUSES),
  criticality: z.enum(CRITICALITIES),
  ipAddress: z.ipv4().nullish().transform((v) => v ?? null),
  macAddress: optionalText,
  anydeskId: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? normalizeAnydeskId(v) : null))
    .refine((v) => v === null || isAnydeskId(v), "validation.anydeskId"),
  os: optionalText,
  specs: assetSpecs,
  notes: optionalText,
  monitorMethod: z.enum(MONITOR_METHODS),
  monitorPort: z.number().int().min(1).max(65_535).nullish().transform((v) => v ?? null),
})
  .refine((a) => a.monitorMethod === "none" || a.ipAddress !== null, { message: "validation.ipRequired", path: ["ipAddress"] })
  .refine((a) => a.monitorMethod !== "tcp" || a.monitorPort !== null, { message: "validation.portRequired", path: ["monitorPort"] });

export const assetMove = z.object({
  toLocation: code,
  toRoom: room,
  toPlanId: optionalId,
  toEmployeeId: optionalId,
  /** What it is after the move; unsaid, handed to someone it is in use, else it stays as it was. */
  status: z.enum(ASSET_STATUSES).nullish().transform((v) => v ?? null),
  reason: name,
});

export const relationshipInput = z
  .object({ sourceId: id, targetId: id, type: z.enum(RELATION_TYPES) })
  .refine((r) => r.sourceId !== r.targetId, { message: "validation.selfRelation", path: ["targetId"] });

export const licenseInput = z.object({
  product: name,
  vendorId: optionalId,
  version: optionalText,
  type: z.enum(LICENSE_TYPES),
  seats: z.number().int().min(0).max(1_000_000),
  purchaseDate: optionalDay,
  expiryDate: optionalDay,
  cost: amount.nullish().transform((v) => v ?? null),
  owner: code.nullish().transform((v) => v ?? null),
  reference: optionalText,
  notes: optionalText,
});

export const licenseInstall = z.object({ assetId: id });

export const vendorInput = z.object({
  name,
  category: code,
  contactName: optionalText,
  email: z.email().nullish().transform((v) => v ?? null),
  phone: optionalText,
  website: z.url().nullish().transform((v) => v ?? null),
  active: z.boolean(),
  notes: optionalText,
});

export const contractInput = z
  .object({
    title: name,
    vendorId: optionalId,
    category: code,
    location: code.nullish().transform((v) => v ?? null),
    startDate: day,
    endDate: day,
    annualCost: amount,
    autoRenew: z.boolean(),
    notes: optionalText,
  })
  .refine((c) => c.endDate >= c.startDate, { message: "validation.endBeforeStart", path: ["endDate"] });

export const purchaseInput = z.object({
  title: name,
  category: code,
  vendorId: optionalId,
  requestedFor: optionalId,
  quantity: z.number().int().min(1).max(10_000),
  amount,
  hardware: z.boolean(),
  notes: optionalText,
});

export const purchaseStatus = z.object({ status: z.enum(PURCHASE_STATUSES) });

export const budgetInput = z.object({
  fiscalYear: z.number().int().min(2000).max(2100),
  category: code,
  amount,
});

/** A line of a project's scope. */
const scopeLines = z
  .preprocess((v) => (v == null ? [] : typeof v === "string" ? v.split(/\r?\n/) : v), z.array(z.string().trim().max(300)).max(40))
  .transform((lines) => lines.filter(Boolean));
const optionalAmount = amount.nullish().transform((v) => v ?? null);

export const projectInput = z
  .object({
    name,
    /** Its purpose. */
    description: optionalText,
    ownerId: optionalUser,
    status: z.enum(PROJECT_STATUSES),
    type: z.enum(PROJECT_TYPES).default("implementation"),
    priority: z.enum(PROJECT_PRIORITIES).default("medium"),
    health: z.enum(PROJECT_HEALTH).default("on_track"),
    startDate: optionalDay,
    dueDate: optionalDay,
    inScope: scopeLines,
    outOfScope: scopeLines,
    budgetPlanned: optionalAmount,
    budgetSpent: optionalAmount,
  })
  .refine((p) => !p.startDate || !p.dueDate || p.dueDate >= p.startDate, { message: "validation.endBeforeStart", path: ["dueDate"] });

/** A new project: its phases' names, in order, from the starting list the creator may change. */
export const projectCreate = projectInput.and(z.object({ phases: z.array(z.string().trim().min(1).max(80)).max(20).default([]) }));

const oneToFive = z.number().int().min(1).max(5);
/**
 * A line of one of a project's lists: an area evaluated (weighted and scored 1 to 5), a
 * deliverable (ticked when delivered), a risk (its level, closed when no longer a worry), a link.
 */
export const projectItemInput = z
  .object({
    kind: z.enum(PROJECT_ITEM_KINDS),
    title: z.string().trim().min(1).max(200),
    detail: optionalText,
    weight: oneToFive.nullish().transform((v) => v ?? null),
    score: oneToFive.nullish().transform((v) => v ?? null),
    notes: optionalText,
    url: z
      .url({ protocol: /^https?$/ })
      .max(2000)
      .nullish()
      .transform((v) => v ?? null),
    level: z.enum(PROJECT_RISK_LEVELS).nullish().transform((v) => v ?? null),
    done: z.boolean().default(false),
  })
  .refine((i) => i.kind !== "link" || !!i.url, { message: "validation.urlRequired", path: ["url"] });

export const stakeholderInput = z.object({ employeeId: id, role: z.enum(STAKEHOLDER_ROLES) });
export const projectUpdateInput = z.object({ kind: z.enum(PROJECT_UPDATE_KINDS).default("update"), body: z.string().trim().min(1).max(4000) });
/** An evaluation's outcome, or none yet. */
export const recommendationInput = z.object({ recommendation: z.enum(RECOMMENDATIONS).nullable(), note: optionalText });

/** A project's phase: its name and the days it runs. */
export const phaseInput = z
  .object({ name: z.string().trim().min(1).max(80), startDate: optionalDay, endDate: optionalDay })
  .refine((p) => !p.startDate || !p.endDate || p.endDate >= p.startDate, { message: "validation.endBeforeStart", path: ["endDate"] });

const score = z.number().int().min(1).max(5);

export const riskInput = z.object({
  title: name,
  category: code,
  assetId: optionalId,
  description: body,
  controls: optionalText,
  likelihood: score,
  impact: score,
  treatment: optionalText,
  ownerId: optionalUser,
  status: z.enum(RISK_STATUSES),
  reviewDate: optionalDay,
});

export const vulnerabilityInput = z.object({
  title: name,
  severity: z.enum(SEVERITIES),
  assetId: optionalId,
  description: optionalText,
  detectedOn: day,
  detectionMethod: optionalText,
  status: z.enum(VULN_STATUSES),
  deadline: day,
  resolution: optionalText,
  ownerId: optionalUser,
});

/** A company ID number: letters, digits and dashes; blank for none. */
const employeeNumber = z
  .string()
  .trim()
  .max(30)
  .regex(/^[A-Za-z0-9-]*$/, "validation.employeeNumber")
  .nullish()
  .transform((v) => v || null);

/** A mobile number: digits, with + ( ) - and spaces as people write them; 7 to 15 digits. */
const mobile = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v.replace(/\s+/g, " ") : null))
  .refine((v) => v === null || (/^\+?[\d\s()-]+$/.test(v) && v.replace(/\D/g, "").length >= 7 && v.replace(/\D/g, "").length <= 15), { message: "validation.mobile" });

export const employeeInput = z.object({
  name,
  email: z.email(),
  department: code,
  location: code,
  jobTitle: name,
  employeeNumber,
  phone: optionalText,
  mobile,
  active: z.boolean(),
});

export const joinerInput = z.object({
  name,
  email: z.email(),
  department: code,
  location: code,
  jobTitle: name,
  employeeNumber,
  phone: optionalText,
  mobile,
  startDate: day,
});

export const leaverInput = z.object({
  employeeId: id,
  resignationDate: day,
  forwardTo: z.email().nullish().transform((v) => v ?? null),
  notes: optionalText,
});

export const checklistUpdate = z.object({ tasks: z.record(z.string(), z.boolean()) });

export const dailyCheckInput = z.object({
  date: day,
  item: z.enum(DAILY_CHECKS),
  done: z.boolean(),
  note: optionalText,
});

export const discoveryStart = z.object({ cidr: z.string().trim().min(1).max(40) });

export const lookupInput = z.object({
  list: z.enum(LOOKUP_LISTS),
  code: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]+$/, "validation.codeFormat")
    .max(60),
  labelEn: name,
  labelAr: name,
  sortOrder: z.number().int().min(0).max(10_000),
  active: z.boolean(),
});

const hours = z.number().positive().max(24 * 90);
export const slaSettings = z.object({
  critical: hours,
  high: hours,
  medium: hours,
  low: hours,
  // An empty target leaves the issue type to its tickets' priority.
  byIssueType: z
    .record(code, hours.nullish())
    .default({})
    .transform((targets) => Object.fromEntries(Object.entries(targets).filter((e): e is [string, number] => typeof e[1] === "number"))),
});

/** Resolved tickets the requester has not answered close by themselves after this many days. */
export const ticketSettings = z.object({ autoCloseDays: z.number().int().min(1).max(30) });

/** A requester's answer to "is it fixed?", from the link in the resolution email. */
export const respondInput = z.discriminatedUnion("answer", [
  z.object({ answer: z.literal("fixed"), rating: z.union(CSAT_SCORES.map((s) => z.literal(s))).nullish() }),
  z.object({ answer: z.literal("not_fixed"), reason: body }),
]);

/** A room for the Room / area list: its name, and the floor plan it is on (null: none). */
export const roomInput = z.object({
  name: z.string().trim().min(1, "Required").max(120),
  planId: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
});
/** A room renamed: which it is, and its new name. */
export const roomRename = z.object({
  room: z.string().trim().min(1).max(200),
  planId: z.number().int().positive().nullable(),
  name: z.string().trim().min(1, "Required").max(120),
});
export const roomRef = roomRename.pick({ room: true, planId: true });

/** One check of a server's updates, as the Patch management form sends it. */
export const patchCheckInput = z.object({
  checkDate: z.iso.date().nullish().transform((v) => v || null),
  server: z.string().trim().min(1, "Required").max(200),
  assetId: z.coerce.number().int().positive().nullish().transform((v) => v || null),
  updatesFound: z.boolean().nullish().transform((v) => v ?? null),
  details: z.string().trim().max(10_000).nullish().transform((v) => v ?? ""),
  backupVerified: z.enum(PATCH_BACKUP).nullish().transform((v) => v ?? null),
  status: z.enum(PATCH_STATUSES),
  rebootRequired: z.enum(PATCH_REBOOT).nullish().transform((v) => v ?? null),
  postCheck: z.enum(PATCH_POST_CHECK).nullish().transform((v) => v ?? null),
  evidence: z.string().trim().max(10_000).nullish().transform((v) => v ?? ""),
});

/**
 * The phone system's Manager Interface (Asterisk AMI, as on Elastix): where it is, the read-only
 * user, and the phones' network to look over. A blank password keeps the saved one.
 */
export const telephonySettings = z.object({
  enabled: z.boolean(),
  host: z
    .string()
    .trim()
    .max(200)
    .regex(/^[A-Za-z0-9.-]*$/, "Enter an IP address or host name"),
  port: z.coerce.number().int().min(1).max(65535),
  username: z.string().trim().max(100),
  password: z.string().max(200).nullish().transform((v) => v || null),
  subnet: z
    .string()
    .trim()
    .regex(/^(\d{1,3}\.){3}\d{1,3}\/(2[4-9]|3[0-2])$/, "Enter a network such as 192.168.220.0/24")
    .or(z.literal("")),
  /** Important phones are told offline only between these hours (Riyadh time), and after this many minutes. */
  alertFromHour: z.coerce.number().int().min(0).max(23).default(7),
  alertToHour: z.coerce.number().int().min(1).max(24).default(17),
  alertWeekends: z.boolean().default(false),
  alertAfterMinutes: z.coerce.number().int().min(1).max(240).default(5),
});

/** Website watch: on or off, how often each page is checked, and the words that should never be on it. */
export const siteWatchSettings = z.object({
  enabled: z.boolean(),
  intervalMinutes: z.number().int().min(1).max(1440),
  badWords: z.array(z.string().trim().min(2).max(60)).max(200),
});

/** A page to watch: a name, and its full address. */
export const watchedPageInput = z.object({
  name: z.string().trim().min(1, "Required").max(120),
  url: z.url({ protocol: /^https?$/, error: "Enter a full address, such as https://example.com" }).trim().max(2000),
  enabled: z.boolean().default(true),
});

export const monitorSettings = z.object({
  enabled: z.boolean(),
  intervalSeconds: z.number().int().min(15).max(3600),
  timeoutMs: z.number().int().min(250).max(10_000),
  degradedMs: z.number().int().min(10).max(10_000),
  retentionDays: z.number().int().min(1).max(365),
});

/**
 * How the app reaches the mail server. The password is write-only: left blank, the saved one is kept.
 * Turning sending on needs a server, a sender address and the address links in emails open.
 */
export const emailSettings = z
  .object({
    enabled: z.boolean(),
    host: z.string().trim().max(200),
    port: z.number().int().min(1).max(65_535),
    security: z.enum(SMTP_SECURITY),
    username: z.string().trim().max(200),
    password: z.string().max(200).optional(),
    fromName: z.string().trim().max(100),
    fromAddress: z.union([z.literal(""), z.email()]),
    appUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).transform((v) => v.replace(/\/+$/, "")),
    allowInvalidCert: z.boolean(),
    /** Sent and held messages, and used or expired email links, are deleted after this many days. */
    retentionDays: z.number().int().min(7).max(3650),
  })
  .superRefine((v, ctx) => {
    if (!v.enabled) return;
    for (const field of ["host", "fromAddress", "appUrl"] as const) {
      if (!v[field]) ctx.addIssue({ code: "custom", path: [field], message: "validation.required" });
    }
  });

/** The address a test email goes to. */
export const emailTestInput = z.object({ to: z.email() });

export const organisationSettings = z.object({
  name,
  fiscalYearStartMonth: z.number().int().min(1).max(12),
});

const year = z.number().int().min(2000).max(2100);
const optionalNumber = z.number().min(0).max(1_000_000_000).nullish().transform((v) => v ?? null);
const shortText = z.string().trim().max(2_000).nullish().transform((v) => v ?? "");

/** A KPI in the register: what it measures, whose it is, and where its figure comes from. */
export const kpiInput = z.object({
  code: z.string().trim().min(1).max(40),
  name,
  nameAr: z.string().trim().max(200).nullish().transform((v) => v ?? ""),
  level: z.enum(KPI_LEVELS),
  department: z.string().trim().min(1).max(100),
  role: z.string().trim().max(200).nullish().transform((v) => v ?? ""),
  ownerId: optionalUser,
  definition: shortText,
  formula: shortText,
  higherIsBetter: z.boolean(),
  frequency: z.string().trim().max(100).nullish().transform((v) => v ?? ""),
  period: z.enum(KPI_PERIODS),
  unit: z.enum(KPI_UNITS),
  targetFor: z.enum(["period", "year"]),
  source: z.enum(KPI_SOURCES),
  filter: z
    .object({
      type: z.enum(TICKET_TYPES).nullish(),
      issueType: z.string().trim().max(60).nullish(),
      assigneeId: z.string().min(1).nullish(),
      documented: z.boolean().optional(),
    })
    .default({})
    .transform((f) => ({ type: f.type ?? null, issueType: f.issueType || null, assigneeId: f.assigneeId ?? null, documented: f.documented ?? false })),
  dataSource: shortText,
  reviewer: z.string().trim().max(200).nullish().transform((v) => v ?? ""),
  redFlag: shortText,
  notes: shortText,
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  active: z.boolean().default(true),
});

/** A KPI's baseline, target and weight for a year; shares (percent KPIs) as fractions, 0.95 for 95%. */
export const kpiYearInput = z.object({
  baseline: z.number().min(0).max(1_000_000_000).nullable(),
  baselineNote: shortText,
  target: z.number().min(0).max(1_000_000_000),
  weight: z.number().min(0).max(100).nullable(),
});

/** A month's or quarter's figure: counted (48 of 50), or a value; all empty with no note clears it. */
export const kpiFigureInput = z
  .object({
    year,
    period: z.number().int().min(1).max(12),
    numerator: optionalNumber,
    denominator: optionalNumber,
    value: optionalNumber,
    note: shortText,
  })
  .refine((f) => (f.numerator === null) === (f.denominator === null), { message: "validation.kpiCounts", path: ["denominator"] })
  .refine((f) => f.denominator === null || (f.denominator > 0 && f.numerator! <= f.denominator), { message: "validation.kpiCounts", path: ["denominator"] });

const unitNumber = z.number().int().min(0).max(999).nullable();
const fraction = z.number().min(0).max(1);
/** Where an asset is put on a plan. */
export const assetPlace = z.object({ planId: id, x: fraction, y: fraction });
export const planRooms = z.array(z.object({ text: z.string().trim().min(1).max(120), x: fraction, y: fraction })).max(1000);

/** A wall point on a floor plan: its patch panel and switch ports, where it is, and what it serves. */
export const outletInput = z.object({
  panel: unitNumber,
  panelPort: unitNumber,
  switchNo: unitNumber,
  switchPort: unitNumber,
  x: fraction,
  y: fraction,
  room: z.string().trim().max(200).nullish().transform((v) => v ?? ""),
  assetId: optionalId,
  note: shortText,
});

/** The outlets read from a drawing, sent with it. */
export const readOutletsInput = z
  .array(outletInput.extend({ written: z.string().max(200).default("") }))
  .max(5_000);

/** A plan's name, which asset each of its switch numbers is, where its rack stands and how its layers show; each when given. */
export const floorPlanInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  switches: z.record(z.string().regex(/^\d{1,3}$/), id).optional(),
  rack: z.object({ x: fraction, y: fraction }).nullable().optional(),
  layers: z.record(z.string().max(200), z.enum(["wall", "glass", "flat"])).optional(),
  /** The room names read from an SVG drawing, where they stand. */
  rooms: planRooms.optional(),
});

const password = z.string().min(10).max(128);

export const userCreate = z
  .object({
    name,
    email: z.email(),
    role: z.enum(ROLES),
    employeeId: optionalId,
    password,
  })
  .refine((u) => !NEEDS_EMPLOYEE.includes(u.role) || u.employeeId !== null, {
    message: "validation.employeeRequired",
    path: ["employeeId"],
  });

export const userUpdate = z
  .object({
    role: z.enum(ROLES),
    employeeId: id.nullable(),
    active: z.boolean(),
    password: password.nullish(),
  })
  .partial();

/** Which record's documents: from the query string of the attachments list. */
export const attachmentOwner = z.object({ entity: z.enum(ATTACHMENT_ENTITIES), id: z.coerce.number().int().positive() });
/** The fields sent with an uploaded file. */
export const attachmentUpload = z.object({
  entity: z.enum(ATTACHMENT_ENTITIES),
  entityId: z.coerce.number().int().positive(),
  kind: z.enum(ATTACHMENT_KINDS),
});

/** An employee asking for a new ID card; the photo comes as a file alongside. */
export const idCardRequest = z.object({ reason: z.enum(ID_CARD_REASONS), note: optionalText });

/** IT starting a card for an employee or a joiner (exactly one of them). */
export const idCardCreate = z
  .object({ employeeId: optionalId, joinerId: optionalId, reason: z.enum(ID_CARD_REASONS) })
  .refine((v) => (v.employeeId === null) !== (v.joinerId === null), { message: "validation.required", path: ["employeeId"] });

const cardFont = z.enum(["auto", "regular", "narrow"]);
/** IT adjusting what the card says and how: a size of null lets the card choose. */
export const idCardUpdate = z
  .object({
    name,
    designation: z.string().trim().max(200),
    number: employeeNumber,
    nameFont: cardFont,
    nameSize: z.number().min(5).max(10).nullable(),
    designationFont: cardFont,
    designationSize: z.number().min(5).max(10).nullable(),
  })
  .partial();

/**
 * The label printer for asset tags. Without an address, tags are printed from the browser through
 * the printer's driver, or saved as a ZPL file.
 */
export const labelPrinterSettings = z.object({
  host: z
    .string()
    .trim()
    .max(253)
    .regex(/^[A-Za-z0-9.:-]*$/, "validation.printerAddress"),
  port: z.number().int().min(1).max(65_535),
  widthMm: z.number().min(20).max(120),
  heightMm: z.number().min(10).max(120),
  dpi: z.union(LABEL_DPIS.map((d) => z.literal(d))),
  owner: z.string().trim().max(30),
});

/** Asset tags to print: on the label printer, or as a PDF or ZPL file to print elsewhere. */
export const assetTagsInput = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(500),
  copies: z.number().int().min(1).max(10),
  output: z.enum(["printer", "pdf", "zpl", "preview"]),
});

/** Each tool's setting; a tool left out is on for everyone. */
export const toolSettings = z.partialRecord(
  z.enum(TOOL_KEYS),
  z.object({ mode: z.enum(TOOL_MODES), blockedDepartments: z.array(code).max(50) }),
);

/** Asking for a tool that needs approval. */
export const toolRequest = z.object({ note: optionalText });

/** An admin allowing or blocking one person, whatever the tool's setting. */
export const toolException = z.object({ userId: z.string().min(1), tool: z.enum(TOOL_KEYS), state: z.enum(["allowed", "blocked"]) });

export const toolDecision = z.object({ grant: z.boolean() });
