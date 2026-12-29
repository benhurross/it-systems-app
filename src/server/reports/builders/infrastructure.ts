import { and, count, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { alerts, assets, employees, licenseInstalls, licenses, monitorChecks, pageChecks, phoneChecks, phones, relationships, siteAlerts, vendors, watchedPages } from "@/server/db/schema";
import { addDays, daysBetween, hoursBetween, isoDate } from "@/lib/dates";
import { licenseState } from "@/lib/licenses";
import { average, countBy, date, dateTime, duration, num, pct, sar, words } from "../format";
import { note, stats, table, type Range, type ReportDoc } from "../types";
import { asOf, labels, within } from "./common";

/** The range as moments: from the first day's start to the last day's end, in Riyadh (UTC+3). */
const bounds = (r: Range) => ({ start: new Date(`${r.from}T00:00:00+03:00`), end: new Date(`${r.to}T23:59:59.999+03:00`) });

export async function assetsReport(r: Range): Promise<ReportDoc> {
  const [rows, label] = await Promise.all([
    db.select({ a: assets, holder: employees.name }).from(assets).leftJoin(employees, eq(employees.id, assets.assignedTo)),
    labels(),
  ]);
  const today = asOf(r);
  const live = rows.filter((x) => x.a.status !== "retired");
  const expired = live.filter((x) => x.a.warrantyEnd && x.a.warrantyEnd < today);
  const ending = live.filter((x) => x.a.warrantyEnd && x.a.warrantyEnd >= today && x.a.warrantyEnd <= addDays(today, 90));
  const unsupported = live.filter((x) => x.a.supportStatus === "end_of_support" || x.a.supportStatus === "end_of_life");
  const byType = [...new Set(live.map((x) => x.a.type))]
    .map((type) => {
      const mine = live.filter((x) => x.a.type === type);
      return [label("asset_type", type), mine.length, mine.filter((x) => x.a.status === "in_use").length, mine.filter((x) => x.a.status === "in_stock").length, mine.filter((x) => x.a.status === "in_repair").length];
    })
    .sort((a, b) => (b[1] as number) - (a[1] as number));
  return {
    title: "Asset inventory",
    blocks: [
      stats(undefined, [
        { label: "Assets (not retired)", value: num(live.length) },
        { label: "In use", value: num(live.filter((x) => x.a.status === "in_use").length) },
        { label: "In stock", value: num(live.filter((x) => x.a.status === "in_stock").length) },
        { label: "In repair", value: num(live.filter((x) => x.a.status === "in_repair").length) },
        { label: "Added in the period", value: num(rows.filter((x) => within(x.a.createdAt, r)).length) },
        { label: "Out of warranty", value: num(expired.length), tone: expired.length ? "warn" : undefined },
        { label: "Warranty ends within 90 days", value: num(ending.length) },
        { label: "Out of support or end of life", value: num(unsupported.length), tone: unsupported.length ? "bad" : undefined },
      ]),
      table({ title: "By type", columns: [{ label: "Type", weight: 3 }, { label: "Total", numeric: true }, { label: "In use", numeric: true }, { label: "In stock", numeric: true }, { label: "In repair", numeric: true }], rows: byType }),
      table({ title: "By location", columns: [{ label: "Location", weight: 3 }, { label: "Assets", numeric: true }], rows: countBy(live, (x) => label("location", x.a.location)) }),
      table({ title: "By category", columns: [{ label: "Category", weight: 3 }, { label: "Assets", numeric: true }], rows: countBy(live, (x) => label("asset_category", x.a.category)) }),
      table({
        title: "Warranty ending or ended",
        columns: [{ label: "Tag", weight: 1.3 }, { label: "Type", weight: 1.6 }, { label: "Model", weight: 2.5 }, { label: "Assigned to", weight: 2.4 }, { label: "Location", weight: 2 }, { label: "Warranty end", weight: 1.6 }],
        rows: [...expired, ...ending]
          .sort((a, b) => a.a.warrantyEnd!.localeCompare(b.a.warrantyEnd!))
          .map((x) => [x.a.name, label("asset_type", x.a.type), [label("manufacturer", x.a.manufacturer), x.a.model].filter((v) => v && v !== "—").join(" "), x.holder ?? "—", label("location", x.a.location), date(x.a.warrantyEnd)]),
        empty: "No warranty ends within 90 days.",
      }),
      table({
        title: "Out of support or end of life",
        columns: [{ label: "Tag", weight: 1.3 }, { label: "Type", weight: 1.6 }, { label: "Model", weight: 2.5 }, { label: "Operating system", weight: 2 }, { label: "Support", weight: 1.6 }, { label: "Assigned to", weight: 2.4 }],
        rows: unsupported.map((x) => [x.a.name, label("asset_type", x.a.type), x.a.model ?? "—", x.a.os ? label("operating_system", x.a.os) : "—", words(x.a.supportStatus), x.holder ?? "—"]),
        empty: "Every asset is supported.",
      }),
    ],
  };
}

export async function cmdbReport(): Promise<ReportDoc> {
  const [items, links, label] = await Promise.all([db.select().from(assets), db.select().from(relationships), labels()]);
  const name = new Map(items.map((a) => [a.id, a.name]));
  const linked = new Set(links.flatMap((l) => [l.sourceId, l.targetId]));
  const critical = items.filter((a) => a.status !== "retired" && (a.criticality === "high" || a.criticality === "critical"));
  return {
    title: "CMDB: configuration items and their relationships",
    blocks: [
      stats(undefined, [
        { label: "Configuration items", value: num(items.filter((a) => a.status !== "retired").length) },
        { label: "Relationships", value: num(links.length) },
        { label: "Items with relationships", value: num(linked.size) },
        { label: "High or critical items", value: num(critical.length) },
      ]),
      table({ title: "Relationships by kind", columns: [{ label: "Kind", weight: 3 }, { label: "Relationships", numeric: true }], rows: countBy(links, (l) => words(l.type)) }),
      table({
        title: "High and critical items",
        columns: [{ label: "Item", weight: 2 }, { label: "Category", weight: 2.5 }, { label: "Criticality", weight: 1.3 }, { label: "Depends on", weight: 3 }, { label: "Needed by", weight: 3 }],
        rows: critical.map((a) => [
          a.name,
          label("asset_category", a.category),
          words(a.criticality),
          links.filter((l) => l.sourceId === a.id).map((l) => name.get(l.targetId)).join(", ") || "—",
          links.filter((l) => l.targetId === a.id).map((l) => name.get(l.sourceId)).join(", ") || "—",
        ]),
      }),
      table({
        title: "All relationships",
        columns: [{ label: "Item", weight: 2 }, { label: "Relationship", weight: 1.5 }, { label: "Item", weight: 2 }],
        rows: links.map((l) => [name.get(l.sourceId) ?? "—", words(l.type), name.get(l.targetId) ?? "—"]),
      }),
      note("The CMDB as it stands today."),
    ],
  };
}

export async function softwareReport(r: Range): Promise<ReportDoc> {
  const [rows, installs] = await Promise.all([
    db.select({ l: licenses, vendor: vendors.name }).from(licenses).leftJoin(vendors, eq(vendors.id, licenses.vendorId)),
    db.select({ licenseId: licenseInstalls.licenseId, n: count() }).from(licenseInstalls).groupBy(licenseInstalls.licenseId),
  ]);
  const today = asOf(r);
  const used = new Map(installs.map((i) => [i.licenseId, i.n]));
  const list = rows.map((x) => ({ ...x, installs: used.get(x.l.id) ?? 0, state: licenseState(x.l, used.get(x.l.id) ?? 0, today) }));
  const seats = list.reduce((n, x) => n + x.l.seats, 0);
  const inUse = list.reduce((n, x) => n + x.installs, 0);
  const soon = list.filter((x) => x.l.expiryDate && x.l.expiryDate >= today && daysBetween(today, x.l.expiryDate) <= 90);
  return {
    title: "Software and licences",
    blocks: [
      stats(undefined, [
        { label: "Licences", value: num(list.length) },
        { label: "Seats owned", value: num(seats) },
        { label: "Seats in use", value: num(inUse), note: pct(inUse, seats) },
        { label: "Compliant", value: pct(list.filter((x) => x.state === "compliant" || x.state === "expiring").length, list.length) },
        { label: "Over-deployed", value: num(list.filter((x) => x.state === "over_deployed").length), tone: list.some((x) => x.state === "over_deployed") ? "bad" : "good" },
        { label: "Expired", value: num(list.filter((x) => x.state === "expired").length), tone: list.some((x) => x.state === "expired") ? "bad" : undefined },
        { label: "Expiring within 90 days", value: num(soon.length), tone: soon.length ? "warn" : undefined },
        { label: "Cost of the licences", value: sar(list.reduce((n, x) => n + (x.l.cost ?? 0), 0)) },
      ]),
      table({
        title: "Licences",
        columns: [{ label: "Product", weight: 3 }, { label: "Vendor", weight: 2 }, { label: "Type", weight: 1.4 }, { label: "Seats", numeric: true }, { label: "In use", numeric: true }, { label: "Expires", weight: 1.5 }, { label: "State", weight: 1.5 }],
        rows: list.sort((a, b) => a.l.product.localeCompare(b.l.product)).map((x) => [x.l.product, x.vendor ?? "—", words(x.l.type), x.l.seats, x.installs, x.l.expiryDate ? date(x.l.expiryDate) : "No expiry", words(x.state)]),
      }),
      table({
        title: "Expiring within 90 days",
        columns: [{ label: "Product", weight: 3 }, { label: "Vendor", weight: 2 }, { label: "Expires", weight: 1.5 }, { label: "Cost", numeric: true }],
        rows: soon.map((x) => [x.l.product, x.vendor ?? "—", date(x.l.expiryDate), sar(x.l.cost)]),
        empty: "No licence expires within 90 days.",
      }),
    ],
  };
}

export async function networkReport(r: Range): Promise<ReportDoc> {
  const { start, end } = bounds(r);
  const [devices, checks, outages, label] = await Promise.all([
    db.select().from(assets).where(sql`${assets.monitorMethod} <> 'none'`),
    db
      .select({ assetId: monitorChecks.assetId, checks: count(), up: sql<number>`count(*) filter (where ${monitorChecks.up})`.mapWith(Number), latency: sql<number | null>`round(avg(${monitorChecks.latencyMs}))::int`, first: sql<Date>`min(${monitorChecks.checkedAt})` })
      .from(monitorChecks)
      .where(and(gte(monitorChecks.checkedAt, start), lte(monitorChecks.checkedAt, end)))
      .groupBy(monitorChecks.assetId),
    db.select({ alert: alerts, name: assets.name }).from(alerts).innerJoin(assets, eq(assets.id, alerts.assetId)),
    labels(),
  ]);
  const inRange = outages.filter(({ alert: a }) => a.openedAt <= end && (a.resolvedAt ?? new Date()) >= start);
  const per = devices.map((d) => {
    const c = checks.find((x) => x.assetId === d.id);
    const mine = inRange.filter((o) => o.alert.assetId === d.id && o.alert.kind === "down");
    const downHours = mine.reduce((n, o) => n + hoursBetween(o.alert.openedAt < start ? start : o.alert.openedAt, (o.alert.resolvedAt ?? new Date()) > end ? end : (o.alert.resolvedAt ?? new Date())), 0);
    return { d, availability: c && c.checks ? c.up / c.checks : null, latency: c?.latency ?? null, outages: mine.length, downHours };
  });
  const measured = per.filter((p) => p.availability !== null);
  const earliest = checks.reduce<Date | null>((m, c) => (m === null || new Date(c.first) < m ? new Date(c.first) : m), null);
  return {
    title: "Network availability",
    blocks: [
      stats(undefined, [
        { label: "Devices watched", value: num(devices.length) },
        { label: "Average availability", value: measured.length ? `${num((average(measured.map((p) => p.availability!))! * 100))}%` : "—" },
        { label: "Outages", value: num(inRange.filter((o) => o.alert.kind === "down").length), tone: inRange.some((o) => o.alert.kind === "down") ? "bad" : "good" },
        { label: "Slow-response alerts", value: num(inRange.filter((o) => o.alert.kind === "degraded").length) },
        { label: "Time down, all devices", value: duration(per.reduce((n, p) => n + p.downHours, 0)) },
        { label: "Down now", value: num(devices.filter((d) => d.monitorStatus === "down").length), tone: devices.some((d) => d.monitorStatus === "down") ? "bad" : "good" },
      ]),
      table({
        title: "Devices, least available first",
        columns: [{ label: "Device", weight: 2 }, { label: "Category", weight: 2 }, { label: "Location", weight: 2 }, { label: "Availability", numeric: true }, { label: "Average response", numeric: true }, { label: "Outages", numeric: true }, { label: "Time down", numeric: true }],
        rows: per
          .sort((a, b) => (a.availability ?? 2) - (b.availability ?? 2) || b.outages - a.outages)
          .map((p) => [p.d.name, label("asset_category", p.d.category), label("location", p.d.location), p.availability === null ? "—" : `${num(p.availability * 100)}%`, p.latency === null ? "—" : `${num(p.latency)} ms`, p.outages, duration(p.downHours || null)]),
      }),
      table({
        title: "Outages and slow responses",
        columns: [{ label: "Device", weight: 2 }, { label: "Kind", weight: 1.3 }, { label: "Began", weight: 2 }, { label: "Ended", weight: 2 }, { label: "Lasted", numeric: true }],
        rows: inRange
          .sort((a, b) => a.alert.openedAt.getTime() - b.alert.openedAt.getTime())
          .map((o) => [o.name, o.alert.kind === "down" ? "Down" : "Slow", dateTime(o.alert.openedAt), o.alert.resolvedAt ? dateTime(o.alert.resolvedAt) : "Still open", duration(hoursBetween(o.alert.openedAt, o.alert.resolvedAt ?? new Date()))]),
        empty: "No outage in the period.",
      }),
      note(
        `Availability is the share of checks a device answered. Checks are kept for a set number of days (Settings → Monitoring)${earliest && isoDate(earliest) > r.from ? `; this period's go back to ${date(earliest)}` : ""}.`,
      ),
    ],
  };
}

export async function telephonyReport(r: Range): Promise<ReportDoc> {
  const { start, end } = bounds(r);
  const [list, checks] = await Promise.all([
    db.select().from(phones),
    db
      .select({ phoneId: phoneChecks.phoneId, checks: count(), online: sql<number>`count(*) filter (where ${phoneChecks.online})`.mapWith(Number) })
      .from(phoneChecks)
      .where(and(gte(phoneChecks.checkedAt, start), lte(phoneChecks.checkedAt, end)))
      .groupBy(phoneChecks.phoneId),
  ]);
  const per = list.map((p) => {
    const c = checks.find((x) => x.phoneId === p.id);
    return { p, availability: c && c.checks ? c.online / c.checks : null };
  });
  const measured = per.filter((x) => x.availability !== null);
  return {
    title: "Telephony",
    blocks: [
      stats(undefined, [
        { label: "Extensions", value: num(list.length) },
        { label: "Online now", value: num(list.filter((p) => p.state === "online").length) },
        { label: "Not answering now", value: num(list.filter((p) => p.state === "unreachable").length), tone: list.some((p) => p.state === "unreachable") ? "warn" : undefined },
        { label: "Not registered now", value: num(list.filter((p) => p.state === "offline").length) },
        { label: "Important phones", value: num(list.filter((p) => p.important).length) },
        { label: "Average availability", value: measured.length ? `${num(average(measured.map((x) => x.availability!))! * 100)}%` : "—" },
      ]),
      table({
        title: "Extensions, least available first",
        columns: [{ label: "Extension", weight: 1.2 }, { label: "Name", weight: 3 }, { label: "Address", weight: 2 }, { label: "Important", weight: 1.2 }, { label: "Now", weight: 1.6 }, { label: "Availability", numeric: true }, { label: "Last seen", weight: 2 }],
        rows: per
          .sort((a, b) => (a.availability ?? 2) - (b.availability ?? 2) || a.p.extension.localeCompare(b.p.extension, undefined, { numeric: true }))
          .map((x) => [x.p.extension, x.p.name || "—", x.p.ip ?? "—", x.p.important ? "Yes" : "", x.p.state === "unreachable" ? "Not answering" : words(x.p.state), x.availability === null ? "—" : `${num(x.availability * 100)}%`, dateTime(x.p.lastSeenAt)]),
        empty: "The phone system is not read yet (Settings → Telephony).",
      }),
      note("Availability is the share of the phone system's readings, a minute apart, in which a phone was registered and answering. Readings are kept for 30 days."),
    ],
  };
}

export async function websiteReport(r: Range): Promise<ReportDoc> {
  const { start, end } = bounds(r);
  const [pages, checks, raised] = await Promise.all([
    db.select().from(watchedPages),
    db
      .select({ pageId: pageChecks.pageId, checks: count(), ok: sql<number>`count(*) filter (where ${pageChecks.httpStatus} between 200 and 399)`.mapWith(Number), latency: sql<number | null>`round(avg(${pageChecks.latencyMs}))::int` })
      .from(pageChecks)
      .where(and(gte(pageChecks.checkedAt, start), lte(pageChecks.checkedAt, end)))
      .groupBy(pageChecks.pageId),
    db.select().from(siteAlerts),
  ]);
  const name = new Map(pages.map((p) => [p.id, p.name]));
  const inRange = raised.filter((a) => a.openedAt <= end && (a.resolvedAt ?? new Date()) >= start);
  return {
    title: "Website watch",
    blocks: [
      stats(undefined, [
        { label: "Pages watched", value: num(pages.filter((p) => p.enabled).length) },
        { label: "Alerts in the period", value: num(inRange.length), tone: inRange.length ? "warn" : "good" },
        { label: "Critical or high", value: num(inRange.filter((a) => a.severity === "critical" || a.severity === "high").length), tone: inRange.some((a) => a.severity === "critical" || a.severity === "high") ? "bad" : undefined },
        { label: "Still open", value: num(raised.filter((a) => a.status !== "resolved").length) },
      ]),
      table({
        title: "Pages",
        columns: [{ label: "Page", weight: 2 }, { label: "Address", weight: 3 }, { label: "Reachable", numeric: true }, { label: "Average response", numeric: true }, { label: "Now", weight: 1.3 }, { label: "Certificate ends", weight: 1.6 }],
        rows: pages.map((p) => {
          const c = checks.find((x) => x.pageId === p.id);
          return [p.name, p.url, c && c.checks ? pct(c.ok, c.checks) : "—", c?.latency ? `${num(c.latency)} ms` : "—", words(p.status), date(p.certValidTo)];
        }),
        empty: "No page is watched yet.",
      }),
      table({
        title: "Alerts",
        columns: [{ label: "Page", weight: 2 }, { label: "What was found", weight: 3 }, { label: "Severity", weight: 1.2 }, { label: "Raised", weight: 2 }, { label: "Status", weight: 1.4 }, { label: "Acknowledged by", weight: 2 }],
        rows: inRange
          .sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime())
          .map((a) => [name.get(a.pageId) ?? "—", words(a.kind), words(a.severity), dateTime(a.openedAt), words(a.status), a.acknowledgedByName ?? "—"]),
        empty: "No alert in the period.",
      }),
      note("Reachable is the share of checks the page answered. Checks are kept for 90 days."),
    ],
  };
}

