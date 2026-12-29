import type { Block, Range, ReportDoc, Stat } from "../types";
import { stats, note } from "../types";
import { financeReport } from "./finance";
import { assetsReport, networkReport, softwareReport, websiteReport } from "./infrastructure";
import { peopleReport, projectsReport } from "./management";
import { patchesReport, risksReport, vulnerabilitiesReport } from "./security";
import { changesReport, ticketsReport } from "./service-desk";

/** The figures a report opens with, picked by their labels, in the order asked. */
function pick(doc: ReportDoc, labels: string[]): Stat[] {
  const all = doc.blocks.flatMap((b: Block) => (b.kind === "stats" ? b.stats : []));
  return labels.map((l) => all.find((s) => s.label === l)).filter((s): s is Stat => !!s);
}

/** The month (or any days) of IT on one page or two: each area's headline figures, from its own report. */
export async function summaryReport(r: Range): Promise<ReportDoc> {
  const [tickets, changes, assets, software, network, website, risks, vulns, patches, projects, people, finance] = await Promise.all([
    ticketsReport(r),
    changesReport(r),
    assetsReport(r),
    softwareReport(r),
    networkReport(r),
    websiteReport(r),
    risksReport(r),
    vulnerabilitiesReport(r),
    patchesReport(r),
    projectsReport(r),
    peopleReport(r),
    financeReport(r),
  ]);
  return {
    title: "IT summary",
    blocks: [
      stats("Service desk", [
        ...pick(tickets, ["Tickets opened", "Tickets resolved", "Resolved within SLA", "Average time to resolve", "Satisfaction", "Open now", "Overdue now"]),
        ...pick(changes, ["Implemented"]).map((s) => ({ ...s, label: "Changes implemented" })),
      ]),
      stats("Infrastructure", [
        ...pick(network, ["Average availability", "Outages"]).map((s) => ({ ...s, label: `Network: ${s.label.toLowerCase()}` })),
        ...pick(website, ["Alerts in the period"]).map((s) => ({ ...s, label: "Website alerts" })),
        ...pick(assets, ["Assets (not retired)", "Out of warranty", "Out of support or end of life"]),
        ...pick(software, ["Over-deployed", "Expiring within 90 days"]).map((s) => ({ ...s, label: `Licences ${s.label.toLowerCase()}` })),
      ]),
      stats("Security", [
        ...pick(risks, ["Open risks", "Critical", "High"]).map((s) => (s.label === "Open risks" ? s : { ...s, label: `${s.label} risks` })),
        ...pick(vulns, ["Open vulnerabilities", "Critical or high open", "Past their fix-by date"]).map((s) => (s.label === "Open vulnerabilities" ? s : { ...s, label: `Vulnerabilities: ${s.label.toLowerCase()}` })),
        ...pick(patches, ["Patched or up to date", "Patches pending"]).map((s) => ({ ...s, label: `Servers: ${s.label.toLowerCase()}` })),
      ]),
      stats("Projects and people", [
        ...pick(projects, ["Active", "Completed", "Past their due date", "At risk or off track"]).map((s) => ({ ...s, label: `Projects ${s.label.toLowerCase()}` })),
        ...pick(people, ["New joiners starting", "Leavers", "Onboarding still open", "Offboarding still open"]),
      ]),
      ...finance.blocks.filter((b) => b.kind === "stats"),
      note("Each figure comes from its own report, which has the detail behind it."),
    ],
  };
}
