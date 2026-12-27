/**
 * Fixed values the business logic depends on. Labels live in the message files under `enums`.
 * Values an admin may extend (locations, issue types, categories...) are reference lists instead.
 */

export const TICKET_TYPES = ["incident", "request"] as const;
export const TICKET_STATUSES = ["open", "in_progress", "on_hold", "resolved", "closed"] as const;
export const PRIORITIES = ["low", "medium", "high", "critical"] as const;
export const CSAT_SCORES = [1, 2, 3, 4, 5] as const;

export const ASSET_STATUSES = ["in_use", "in_stock", "in_repair", "retired"] as const;
export const SUPPORT_STATUSES = ["supported", "ending_soon", "end_of_support", "end_of_life", "unknown"] as const;
export const CRITICALITIES = ["low", "medium", "high", "critical"] as const;
export const MONITOR_METHODS = ["none", "ping", "tcp"] as const;
export const DEVICE_STATUSES = ["up", "degraded", "down", "unknown"] as const;
export const ALERT_KINDS = ["down", "degraded"] as const;
export const ALERT_STATUSES = ["open", "acknowledged", "resolved"] as const;

/** `source <type> target`: an ERP app runs_on its server, which depends_on the core switch. */
export const RELATION_TYPES = ["depends_on", "runs_on", "connects_to", "backs_up"] as const;

export const LICENSE_TYPES = ["subscription", "perpetual", "oem", "volume"] as const;
export const VENDOR_STATUSES = ["active", "inactive"] as const;
export const PURCHASE_STATUSES = ["requested", "approved", "rejected", "ordered", "received"] as const;

export const KB_STATUSES = ["draft", "published", "retired"] as const;
export const CHANGE_STATUSES = ["requested", "approved", "rejected", "implemented"] as const;
export const CHANGE_RESULTS = ["successful", "rolled_back", "failed"] as const;
export const CHANGE_RISKS = ["low", "medium", "high"] as const;

export const PROJECT_STATUSES = ["planned", "active", "on_hold", "completed"] as const;
/** What a project is for: an evaluation is scored area by area; the others deliver things. */
export const PROJECT_TYPES = ["evaluation", "implementation", "upgrade", "maintenance"] as const;
export const PROJECT_PRIORITIES = ["low", "medium", "high", "critical"] as const;
/** How the owner judges it is going: on track, at risk, off track. */
export const PROJECT_HEALTH = ["on_track", "at_risk", "off_track"] as const;
/** An evaluation's outcome. */
export const RECOMMENDATIONS = ["adopt", "adopt_with_conditions", "do_not_adopt"] as const;
/** A project's lists: what is evaluated, what is delivered, what may go wrong, and where to read more. */
export const PROJECT_ITEM_KINDS = ["criterion", "deliverable", "risk", "link"] as const;
export const PROJECT_RISK_LEVELS = ["low", "medium", "high"] as const;
/** Who a project matters to, beyond its owner and those given its tasks. */
export const STAKEHOLDER_ROLES = ["sponsor", "requester", "informed"] as const;
export const PROJECT_UPDATE_KINDS = ["update", "decision"] as const;
/** What a notification under the bell says happened. */
export const NOTIFICATION_KINDS = [
  "ticket_new",
  "ticket_assigned",
  "ticket_resolved",
  "ticket_reply",
  "task_assigned",
  "task_returned",
  "task_done",
  "task_confirmed",
  "task_comment",
  "task_due",
  "task_overdue",
  "project_owner",
  "project_changed",
  "project_update",
  "project_decision",
  "site_alert",
  "phone_down",
  "phone_up",
] as const;
export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;

/** Patch management: one check of a server's updates, as the patch log records it. */
export const PATCH_STATUSES = ["pending", "in_progress", "completed", "up_to_date", "failed"] as const;
export const PATCH_BACKUP = ["yes", "no", "pending", "na"] as const;
export const PATCH_REBOOT = ["yes", "no", "pending"] as const;
export const PATCH_POST_CHECK = ["healthy", "pending", "issue"] as const;
export type PatchStatus = (typeof PATCH_STATUSES)[number];
export type PatchBackup = (typeof PATCH_BACKUP)[number];
export type PatchReboot = (typeof PATCH_REBOOT)[number];
export type PatchPostCheck = (typeof PATCH_POST_CHECK)[number];

export const RISK_STATUSES = ["open", "mitigating", "accepted", "closed"] as const;
export const VULN_STATUSES = ["open", "in_progress", "resolved", "accepted"] as const;
export const SEVERITIES = ["low", "medium", "high", "critical"] as const;

export const LOOKUP_LISTS = [
  "location",
  "department",
  "issue_type",
  "asset_category",
  "asset_type",
  "manufacturer",
  "kb_category",
  "vendor_category",
  "budget_category",
  "risk_category",
  "channel",
  "workstation_check",
  "processor",
  "storage_type",
  "operating_system",
] as const;

/** The workbook's new-joiner checklist (IT_New_Joinee), in its three phases. */
export const ONBOARDING_TASKS = [
  { key: "create_email", phase: "preparation" },
  { key: "create_accounts", phase: "preparation" },
  { key: "folder_permissions", phase: "preparation" },
  { key: "prepare_device", phase: "preparation" },
  { key: "access_card", phase: "preparation" },
  { key: "print_id_card", phase: "preparation" },
  { key: "check_accounts", phase: "during" },
  { key: "deliver_device", phase: "during" },
  { key: "deliver_cards", phase: "during" },
  { key: "it_policies", phase: "during" },
  { key: "check_shares", phase: "after" },
  { key: "signed_forms", phase: "after" },
] as const;
export const ONBOARDING_PHASES = ["preparation", "during", "after"] as const;

/** The workbook's offboarding tracker: mail forwards for 90 days, then the mailbox goes. */
export const OFFBOARDING_TASKS = [
  "disable_account",
  "forward_mail",
  "collect_device",
  "revoke_access",
  "archive_mailbox",
  "delete_mailbox",
] as const;
export const FORWARDING_DAYS = 90;

/** The workbook's Daily Monitoring checks. */
export const DAILY_CHECKS = [
  "domain_controller",
  "exchange",
  "backup_server",
  "erp_server",
  "nas_storage",
  "file_shares",
  "pbx",
  "security_monitoring",
  "internet_links",
  "data_center_cooling",
  "ups",
  "switches",
  "wifi",
  "test_email",
  "printers",
] as const;

export const EMAIL_KINDS = ["test", "resolution", "new_request", "assigned", "team_assigned", "team_done", "team_due", "team_returned", "device_down", "device_up", "site_alert", "phone_down", "phone_up"] as const;
/** Team Management's emails: shown in the outbox to Admins only, for the team's work is watched unseen. */
export const TEAM_EMAIL_KINDS = ["team_assigned", "team_done", "team_due", "team_returned"] as const;
/** held: kept in the outbox because sending is off; sending: claimed by a delivery run. */
export const EMAIL_STATUSES = ["pending", "sending", "sent", "held", "failed"] as const;
export const SMTP_SECURITY = ["starttls", "tls", "none"] as const;

export const ATTACHMENT_ENTITIES = ["asset", "purchase", "contract", "workstation_check", "project", "patch_check"] as const;
export const ATTACHMENT_KINDS = [
  "invoice",
  "warranty",
  "delivery_note",
  "quotation",
  "purchase_order",
  "contract",
  "renewal_quote",
  "photo",
  "other",
] as const;
/** The kinds of document each record takes, in the order they are offered. */
export const ATTACHMENT_KINDS_FOR = {
  asset: ["invoice", "warranty", "delivery_note", "photo", "other"],
  purchase: ["quotation", "purchase_order", "invoice", "delivery_note", "other"],
  contract: ["contract", "renewal_quote", "invoice", "other"],
  workstation_check: ["photo", "other"],
  project: ["quotation", "contract", "invoice", "other"],
  patch_check: ["photo", "other"],
} as const satisfies Record<(typeof ATTACHMENT_ENTITIES)[number], readonly (typeof ATTACHMENT_KINDS)[number][]>;

/** A workstation check's outcome: every item OK (or not applying), or something to fix. */
export const WORKSTATION_RESULTS = ["passed", "attention"] as const;
/** How each checklist item was found. */
export const WORKSTATION_ITEM_STATES = ["ok", "not_ok", "na"] as const;
/** What an API key may reach: the KPIs, or only the workstation messages shown at Windows sign-in. */
export const API_TOKEN_SCOPES = ["kpis", "workstation"] as const;

export const ID_CARD_REASONS = ["lost", "damaged", "details_changed", "new_joiner", "other"] as const;
/** requested: waiting for IT; printed: done. */
export const ID_CARD_STATUSES = ["requested", "printed"] as const;
/** Where a card is, as people see it: waiting to print, printed and ready to collect, or handed over. */
export const ID_CARD_STAGES = ["requested", "printed", "handed_over"] as const;

/** Where a KPI's figure comes from: entered by IT staff, or worked out from the tickets. */
export const KPI_SOURCES = ["manual", "ticket_sla", "sla_breaches", "satisfaction"] as const;
/** What a KPI counts: a share (shown as %), a number, hours, or a score out of 5. */
export const KPI_UNITS = ["percent", "number", "hours", "score"] as const;
/** How often its figure is recorded. */
export const KPI_PERIODS = ["month", "quarter"] as const;
/** Whose KPI it is, as the register groups them. */
export const KPI_LEVELS = ["department", "manager", "employee"] as const;

/** KPIs entered by hand each quarter; the rest are computed from tickets. */

export type TicketType = (typeof TICKET_TYPES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export type Criticality = (typeof CRITICALITIES)[number];
export type MonitorMethod = (typeof MONITOR_METHODS)[number];
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];
export type RelationType = (typeof RELATION_TYPES)[number];
export type LicenseType = (typeof LICENSE_TYPES)[number];
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];
export type KbStatus = (typeof KB_STATUSES)[number];
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type ProjectType = (typeof PROJECT_TYPES)[number];
export type ProjectPriority = (typeof PROJECT_PRIORITIES)[number];
export type ProjectHealth = (typeof PROJECT_HEALTH)[number];
export type Recommendation = (typeof RECOMMENDATIONS)[number];
export type ProjectItemKind = (typeof PROJECT_ITEM_KINDS)[number];
export type ProjectRiskLevel = (typeof PROJECT_RISK_LEVELS)[number];
export type StakeholderRole = (typeof STAKEHOLDER_ROLES)[number];
export type ProjectUpdateKind = (typeof PROJECT_UPDATE_KINDS)[number];
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type RiskStatus = (typeof RISK_STATUSES)[number];
export type VulnStatus = (typeof VULN_STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type LookupList = (typeof LOOKUP_LISTS)[number];
export type KpiSource = (typeof KPI_SOURCES)[number];
export type KpiUnit = (typeof KPI_UNITS)[number];
export type KpiPeriod = (typeof KPI_PERIODS)[number];
export type KpiLevel = (typeof KPI_LEVELS)[number];
export type OnboardingTask = (typeof ONBOARDING_TASKS)[number]["key"];
export type OffboardingTask = (typeof OFFBOARDING_TASKS)[number];
export type DailyCheck = (typeof DAILY_CHECKS)[number];
export type EmailKind = (typeof EMAIL_KINDS)[number];
export type EmailStatus = (typeof EMAIL_STATUSES)[number];
export type SmtpSecurity = (typeof SMTP_SECURITY)[number];
export type WorkstationResult = (typeof WORKSTATION_RESULTS)[number];
export type WorkstationItemState = (typeof WORKSTATION_ITEM_STATES)[number];
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];
export type AttachmentEntity = (typeof ATTACHMENT_ENTITIES)[number];
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export type IdCardReason = (typeof ID_CARD_REASONS)[number];
export type IdCardStatus = (typeof ID_CARD_STATUSES)[number];
export type IdCardStage = (typeof ID_CARD_STAGES)[number];

/** Display references in the workbook's style: IT000351, AST-0142, LIC-001. */
export const REF_PREFIX = {
  ticket: ["IT", 6, ""],
  asset: ["AST", 4, "-"],
  license: ["LIC", 3, "-"],
  change: ["CHG", 3, "-"],
  risk: ["RSK", 3, "-"],
  vulnerability: ["VULN", 3, "-"],
  article: ["KB", 3, "-"],
  project: ["PRJ", 3, "-"],
  purchase: ["PR", 3, "-"],
  contract: ["CON", 3, "-"],
} as const;

export function ref(kind: keyof typeof REF_PREFIX, id: number): string {
  const [prefix, width, sep] = REF_PREFIX[kind];
  return `${prefix}${sep}${String(id).padStart(width, "0")}`;
}
