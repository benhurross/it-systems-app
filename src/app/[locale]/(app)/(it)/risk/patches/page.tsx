"use client";

import { CalendarCheck, FileUp, Paperclip, Plus, RotateCw, ShieldCheck, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { columnHelper, DataTable } from "@/components/data-table";
import { ImportPatchesDialog, PatchDialog } from "@/components/risk/patch-dialogs";
import { RiskHeader } from "@/components/risk/risk-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge, type Tone } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link } from "@/i18n/navigation";
import type { PatchCheck } from "@/lib/api-types";
import { PATCH_STATUSES, type PatchPostCheck, type PatchStatus } from "@/lib/domain";

const col = columnHelper<PatchCheck>();
const PATCH_TONE: Record<PatchStatus, Tone> = { pending: "warning", in_progress: "info", completed: "success", up_to_date: "success", failed: "danger" };
const POST_TONE: Record<PatchPostCheck, Tone> = { healthy: "success", pending: "warning", issue: "danger" };
const OPEN = new Set<PatchStatus>(["pending", "in_progress", "failed"]);

/**
 * Patch management: each check of a server's updates, as the patch log keeps it, with the latest of
 * each server at a glance, what is still pending, what waits for a reboot, and the screenshots.
 */
export default function PatchesPage() {
  const t = useTranslations("patches");
  const format = useFormat();
  const [dialog, setDialog] = useState<PatchCheck | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const { data = [], isLoading } = useApi<PatchCheck[]>("/patches");
  // The newest check of each server, for where each stands now.
  const latest = [...new Map(data.map((c) => [c.server.trim().toLowerCase(), c] as const).toReversed()).values()].toSorted((a, b) => a.server.localeCompare(b.server));
  const pending = latest.filter((c) => OPEN.has(c.status));
  const reboot = latest.filter((c) => c.rebootRequired === "yes" && c.postCheck !== "healthy");
  const issues = latest.filter((c) => c.postCheck === "issue" || c.status === "failed");
  const lastDate = data.find((c) => c.checkDate)?.checkDate ?? null;
  const yesNo = (v: boolean | null) => (v === null ? "—" : v ? t("yes") : t("no"));
  const tri = (group: "backup" | "reboot", v: string | null) => (v ? t(`${group}.${v}` as never) : "—");

  const columns = [
    col.accessor((c) => c.checkDate ?? "", { id: "checkDate", header: t("checkDate"), cell: ({ row: { original: c } }) => <span className="whitespace-nowrap">{c.checkDate ? format.date(c.checkDate) : "—"}</span> }),
    col.accessor("server", {
      header: t("server"),
      filterFn: "arrHas",
      cell: ({ row: { original: c } }) => (
        <span className="block min-w-40">
          <button type="button" onClick={() => setDialog(c)} className="text-start font-medium break-words hover:text-primary">
            {c.server}
          </button>
          {c.assetId && (
            <Link href={`/assets/${c.assetId}`} className="block text-xs text-muted-foreground hover:text-primary">
              {c.assetName}
            </Link>
          )}
        </span>
      ),
    }),
    col.accessor((c) => yesNo(c.updatesFound), { id: "updatesFound", header: t("updatesFound") }),
    col.accessor("details", { header: t("details"), cell: (info) => <span className="line-clamp-3 block max-w-md min-w-56 text-xs break-words" title={info.getValue()}>{info.getValue() || "—"}</span> }),
    col.accessor((c) => tri("backup", c.backupVerified), { id: "backupVerified", header: t("backupVerified") }),
    col.accessor("status", { header: t("status"), filterFn: "arrHas", cell: (info) => <StatusBadge tone={PATCH_TONE[info.getValue()]}>{t(`statuses.${info.getValue()}`)}</StatusBadge> }),
    col.accessor((c) => tri("reboot", c.rebootRequired), { id: "rebootRequired", header: t("rebootRequired") }),
    col.accessor("postCheck", { header: t("postCheck"), cell: (info) => (info.getValue() ? <StatusBadge tone={POST_TONE[info.getValue()!]}>{t(`post.${info.getValue()!}`)}</StatusBadge> : "—") }),
    col.accessor("evidence", {
      header: t("evidence"),
      cell: ({ row: { original: c } }) => (
        <span className="block max-w-sm min-w-48 text-xs">
          <span className="line-clamp-3 break-words" title={c.evidence}>
            {c.evidence || "—"}
          </span>
          {c.files > 0 && (
            <button type="button" onClick={() => setDialog(c)} className="mt-1 inline-flex items-center gap-1 text-primary hover:underline">
              <Paperclip className="size-3" aria-hidden />
              {t("files", { count: c.files })}
            </button>
          )}
        </span>
      ),
    }),
  ];

  return (
    <>
      <RiskHeader
        actions={
          <>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <FileUp />
              {t("import")}
            </Button>
            <Button onClick={() => setDialog("new")}>
              <Plus />
              {t("add")}
            </Button>
          </>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={TriangleAlert} label={t("summary.pending")} value={format.number(pending.length)} hint={t("summary.servers", { count: latest.length })} />
        <StatCard icon={RotateCw} label={t("summary.reboot")} value={format.number(reboot.length)} />
        <StatCard icon={ShieldCheck} label={t("summary.issues")} value={format.number(issues.length)} />
        <StatCard icon={CalendarCheck} label={t("summary.lastCheck")} value={lastDate ? format.date(lastDate) : "—"} />
      </div>

      {latest.length > 0 && (
        <section className="mb-6 space-y-2" aria-labelledby="patch-latest">
          <h2 id="patch-latest" className="text-sm font-semibold text-muted-foreground">
            {t("latestTitle")}
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-2" data-patch-latest>
            {latest.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => setDialog(c)} className="flex w-full min-w-0 flex-col gap-1 rounded-lg border bg-card/70 px-3 py-2 text-start hover:border-primary/40" data-server={c.server}>
                  <span className="text-sm font-medium break-words">{c.server}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <StatusBadge tone={PATCH_TONE[c.status]}>{t(`statuses.${c.status}`)}</StatusBadge>
                    {c.checkDate ? format.date(c.checkDate) : "—"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <DataTable
        data={data}
        columns={columns}
        loading={isLoading}
        pageSize={25}
        facets={[
          { column: "status", label: t("status"), options: PATCH_STATUSES.map((s) => ({ value: s, label: t(`statuses.${s}`) })) },
          { column: "server", label: t("server"), options: latest.map((c) => ({ value: c.server, label: c.server })) },
        ]}
        csv={{
          filename: "patch-management.csv",
          columns: [
            { header: "Check Date", value: (c) => c.checkDate ?? "" },
            { header: "Server Name", value: (c) => c.server },
            { header: "Updates Found", value: (c) => (c.updatesFound === null ? "" : c.updatesFound ? "Yes" : "No") },
            { header: "KB / Update Details", value: (c) => c.details },
            { header: "Backup Verified", value: (c) => (c.backupVerified ? t(`backup.${c.backupVerified}`) : "") },
            { header: "Patch Status", value: (c) => t(`statuses.${c.status}`) },
            { header: "Reboot Required", value: (c) => (c.rebootRequired ? t(`reboot.${c.rebootRequired}`) : "") },
            { header: "Post-Patch Check", value: (c) => (c.postCheck ? t(`post.${c.postCheck}`) : "") },
            { header: "Evidence", value: (c) => c.evidence },
          ],
        }}
      />
      {dialog === "new" && <PatchDialog onClose={() => setDialog(null)} />}
      {dialog && dialog !== "new" && <PatchDialog check={dialog} onClose={() => setDialog(null)} />}
      {importing && <ImportPatchesDialog onClose={() => setImporting(false)} />}
    </>
  );
}
