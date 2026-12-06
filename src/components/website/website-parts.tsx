"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, ChevronDown, ExternalLink, FileText, Ticket } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { FormDialog, NumberField, SwitchField, TextareaField, TextField } from "@/components/form";
import { StatusBadge, type Tone } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import type { PageSnapshot, SiteAlert, WatchedPage } from "@/lib/api-types";
import { siteWatchSettings, watchedPageInput } from "@/lib/schemas";
import { describeFinding, type SiteSeverity, type SiteView } from "@/lib/site-watch";
import { cn } from "@/lib/utils";

export const SEVERITY_TONE: Record<SiteSeverity, Tone> = { critical: "danger", high: "danger", medium: "warning", low: "info" };
export const STATUS_TONE: Record<WatchedPage["status"], Tone> = { new: "info", ok: "success", changed: "warning", alert: "danger", down: "danger" };

/** A page's last day of checks, a bar each: green when all was well, amber when changed, red when wrong. */
export function CheckStrip({ history }: { history: WatchedPage["history"] }) {
  const t = useTranslations("website");
  const format = useFormat();
  const bad = history.filter((h) => h.findings.some((f) => f !== "content_changed" && f !== "cert_changed" && f !== "cert_expiring")).length;
  if (history.length === 0) return null;
  return (
    <div className="space-y-1">
      <div className="flex h-6 items-stretch gap-px overflow-hidden rounded" role="img" aria-label={t("strip", { checks: history.length, bad })}>
        {history.map((h, i) => {
          const wrong = h.findings.some((f) => f !== "content_changed" && f !== "cert_changed" && f !== "cert_expiring");
          const changed = h.findings.includes("content_changed") || h.findings.includes("cert_changed");
          return (
            <span
              key={i}
              title={`${format.dateTime(h.checkedAt)}${h.latencyMs !== null ? ` · ${format.number(h.latencyMs / 1000, { maximumFractionDigits: 1 })} s` : ""}`}
              className={cn("min-w-px flex-1", wrong ? "bg-danger" : changed ? "bg-warning" : "bg-success/70")}
            />
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">{t("last24")}</p>
    </div>
  );
}

/** What an alert found, in full: the lines changed, where it was sent, the words, what Google saw. */
function AlertDetails({ alert }: { alert: SiteAlert }) {
  const t = useTranslations("website");
  const d = alert.details as Record<string, unknown>;
  const lines = (list: unknown, tone: "added" | "removed", label = t(tone)) =>
    Array.isArray(list) && list.length > 0 ? (
      <div className="space-y-1">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <ul className={cn("space-y-0.5 rounded-md border p-2 text-xs", tone === "added" ? "border-success/30 bg-success-soft/40" : "border-danger/30 bg-danger-soft/40")}>
          {list.map((line, i) => (
            <li key={i} className="break-words" dir="auto">
              <span aria-hidden className="me-1 font-mono">{tone === "added" ? "+" : "−"}</span>
              {String(line)}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  const beforeAfter = (label: string, value: unknown) => {
    const v = value as { before: string; after: string } | undefined;
    return v ? (
      <div className="space-y-1 text-xs">
        <p className="font-semibold text-muted-foreground">{label}</p>
        <p className="break-words" dir="auto"><span className="text-muted-foreground">{t("before")}:</span> {v.before || "—"}</p>
        <p className="break-words" dir="auto"><span className="text-muted-foreground">{t("after")}:</span> {v.after || "—"}</p>
      </div>
    ) : null;
  };
  return (
    <div className="space-y-3">
      {Array.isArray(d.chain) && (
        <div className="space-y-1 text-xs">
          <p className="font-semibold text-muted-foreground">{t("chain")}</p>
          <ol className="list-decimal space-y-0.5 ps-5 font-mono break-all" dir="ltr">
            {(d.chain as string[]).map((url, i) => (
              <li key={i}>{url}</li>
            ))}
          </ol>
        </div>
      )}
      {beforeAfter(t("pageTitle"), d.title)}
      {beforeAfter(t("pageDescription"), d.description)}
      {lines(d.added, "added")}
      {lines(d.removed, "removed")}
      {Array.isArray(d.lines) && d.lines.length > 0 && lines(d.lines, "added", t("wordLines"))}
      {Array.isArray(d.newLinks) && d.newLinks.length > 0 && (
        <p className="text-xs break-words">
          <span className="font-semibold text-muted-foreground">{t("newLinks")}:</span> {(d.newLinks as string[]).join(", ")}
        </p>
      )}
      {Array.isArray(d.views) && (
        <ul className="space-y-1 text-xs">
          {(d.views as { view: SiteView; to?: string; words?: string[]; code?: string[] }[]).map((v) => (
            <li key={v.view} className="break-words">
              <span className="font-semibold">{t(`views.${v.view}`)}:</span> {[v.to && t("sentTo", { to: v.to }), v.words?.join(", "), v.code?.join(", ")].filter(Boolean).join(" · ")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One alert, with what can be done about it. */
export function AlertItem({ alert }: { alert: SiteAlert }) {
  const t = useTranslations();
  const format = useFormat();
  const router = useRouter();
  const [open, setOpen] = useState(alert.status !== "resolved" && alert.severity !== "low");
  const [copy, setCopy] = useState(false);
  const acknowledge = useApiMutation(() => api(`/website/alerts/${alert.id}/acknowledge`, { method: "POST" }), { success: t("website.acknowledged") });
  const ticket = useApiMutation(() => api<{ id: number }>(`/website/alerts/${alert.id}/ticket`, { method: "POST" }), { onSuccess: ({ id }) => router.push(`/tickets/${id}`) });
  const say = (key: string, values?: Record<string, string | number>) => t(key as never, values as never);
  return (
    <li className={cn("space-y-2 rounded-lg border p-3", alert.status === "resolved" && "opacity-70")} data-site-alert={alert.kind} data-alert-status={alert.status}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={alert.status === "resolved" ? "neutral" : SEVERITY_TONE[alert.severity]}>{t(`website.severity.${alert.severity}`)}</StatusBadge>
            <span className="font-medium">{t(`website.findings.${alert.kind}`)}</span>
          </div>
          <p className="text-sm break-words" dir="auto">
            {describeFinding(say, alert.kind, alert.details as Record<string, unknown>)}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("website.opened", { time: format.relative(alert.openedAt) })}
            {alert.status === "acknowledged" && alert.acknowledgedByName && ` · ${t("website.acknowledgedBy", { name: alert.acknowledgedByName })}`}
            {alert.status === "resolved" && alert.resolvedAt && ` · ${t("website.resolvedAt", { time: format.relative(alert.resolvedAt) })}`}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(!open)} aria-expanded={open} className="h-auto py-1 whitespace-normal">
          <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          {t("website.details")}
        </Button>
      </div>
      {open && <AlertDetails alert={alert} />}
      <div className="flex flex-wrap gap-2">
        {alert.status === "open" && (
          <Button size="sm" variant="outline" onClick={() => acknowledge.mutate(undefined)} disabled={acknowledge.isPending}>
            <Check />
            {t("website.acknowledge")}
          </Button>
        )}
        {alert.ticketId ? (
          <Button size="sm" variant="outline" asChild>
            <Link href={`/tickets/${alert.ticketId}`}>
              <Ticket />
              {t("website.viewTicket")}
            </Link>
          </Button>
        ) : (
          alert.status !== "resolved" && (
            <Button size="sm" variant="outline" onClick={() => ticket.mutate(undefined)} disabled={ticket.isPending}>
              <Ticket />
              {t("website.openTicket")}
            </Button>
          )
        )}
        {alert.snapshotId && (
          <Button size="sm" variant="outline" onClick={() => setCopy(true)}>
            <FileText />
            {t("website.savedCopy")}
          </Button>
        )}
      </div>
      {copy && alert.snapshotId && <SnapshotDialog id={alert.snapshotId} onClose={() => setCopy(false)} />}
    </li>
  );
}

/** The copy of the page a check kept: its text, then its HTML as plain text. It is never shown as a page. */
function SnapshotDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const t = useTranslations("website");
  const format = useFormat();
  const { data } = useApi<PageSnapshot>(`/website/snapshots/${id}`);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("savedCopy")}</DialogTitle>
          <DialogDescription>{data ? t("savedAt", { time: format.dateTime(data.takenAt), url: data.page.finalUrl }) : t("loading")}</DialogDescription>
        </DialogHeader>
        {!data ? (
          <Skeleton className="h-64" />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="space-y-1">
              <h3 className="font-semibold">{t("pageTitle")}</h3>
              <p dir="auto" className="break-words">{data.page.title || "—"}</p>
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold">{t("text")}</h3>
              <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border p-3" dir="auto">
                {data.page.lines.map((line, i) => (
                  <p key={i} className="break-words">{line}</p>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold">{t("html")}</h3>
              <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 text-xs whitespace-pre-wrap break-all" dir="ltr">
                {data.html.slice(0, 200_000)}
              </pre>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function PageDialog({ page, onClose }: { page?: WatchedPage; onClose: () => void }) {
  const t = useTranslations("website");
  const form = useForm<z.input<typeof watchedPageInput>, unknown, z.output<typeof watchedPageInput>>({
    resolver: zodResolver(watchedPageInput),
    defaultValues: page ? { name: page.name, url: page.url, enabled: page.enabled } : { name: "", url: "https://", enabled: true },
  });
  const save = useApiMutation(
    (values: z.output<typeof watchedPageInput>) => (page ? api(`/website/${page.id}`, { method: "PATCH", body: values }) : api("/website", { body: values })),
    { form, success: t("saved"), onSuccess: onClose },
  );
  return (
    <FormDialog open onOpenChange={onClose} title={page ? t("editPage") : t("addPage")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <TextField name="name" label={t("name")} description={t("nameHint")} />
      <TextField name="url" label={t("url")} type="url" dir="ltr" description={page ? t("urlChangeHint") : t("urlHint")} />
      <SwitchField name="enabled" label={t("enabled")} />
    </FormDialog>
  );
}

/** On or off, how often, and the words that must never be on the site. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { data } = useApi<z.output<typeof siteWatchSettings>>("/settings/siteWatch");
  if (!data) return null;
  return <SettingsForm settings={data} onClose={onClose} />;
}

function SettingsForm({ settings, onClose }: { settings: z.output<typeof siteWatchSettings>; onClose: () => void }) {
  const t = useTranslations("website");
  type Values = { enabled: boolean; intervalMinutes: number; words: string };
  const form = useForm<Values>({ defaultValues: { enabled: settings.enabled, intervalMinutes: settings.intervalMinutes, words: settings.badWords.join("\n") } });
  const save = useApiMutation(
    (v: Values) =>
      api("/settings/siteWatch", {
        method: "PUT",
        body: siteWatchSettings.parse({ enabled: v.enabled, intervalMinutes: Number(v.intervalMinutes), badWords: [...new Set(v.words.split("\n").map((w) => w.trim()).filter((w) => w.length >= 2))] }),
      }),
    { success: t("settingsSaved"), onSuccess: onClose },
  );
  return (
    <FormDialog open onOpenChange={onClose} title={t("settings")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <SwitchField name="enabled" label={t("watchOn")} />
      <NumberField name="intervalMinutes" label={t("interval")} description={t("intervalHint")} min={1} step={1} />
      <TextareaField name="words" label={t("badWords")} description={t("badWordsHint")} rows={10} />
    </FormDialog>
  );
}

export function OpenLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" dir="ltr" className="inline-flex max-w-full items-center gap-1 text-sm break-all text-primary hover:underline">
      {url}
      <ExternalLink className="size-3.5 shrink-0" aria-hidden />
    </a>
  );
}
