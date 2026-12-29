/**
 * Response shapes, derived from the services so the client can never drift from the server.
 * JSON turns dates into strings, which `Json` reflects. Type-only imports: nothing server-side is bundled.
 */
import type * as assetTags from "@/server/services/asset-tags";
import type * as assets from "@/server/services/assets";
import type * as attachments from "@/server/services/attachments";
import type * as auditLog from "@/server/services/audit-log";
import type * as changes from "@/server/services/changes";
import type * as dailyChecks from "@/server/services/daily-checks";
import type * as dashboard from "@/server/services/dashboard";
import type * as finance from "@/server/services/finance";
import type * as floorPlans from "@/server/services/floor-plans";
import type * as idCards from "@/server/services/id-cards";
import type * as kb from "@/server/services/kb";
import type * as kpis from "@/server/services/kpis";
import type * as licenses from "@/server/services/licenses";
import type * as lookups from "@/server/services/lookups";
import type * as me from "@/server/services/me";
import type * as patches from "@/server/services/patches";
import type * as reports from "@/server/services/reports";
import type * as rooms from "@/server/services/rooms";
import type * as siteWatch from "@/server/services/site-watch";
import type * as telephony from "@/server/services/telephony";
import type * as mailConfig from "@/server/mail/config";
import type * as outbox from "@/server/mail/outbox";
import type * as monitoring from "@/server/services/monitoring";
import type * as people from "@/server/services/people";
import type * as projects from "@/server/services/projects";
import type * as risk from "@/server/services/risk";
import type * as tickets from "@/server/services/tickets";
import type * as tools from "@/server/services/tools";
import type * as users from "@/server/services/users";
import type * as workstationChecks from "@/server/services/workstation-checks";
import type * as itForms from "@/server/services/it-forms";
import type * as team from "@/server/services/team";
import type * as teamPlans from "@/server/services/team-plans";

export type Json<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Result<F extends (...args: any[]) => Promise<unknown>> = Json<Awaited<ReturnType<F>>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item<F extends (...args: any[]) => Promise<unknown[]>> = Result<F>[number];

export type Lookup = Item<typeof lookups.listLookups>;
export type UserRow = Item<typeof users.listUsers>;
export type AuditEntry = Item<typeof auditLog.listAudit>;
export type Employee = Item<typeof people.listEmployees>;
export type EmployeeProfile = Result<typeof people.employeeProfile>;
export type Staff = Item<typeof people.listStaff>;
export type Joiner = Item<typeof people.listJoiners>;
export type Leaver = Item<typeof people.listLeavers>;
export type Ticket = Item<typeof tickets.listTickets>;
export type TicketDetail = Result<typeof tickets.getTicket>;
export type Article = Item<typeof kb.listArticles>;
export type Change = Item<typeof changes.listChanges>;
export type Asset = Item<typeof assets.listAssets>;
export type TagSetup = Result<typeof assetTags.tagSetup>;
export type AssetDetail = Result<typeof assets.getAsset>;
export type Relationship = Item<typeof assets.listRelationships>;
export type License = Item<typeof licenses.listLicenses>;
export type LicenseDetail = Result<typeof licenses.getLicense>;
export type Vendor = Item<typeof finance.listVendors>;
export type Contract = Item<typeof finance.listContracts>;
export type Purchase = Item<typeof finance.listPurchases>;
export type BudgetSummary = Result<typeof finance.budgetSummary>;
export type DashboardData = Result<typeof dashboard.dashboard>;
export type KpiRegister = Result<typeof kpis.kpiRegister>;
export type KpiRow = KpiRegister["rows"][number];
export type Project = Item<typeof projects.listProjects>;
export type ProjectDetail = Result<typeof projects.getProject>;
export type ProjectPhase = ProjectDetail["phases"][number];
export type Risk = Item<typeof risk.listRisks>;
export type Vulnerability = Item<typeof risk.listVulnerabilities>;
export type NetworkStatus = Result<typeof monitoring.networkStatus>;
export type Device = NetworkStatus["devices"][number];
export type Alert = Item<typeof monitoring.listAlerts>;
export type WatchedPage = Item<typeof siteWatch.listPages>;
export type SiteAlert = WatchedPage["alerts"][number];
export type PageSnapshot = Result<typeof siteWatch.snapshot>;
export type TelephonyStatus = Result<typeof telephony.telephonyStatus>;
export type Phone = TelephonyStatus["phones"][number];
export type DailyChecklist = {
  date: string;
  items: Item<typeof dailyChecks.dailyChecklist>[];
  history: Item<typeof dailyChecks.dailyHistory>[];
};
export type MySummary = Result<typeof me.mySummary>;
export type IdCard = Item<typeof idCards.listCards>;
export type IdCardDetail = Result<typeof idCards.getCard>;
export type MyCardRequest = Result<typeof idCards.myCardRequest>;
export type MyCard = Result<typeof idCards.myCard>;
export type CardDesign = Result<typeof idCards.designInfo>;
export type MyTool = Item<typeof tools.myTools>;
export type ToolsOverview = Result<typeof tools.toolsOverview>;
export type EmailSettings = Result<typeof mailConfig.getEmailSettings>;
export type OutboxEmail = Item<typeof outbox.listOutbox>;
export type OutboxEmailDetail = Result<typeof outbox.getEmail>;
export type Attachment = Item<typeof attachments.listAttachments>;
export type FloorPlanSummary = Item<typeof floorPlans.listPlans>;
export type RoomEntry = Item<typeof rooms.roomList>;
export type PatchCheck = Item<typeof patches.listPatchChecks>;
export type FloorPlan = Result<typeof floorPlans.getPlan>;
export type Outlet = FloorPlan["outlets"][number];
export type AssetOnPlans = Result<typeof floorPlans.assetOnPlans>;

export type WorkstationCheckRow = Item<typeof workstationChecks.listWorkstationChecks>;
export type WorkstationCheck = Result<typeof workstationChecks.getWorkstationCheck>;
export type MyWorkstationCheck = Item<typeof workstationChecks.myWorkstationChecks>;
export type ChecklistItem = Item<typeof workstationChecks.workstationChecklist>;
export type ItFormRow = Item<typeof itForms.listItForms>;
export type ItFormRecord = Result<typeof itForms.getItForm>;

export type TeamTask = Item<typeof team.listTasks>;
export type TeamTaskDetail = Result<typeof team.getTask>;
export type TeamTaskEvent = TeamTaskDetail["events"][number];
export type TeamAssignee = Item<typeof team.listAssignees>;
export type TeamPlan = Item<typeof teamPlans.listPlans>;
export type TeamDashboard = Result<typeof teamPlans.teamDashboard>;
export type ReportsOverview = Result<typeof reports.reportsOverview>;
