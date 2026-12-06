"use client";

import { Globe, MoreHorizontal, Pencil, Plus, RefreshCw, Settings2, ShieldCheck, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { DeleteRecord } from "@/components/delete-record";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertItem, CheckStrip, OpenLink, PageDialog, SettingsDialog, STATUS_TONE } from "@/components/website/website-parts";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { api } from "@/lib/api";
import type { WatchedPage } from "@/lib/api-types";
import { can } from "@/lib/permissions";
import { SITE_SEVERITIES } from "@/lib/site-watch";
import { cn } from "@/lib/utils";

/**
 * Website watch: each page of the company website IT watches, checked every few minutes for being
 * down, sent elsewhere, changed, or showing words or code that do not belong; with its alerts, a
 * copy of the page as each check found it, and the way to approve a change IT made itself.
 */
export default function WebsitePage() {
  const t = useTranslations();
  const user = useCurrentUser();
  const admin = can(user.role, "settings");
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const { data: pages, isLoading } = useApi<WatchedPage[]>("/website", { refetchInterval: 30_000 });
  const focus = Number(useSearchParams().get("page")) || null;

  useEffect(() => {
    if (focus && pages) document.querySelector(`[data-watched-page="${focus}"]`)?.scrollIntoView({ block: "start" });
  }, [focus, pages]);

  return (
    <div>
      <PageHeader
        title={t("website.title")}
        description={t("website.intro")}
        actions={
          admin && (
            <>
              <Button variant="outline" onClick={() => setSettings(true)}>
                <Settings2 />
                {t("website.settings")}
              </Button>
              <Button onClick={() => setAdding(true)}>
                <Plus />
                {t("website.addPage")}
              </Button>
            </>
          )
        }
      />
      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : !pages?.length ? (
        <EmptyState icon={Globe} title={t("website.none")} description={t("website.noneHint")} action={admin && <Button onClick={() => setAdding(true)}>{t("website.addPage")}</Button>} />
      ) : (
        <div className="space-y-6">
          {pages.map((page) => (
            <PageCard key={page.id} page={page} admin={admin} focused={page.id === focus} />
          ))}
        </div>
      )}
      {adding && <PageDialog onClose={() => setAdding(false)} />}
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}

function PageCard({ page, admin, focused }: { page: WatchedPage; admin: boolean; focused: boolean }) {
  const t = useTranslations();
  const format = useFormat();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const check = useApiMutation(() => api<{ status: WatchedPage["status"] }>(`/website/${page.id}/check`, { method: "POST" }), {
    onSuccess: ({ status }) => toast.success(t("website.checked", { status: t(`website.status.${status}`) })),
  });
  const approve = useApiMutation(() => api(`/website/${page.id}/approve`, { method: "POST" }), { success: t("website.approved") });
  // The most serious first.
  const active = page.alerts.filter((a) => a.status !== "resolved").toSorted((a, b) => SITE_SEVERITIES.indexOf(a.severity) - SITE_SEVERITIES.indexOf(b.severity));
  const resolved = page.alerts.filter((a) => a.status === "resolved");
  const status = page.enabled ? page.status : "paused";
  const [now] = useState(() => Date.now());
  const certDays = page.certValidTo ? Math.floor((Date.parse(page.certValidTo) - now) / 86_400_000) : null;

  return (
    <Card className={cn("gap-4", focused && "ring-2 ring-primary/50")} data-watched-page={page.id}>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={status === "paused" ? "neutral" : STATUS_TONE[status]}>{t(`website.status.${status}`)}</StatusBadge>
              <h2 className="text-lg font-semibold break-words">{page.name}</h2>
            </div>
            <OpenLink url={page.url} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => check.mutate(undefined)} disabled={check.isPending}>
              <RefreshCw className={cn(check.isPending && "animate-spin")} />
              {check.isPending ? t("website.checking") : t("website.checkNow")}
            </Button>
            {admin && (page.status !== "ok" || !page.approved) && page.status !== "down" && page.checkedAt && (
              <Button onClick={() => approve.mutate(undefined)} disabled={approve.isPending}>
                <ShieldCheck />
                {t("website.approve")}
              </Button>
            )}
            {admin && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label={t("website.pageActions", { name: page.name })}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil />
                    {t("common.edit")}
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
                    <Trash2 />
                    {t("common.delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {!page.approved && page.checkedAt && page.status !== "down" && (
          <p className="rounded-lg border border-info/30 bg-info-soft/40 p-3 text-sm" role="status">
            {t("website.approveFirst")}
          </p>
        )}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm lg:grid-cols-4">
          <Fact label={t("website.lastChecked")}>{page.checkedAt ? format.relative(page.checkedAt) : t("website.notYet")}</Fact>
          <Fact label={t("website.loadTime")}>
            {page.latencyMs !== null ? t("website.seconds", { s: format.number(page.latencyMs / 1000, { maximumFractionDigits: 1 }) }) : "—"}
            {page.httpStatus !== null && <span className="block text-xs font-normal text-muted-foreground">HTTP {page.httpStatus}</span>}
          </Fact>
          <Fact label={t("website.certificate")}>
            {page.certValidTo ? (
              <>
                <span className={cn(certDays !== null && certDays < 21 && "text-danger")}>{t("website.validUntil", { date: format.date(page.certValidTo) })}</span>
                {page.certIssuer && <span className="block text-xs font-normal break-words text-muted-foreground">{page.certIssuer}</span>}
              </>
            ) : (
              "—"
            )}
          </Fact>
          <Fact label={t("website.approvedCopy")}>
            {page.baselineAt ? t("website.approvedBy", { name: page.baselineByName ?? "—", date: format.date(page.baselineAt) }) : t("website.notApproved")}
          </Fact>
        </dl>

        <CheckStrip history={page.history} />

        <section className="space-y-2" aria-label={t("website.alerts")}>
          <h3 className="text-sm font-semibold">{t("website.alerts")}</h3>
          {active.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("website.noAlerts")}</p>
          ) : (
            <ul className="space-y-2">
              {active.map((alert) => (
                <AlertItem key={alert.id} alert={alert} />
              ))}
            </ul>
          )}
          {resolved.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">{t("website.resolved", { count: resolved.length })}</summary>
              <ul className="mt-2 space-y-2">
                {resolved.map((alert) => (
                  <AlertItem key={alert.id} alert={alert} />
                ))}
              </ul>
            </details>
          )}
        </section>
      </CardContent>
      {editing && <PageDialog page={page} onClose={() => setEditing(false)} />}
      {admin && <DeleteRecord path={`/website/${page.id}`} name={page.name} detail={t("website.deleteDetail")} open={deleting} onOpenChange={setDeleting} />}
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
