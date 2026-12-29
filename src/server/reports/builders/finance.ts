import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { contracts, purchases, vendors } from "@/server/db/schema";
import { addDays } from "@/lib/dates";
import { COMMITTED, fiscalYearOf } from "@/lib/finance";
import { getSetting } from "@/server/settings";
import { budgetSummary } from "@/server/services/finance";
import { date, num, pct, sar, words } from "../format";
import { note, stats, table, type Range, type ReportDoc } from "../types";
import { asOf, labels, within } from "./common";

export async function financeReport(r: Range): Promise<ReportDoc> {
  const { fiscalYearStartMonth } = await getSetting("organisation");
  const fiscalYear = fiscalYearOf(r.to, fiscalYearStartMonth);
  const [budget, buys, deals, label] = await Promise.all([
    budgetSummary(fiscalYear),
    db.select({ p: purchases, vendor: vendors.name }).from(purchases).leftJoin(vendors, eq(vendors.id, purchases.vendorId)),
    db.select({ c: contracts, vendor: vendors.name }).from(contracts).leftJoin(vendors, eq(vendors.id, contracts.vendorId)),
    labels(),
  ]);
  const today = asOf(r);
  const total = budget.lines.reduce((n, l) => n + l.budget, 0);
  const committed = budget.lines.reduce((n, l) => n + l.committed, 0);
  // A purchase counts on the day it was decided; one still asked for, on the day it was asked.
  const inRange = buys.filter((x) => within(x.p.decidedAt ?? x.p.createdAt, r));
  const spent = inRange.filter((x) => COMMITTED.includes(x.p.status));
  const renewing = deals.filter((x) => x.c.endDate >= today && x.c.endDate <= addDays(today, 90));
  const byVendor = [...new Set(spent.map((x) => x.vendor ?? "—"))]
    .map((v) => {
      const mine = spent.filter((x) => (x.vendor ?? "—") === v);
      return [v, mine.length, mine.reduce((n, x) => n + x.p.amount, 0)] as [string, number, number];
    })
    .sort((a, b) => b[2] - a[2]);
  return {
    title: "IT finance",
    blocks: [
      stats(`Fiscal year ${fiscalYear}`, [
        { label: "Budget", value: sar(total) },
        { label: "Committed", value: sar(committed), note: pct(committed, total) },
        { label: "Left", value: sar(total - committed), tone: committed > total ? "bad" : "good" },
        { label: "Categories over budget", value: num(budget.lines.filter((l) => l.over).length), tone: budget.lines.some((l) => l.over) ? "bad" : "good" },
      ]),
      stats("In the period", [
        { label: "Purchases approved or bought", value: num(spent.length) },
        { label: "Their value", value: sar(spent.reduce((n, x) => n + x.p.amount, 0)) },
        { label: "Waiting for approval", value: num(buys.filter((x) => x.p.status === "requested").length) },
        { label: "Contracts ending within 90 days", value: num(renewing.length), tone: renewing.length ? "warn" : undefined },
      ]),
      table({
        title: `Budget by category, fiscal year ${fiscalYear}`,
        columns: [{ label: "Category", weight: 3 }, { label: "Budget", numeric: true }, { label: "Contracts", numeric: true }, { label: "Purchases", numeric: true }, { label: "Committed", numeric: true }, { label: "Used", numeric: true }],
        rows: budget.lines.map((l) => [label("budget_category", l.category), sar(l.budget), sar(l.contracts), sar(l.purchases), sar(l.committed), l.utilisation === null ? "—" : `${num(l.utilisation * 100)}%${l.over ? " (over)" : ""}`]),
      }),
      table({ title: "Spending by vendor, in the period", columns: [{ label: "Vendor", weight: 3 }, { label: "Purchases", numeric: true }, { label: "Value", numeric: true }], rows: byVendor.map(([v, n, amount]) => [v, n, sar(amount)]) }),
      table({
        title: "Purchases in the period",
        columns: [{ label: "Item", weight: 3.5 }, { label: "Category", weight: 2 }, { label: "Vendor", weight: 2 }, { label: "Quantity", numeric: true }, { label: "Value", numeric: true }, { label: "Status", weight: 1.3 }, { label: "Date", weight: 1.5 }],
        rows: inRange
          .sort((a, b) => (a.p.decidedAt ?? a.p.createdAt).getTime() - (b.p.decidedAt ?? b.p.createdAt).getTime())
          .map((x) => [x.p.title, label("budget_category", x.p.category), x.vendor ?? "—", x.p.quantity, sar(x.p.amount), words(x.p.status), date(x.p.decidedAt ?? x.p.createdAt)]),
      }),
      table({
        title: "Contracts ending within 90 days",
        columns: [{ label: "Contract", weight: 3.5 }, { label: "Vendor", weight: 2 }, { label: "Ends", weight: 1.5 }, { label: "Renews by itself", weight: 1.5 }, { label: "Annual cost", numeric: true }],
        rows: renewing.sort((a, b) => a.c.endDate.localeCompare(b.c.endDate)).map((x) => [x.c.title, x.vendor ?? "—", date(x.c.endDate), x.c.autoRenew ? "Yes" : "No", sar(x.c.annualCost)]),
        empty: "No contract ends within 90 days.",
      }),
      note("Committed: contracts' cost falling in the fiscal year, and purchases approved, ordered or received in it."),
    ],
  };
}
