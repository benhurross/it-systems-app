"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BarChart3, CalendarCheck, Download, FileBarChart, FileSpreadsheet, FileText, Headset, Landmark, LayoutDashboard, Server, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import type { ReportsOverview } from "@/lib/api-types";
import { addDays, isoDate } from "@/lib/dates";
import { REPORT_CATEGORIES, REPORTS, type ReportCategory, type ReportFormat, type ReportKey } from "@/lib/reports";

const ICONS: Record<ReportCategory, LucideIcon> = {
  overall: LayoutDashboard,
  service_desk: Headset,
  infrastructure: Server,
  security: ShieldCheck,
  management: Users,
  finance: Landmark,
};

const PERIODS = ["thisMonth", "lastMonth", "thisQuarter", "lastQuarter", "thisYear", "lastYear", "custom"] as const;
type Period = (typeof PERIODS)[number];

/** The days a quick choice covers, counted from today. */
function periodRange(period: Exclude<Period, "custom">, today = isoDate()) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const monthStart = `${today.slice(0, 8)}01`;
  const pad = (n: number) => String(n).padStart(2, "0");
  const quarterStart = (y: number, q: number) => `${y}-${pad((q - 1) * 3 + 1)}-01`;
  const q = Math.ceil(month / 3);
  switch (period) {
    case "thisMonth":
      return { from: monthStart, to: today };
    case "lastMonth": {
      const end = addDays(monthStart, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
    case "thisQuarter":
      return { from: quarterStart(year, q), to: today };
    case "lastQuarter": {
      const [y, lq] = q === 1 ? [year - 1, 4] : [year, q - 1];
      return { from: quarterStart(y, lq), to: addDays(lq === 4 ? `${y + 1}-01-01` : quarterStart(y, lq + 1), -1) };
    }
    case "thisYear":
      return { from: `${year}-01-01`, to: today };
    case "lastYear":
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  }
}

const fileUrl = (key: ReportKey, range: { from: string; to: string }, format: ReportFormat) =>
  `/api/reports/${key}?from=${range.from}&to=${range.to}&format=${format}`;

export default function ReportsPage() {
  const t = useTranslations("reports");
  const format = useFormat();
  const { data, isLoading } = useApi<ReportsOverview>("/reports");
  const [period, setPeriod] = useState<Period>("thisMonth");
  const [custom, setCustom] = useState(() => periodRange("thisMonth"));
  const [open, setOpen] = useState<ReportCategory | null>(null);
  const ids = useId();
  const range = period === "custom" ? custom : periodRange(period);
  const valid = !!range.from && !!range.to && range.from <= range.to;
  const available = new Set(data?.available ?? []);
  const countIn = (c: ReportCategory) => REPORTS.filter((r) => r.category === c && available.has(r.key)).length;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("stats.available")} value={isLoading ? "…" : format.number(available.size)} icon={FileBarChart} />
        <StatCard label={t("stats.today")} value={isLoading ? "…" : format.number(data?.today ?? 0)} icon={CalendarCheck} />
        <StatCard label={t("stats.month")} value={isLoading ? "…" : format.number(data?.thisMonth ?? 0)} icon={BarChart3} />
      </div>

      <Card className="mb-6 py-4">
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-period`}>{t("period")}</Label>
            <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger id={`${ids}-period`} className="w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {t(`periods.${p}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {period === "custom" ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${ids}-from`}>{t("from")}</Label>
                <Input id={`${ids}-from`} type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="w-44" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${ids}-to`}>{t("to")}</Label>
                <Input id={`${ids}-to`} type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="w-44" />
              </div>
            </>
          ) : (
            <p className="pb-2 text-sm text-muted-foreground" data-report-range>
              {format.date(range.from)} – {format.date(range.to)}
            </p>
          )}
          {!valid && <p className="pb-2 text-sm text-danger">{t("badRange")}</p>}
        </CardContent>
      </Card>

      <h2 className="mb-3 text-lg font-semibold">{t("categoriesTitle")}</h2>
      <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REPORT_CATEGORIES.filter((c) => isLoading || countIn(c) > 0).map((c) => {
          const Icon = ICONS[c];
          return (
            <button
              key={c}
              type="button"
              onClick={() => setOpen(c)}
              aria-haspopup="dialog"
              className="group flex items-center gap-3 rounded-xl border bg-card p-4 text-start transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t(`categories.${c}`)}</span>
                <span className="block text-xs text-muted-foreground">{isLoading ? "…" : t("count", { count: countIn(c) })}</span>
              </span>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
            </button>
          );
        })}
      </div>

      <h2 className="mb-3 text-lg font-semibold">{t("recentTitle")}</h2>
      <Card className="py-0">
        {isLoading ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : !data?.recent.length ? (
          <p className="p-6 text-sm text-muted-foreground">{t("noRecent")}</p>
        ) : (
          <Table data-recent-reports>
            <TableHeader>
              <TableRow>
                <TableHead>{t("columns.report")}</TableHead>
                <TableHead>{t("columns.period")}</TableHead>
                <TableHead>{t("columns.made")}</TableHead>
                <TableHead>{t("columns.by")}</TableHead>
                <TableHead className="text-end">{t("columns.download")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.recent.map((run) => {
                const dated = REPORTS.find((r) => r.key === run.report)?.dated;
                return (
                  <TableRow key={run.id}>
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-2">
                        {run.format === "pdf" ? <FileText className="size-4 text-muted-foreground" /> : <FileSpreadsheet className="size-4 text-muted-foreground" />}
                        {t(`items.${run.report}.name`)}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{dated ? `${format.date(run.from)} – ${format.date(run.to)}` : t("asAt", { date: format.date(run.to) })}</TableCell>
                    <TableCell className="text-muted-foreground">{format.dateTime(run.createdAt)}</TableCell>
                    <TableCell className="text-muted-foreground">{run.userName}</TableCell>
                    <TableCell className="text-end">
                      <Button variant="ghost" size="icon-sm" asChild>
                        <a href={fileUrl(run.report, run, run.format as ReportFormat)} download aria-label={t("again", { name: t(`items.${run.report}.name`) })}>
                          <Download />
                        </a>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {open && <CategorySheet category={open} range={range} valid={valid} available={available} onClose={() => setOpen(null)} />}
    </>
  );
}

function CategorySheet({
  category,
  range,
  valid,
  available,
  onClose,
}: {
  category: ReportCategory;
  range: { from: string; to: string };
  valid: boolean;
  available: Set<ReportKey>;
  onClose: () => void;
}) {
  const t = useTranslations("reports");
  const locale = useLocale();
  const format = useFormat();
  const queries = useQueryClient();
  // The file downloads on its own; the list of recent reports is read again once it is made.
  const made = () => window.setTimeout(() => queries.invalidateQueries({ queryKey: ["/reports"] }), 2500);
  return (
    <Sheet open onOpenChange={(value) => !value && onClose()}>
      <SheetContent side={locale === "ar" ? "left" : "right"} className="overflow-y-auto data-[side=left]:sm:max-w-lg data-[side=right]:sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{t(`categories.${category}`)}</SheetTitle>
          <SheetDescription>{t("sheetHint", { from: format.date(range.from), to: format.date(range.to) })}</SheetDescription>
        </SheetHeader>
        <ul className="space-y-3 px-4 pb-6">
          {REPORTS.filter((r) => r.category === category && available.has(r.key)).map((r) => (
            <li key={r.key} className="space-y-2 rounded-xl border p-4" data-report={r.key}>
              <div>
                <h3 className="font-semibold">{t(`items.${r.key}.name`)}</h3>
                <p className="text-sm text-muted-foreground">{t(`items.${r.key}.description`)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{r.dated ? t("coversPeriod") : t("asItStands")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(["pdf", "xlsx"] as const).map((f) =>
                  valid ? (
                    <Button key={f} variant={f === "pdf" ? "default" : "outline"} size="sm" asChild>
                      <a href={fileUrl(r.key, range, f)} download onClick={made} aria-label={t(`download.${f}Of`, { name: t(`items.${r.key}.name`) })}>
                        {f === "pdf" ? <FileText /> : <FileSpreadsheet />}
                        {t(`download.${f}`)}
                      </a>
                    </Button>
                  ) : (
                    <Button key={f} variant="outline" size="sm" disabled>
                      {t(`download.${f}`)}
                    </Button>
                  ),
                )}
              </div>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
