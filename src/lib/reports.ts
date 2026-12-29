import type { Area } from "./permissions";

/** The report pages' groups, as the tiles show them. */
export const REPORT_CATEGORIES = ["overall", "service_desk", "infrastructure", "security", "management", "finance"] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_FORMATS = ["pdf", "xlsx"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/**
 * Every report there is: its group, and who may make it beyond IT (Team performance is the
 * manager's). `dated`: it covers the days chosen; the others are as things stand.
 */
export const REPORTS = [
  { key: "summary", category: "overall", dated: true },
  { key: "tickets", category: "service_desk", dated: true },
  { key: "changes", category: "service_desk", dated: true },
  { key: "workstation_checks", category: "service_desk", dated: true },
  { key: "it_forms", category: "service_desk", dated: true },
  { key: "knowledge", category: "service_desk", dated: true },
  { key: "assets", category: "infrastructure", dated: false },
  { key: "cmdb", category: "infrastructure", dated: false },
  { key: "software", category: "infrastructure", dated: false },
  { key: "network", category: "infrastructure", dated: true },
  { key: "telephony", category: "infrastructure", dated: true },
  { key: "website", category: "infrastructure", dated: true },
  { key: "risks", category: "security", dated: false },
  { key: "vulnerabilities", category: "security", dated: true },
  { key: "patches", category: "security", dated: true },
  { key: "projects", category: "management", dated: false },
  { key: "team", category: "management", dated: true, area: "manager" },
  { key: "people", category: "management", dated: true },
  { key: "kpis", category: "management", dated: true },
  { key: "finance", category: "finance", dated: true },
] as const satisfies readonly { key: string; category: ReportCategory; dated: boolean; area?: Area }[];

export type ReportKey = (typeof REPORTS)[number]["key"];
export const REPORT_KEYS = REPORTS.map((r) => r.key) as ReportKey[];
export const reportArea = (key: ReportKey): Area => (REPORTS.find((r) => r.key === key) as { area?: Area }).area ?? "it";
