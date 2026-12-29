import type { ReportKey } from "@/lib/reports";
import type { Range, ReportDoc } from "./types";
import { financeReport } from "./builders/finance";
import { assetsReport, cmdbReport, networkReport, softwareReport, telephonyReport, websiteReport } from "./builders/infrastructure";
import { kpisReport, peopleReport, projectsReport, teamReport } from "./builders/management";
import { summaryReport } from "./builders/overall";
import { patchesReport, risksReport, vulnerabilitiesReport } from "./builders/security";
import { changesReport, itFormsReport, knowledgeReport, ticketsReport, workstationReport } from "./builders/service-desk";

/** What makes each report. */
export const BUILDERS: Record<ReportKey, (range: Range) => Promise<ReportDoc>> = {
  summary: summaryReport,
  tickets: ticketsReport,
  changes: changesReport,
  workstation_checks: workstationReport,
  it_forms: itFormsReport,
  knowledge: knowledgeReport,
  assets: assetsReport,
  cmdb: cmdbReport,
  software: softwareReport,
  network: networkReport,
  telephony: telephonyReport,
  website: websiteReport,
  risks: risksReport,
  vulnerabilities: vulnerabilitiesReport,
  patches: patchesReport,
  projects: projectsReport,
  team: teamReport,
  people: peopleReport,
  kpis: kpisReport,
  finance: financeReport,
};
