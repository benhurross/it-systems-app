"use client";

import { LayoutGrid, List, PhoneCall, PhoneOff, Phone as PhoneIcon, RefreshCw, Router, Star } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { columnHelper, DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { NetworkHeader } from "@/components/network/network-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge, type Tone } from "@/components/status-badge";
import { Alert as Notice, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import type { Phone, TelephonyStatus } from "@/lib/api-types";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const col = columnHelper<Phone>();
const STATES = ["online", "unreachable", "offline"] as const;
const TONE: Record<Phone["state"], Tone> = { online: "success", unreachable: "danger", offline: "neutral" };
/** Trouble first. */
const ORDER: Record<Phone["state"], number> = { unreachable: 0, offline: 1, online: 2 };

/**
 * The IP phones, as the phone system (Elastix) reports them each minute: extension, phonebook name,
 * address, model and whether it answers, with its last day; and what else answers on their network.
 */
export default function TelephonyPage() {
  const t = useTranslations("telephony");
  const format = useFormat();
  const admin = can(useCurrentUser().role, "settings");
  const { data, isLoading } = useApi<TelephonyStatus>("/telephony", { refetchInterval: 30_000 });
  const refresh = useApiMutation(() => api<{ synced: boolean; error?: string; extensions?: number }>("/telephony/refresh", { method: "POST" }), {
    onSuccess: (r) => (r.synced ? toast.success(t("refreshed", { count: r.extensions ?? 0 })) : toast.error(r.error ?? t("notConfigured"))),
  });
  const important = useApiMutation((p: Phone) => api(`/telephony/phones/${p.id}`, { method: "PATCH", body: { important: !p.important } }));
  const [view, setView] = useView();
  const [openId, setOpenId] = useState<number | null>(null);
  const phones = (data?.phones ?? []).toSorted((a, b) => ORDER[a.state] - ORDER[b.state] || Number(b.important) - Number(a.important) || a.extension.localeCompare(b.extension, undefined, { numeric: true }));
  const count = (s: Phone["state"]) => phones.filter((p) => p.state === s).length;

  const columns = [
    col.accessor("extension", { header: t("extension"), cell: (info) => <span className="font-mono font-semibold">{info.getValue()}</span> }),
    col.accessor("name", {
      header: t("name"),
      cell: ({ row: { original: p } }) =>
        p.employeeId ? (
          <Link href={`/people/directory/${p.employeeId}`} className="font-medium break-words hover:text-primary">
            {p.name}
          </Link>
        ) : (
          <span className="break-words">{p.name || "—"}</span>
        ),
    }),
    col.accessor("ip", {
      header: t("ip"),
      cell: ({ row: { original: p } }) =>
        p.ip ? (
          <span dir="ltr" className="font-mono text-xs">
            {p.assetId ? (
              <Link href={`/assets/${p.assetId}`} className="hover:text-primary" title={p.assetName ?? undefined}>
                {p.ip}
              </Link>
            ) : (
              p.ip
            )}
            {p.via && <span className="block text-[0.7rem] text-muted-foreground">{t("viaShort", { via: p.via })}</span>}
          </span>
        ) : (
          "—"
        ),
    }),
    col.accessor("userAgent", { header: t("model"), cell: (info) => <span className="block max-w-56 text-xs break-words text-muted-foreground">{info.getValue() ?? "—"}</span> }),
    col.accessor("state", { header: t("status"), filterFn: "arrHas", cell: (info) => <StatusBadge tone={TONE[info.getValue()]}>{t(`states.${info.getValue()}`)}</StatusBadge> }),
    col.accessor("latencyMs", { header: t("response"), cell: (info) => (info.getValue() !== null ? `${format.number(info.getValue()!)} ms` : "—") }),
    col.accessor((p) => (p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0), {
      id: "lastSeen",
      header: t("lastSeen"),
      cell: ({ row: { original: p } }) => <span className="text-xs whitespace-nowrap text-muted-foreground">{p.lastSeenAt ? format.relative(p.lastSeenAt) : t("never")}</span>,
    }),
    col.display({ id: "history", header: t("last24"), cell: ({ row: { original: p } }) => <Strip history={p.history} label={t("historyOf", { extension: p.extension })} /> }),
    col.display({
      id: "important",
      header: () => <span className="sr-only">{t("important")}</span>,
      cell: ({ row: { original: p } }) =>
        admin ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-pressed={p.important}
            aria-label={t(p.important ? "unmarkImportant" : "markImportant", { extension: p.extension })}
            title={t(p.important ? "unmarkImportant" : "markImportant", { extension: p.extension })}
            onClick={() => important.mutate(p)}
          >
            <Star className={cn(p.important && "fill-warning text-warning")} />
          </Button>
        ) : p.important ? (
          <Star className="size-4 fill-warning text-warning" aria-label={t("important")} />
        ) : null,
    }),
  ];

  return (
    <>
      <NetworkHeader />
      {isLoading || !data ? (
        <Skeleton className="h-64 w-full" />
      ) : !data.configured ? (
        <EmptyState
          icon={PhoneCall}
          title={t("notConfigured")}
          description={t("notConfiguredHint")}
          action={
            admin && (
              <Button asChild>
                <Link href="/settings/telephony">{t("connect")}</Link>
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-6">
          {data.error && (
            <Notice variant="destructive">
              <AlertDescription>{data.error}</AlertDescription>
            </Notice>
          )}
          {!data.enabled && (
            <Notice>
              <AlertDescription>{t("paused")}</AlertDescription>
            </Notice>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{data.syncedAt ? t("updated", { time: format.relative(data.syncedAt) }) : t("notYet")}</p>
            <Button variant="outline" onClick={() => refresh.mutate(undefined)} disabled={refresh.isPending}>
              <RefreshCw className={cn(refresh.isPending && "animate-spin")} />
              {t("refresh")}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label={t("phones")} value={format.number(phones.length)} icon={PhoneIcon} />
            <StatCard label={t("states.online")} value={format.number(count("online"))} icon={PhoneCall} />
            <StatCard label={t("notAnswering")} value={format.number(count("unreachable") + count("offline"))} hint={t("notAnsweringHint", { unreachable: count("unreachable"), offline: count("offline") })} icon={PhoneOff} />
            <StatCard label={t("strays")} value={format.number(data.strays.length)} hint={data.subnet || t("noSubnet")} icon={Router} />
          </div>
          <DataTable
            data={phones}
            columns={columns}
            pageSize={50}
            toolbar={
              <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(v) => v && setView(v as View)} aria-label={t("view")}>
                <ToggleGroupItem value="cards">
                  <LayoutGrid />
                  {t("cards")}
                </ToggleGroupItem>
                <ToggleGroupItem value="table">
                  <List />
                  {t("table")}
                </ToggleGroupItem>
              </ToggleGroup>
            }
            cards={
              view === "cards"
                ? (rows) => (
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,var(--card-width)),1fr))] gap-2 [--card-width:14.5rem]" data-phone-cards>
                      {rows
                        .toSorted((a, b) => a.extension.localeCompare(b.extension, undefined, { numeric: true }))
                        .map((p) => (
                          <li key={p.id}>
                            <PhoneCard phone={p} onOpen={() => setOpenId(p.id)} />
                          </li>
                        ))}
                    </ul>
                  )
                : undefined
            }
            facets={[{ column: "state", label: t("status"), options: STATES.map((s) => ({ value: s, label: t(`states.${s}`) })) }]}
            csv={{
              filename: "phones.csv",
              columns: [
                { header: t("extension"), value: (p) => p.extension },
                { header: t("name"), value: (p) => p.name },
                { header: t("ip"), value: (p) => p.ip ?? "" },
                { header: t("model"), value: (p) => p.userAgent ?? "" },
                { header: t("status"), value: (p) => t(`states.${p.state}`) },
              ],
            }}
          />
          <Card>
            <CardHeader>
              <CardTitle>{t("strays")}</CardTitle>
              <CardDescription>{data.subnet ? t("straysHint", { subnet: data.subnet }) : t("straysNoSubnet")}</CardDescription>
            </CardHeader>
            <CardContent>
              {data.strays.length === 0 ? (
                <p className="text-sm text-muted-foreground">{data.sweptAt ? t("noStrays") : t("notSwept")}</p>
              ) : (
                <ul className="divide-y text-sm" data-strays>
                  {data.strays.map((s) => (
                    <li key={s.ip} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span dir="ltr" className="font-mono">
                        {s.ip}
                        {s.hostname && <span className="ms-2 text-xs text-muted-foreground">{s.hostname}</span>}
                      </span>
                      <span className="text-xs text-muted-foreground">{t("firstSeen", { time: format.relative(s.firstSeenAt) })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
      {openId !== null && phones.some((p) => p.id === openId) && (
        <PhoneSheet phone={phones.find((p) => p.id === openId)!} admin={admin} onImportant={() => important.mutate(phones.find((p) => p.id === openId)!)} onClose={() => setOpenId(null)} />
      )}
    </>
  );
}

type View = "cards" | "table";

/** Cards or the table, remembered in this browser; cards to begin with. */
function useView() {
  const [view, setView] = useState<View>("cards");
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser after the first render
      if (localStorage.getItem("telephony-view") === "table") setView("table");
    } catch {
      // Storage closed: cards.
    }
  }, []);
  return [
    view,
    (next: View) => {
      setView(next);
      try {
        localStorage.setItem("telephony-view", next);
      } catch {
        // Kept for this visit only.
      }
    },
  ] as const;
}

/** Each state's colours on a card: its number's frame, its name, its dot and its ground. */
const CARD: Record<Phone["state"], { box: string; name: string; dot: string; ground: string }> = {
  online: { box: "border-success text-success", name: "text-success", dot: "bg-success", ground: "bg-success/10 border-success/25" },
  unreachable: { box: "border-danger text-danger", name: "text-danger", dot: "bg-danger", ground: "bg-danger/10 border-danger/25" },
  offline: { box: "border-muted-foreground/60 text-muted-foreground", name: "text-muted-foreground", dot: "bg-muted-foreground", ground: "bg-muted/50 border-border" },
};

/** A phone at a glance: its extension framed in its state's colour, its name and address, and its state. */
function PhoneCard({ phone, onOpen }: { phone: Phone; onOpen: () => void }) {
  const t = useTranslations("telephony");
  const look = CARD[phone.state];
  return (
    <button
      type="button"
      onClick={onOpen}
      data-phone={phone.extension}
      data-state={phone.state}
      aria-label={t("cardLabel", { extension: phone.extension, name: phone.name || "—", state: t(`states.${phone.state}`) })}
      className={cn("flex w-full min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5 text-start transition-colors hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", look.ground)}
    >
      <span className={cn("grid h-9 min-w-9 shrink-0 place-items-center rounded-md border-2 px-0.5 font-mono text-sm font-semibold tabular-nums", look.box)}>{phone.extension}</span>
      <span className="min-w-0 flex-1">
        <span className={cn("flex items-center gap-1 text-[0.8125rem] leading-snug font-medium break-words", look.name)}>
          {phone.name || "—"}
          {phone.important && <Star className="size-3 shrink-0 fill-warning text-warning" aria-hidden />}
        </span>
        <span className="flex flex-wrap items-center justify-between gap-x-2 text-[0.65rem] leading-tight">
          <span dir="ltr" className="tabular-nums">
            {phone.ip ?? "—"}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap">
            <span aria-hidden className={cn("size-1.5 rounded-full", look.dot)} />
            {t(`states.${phone.state}`)}
          </span>
        </span>
      </span>
    </button>
  );
}

/** One phone in full, from its card: what the table shows, its links, and marking it important. */
function PhoneSheet({ phone, admin, onImportant, onClose }: { phone: Phone; admin: boolean; onImportant: () => void; onClose: () => void }) {
  const t = useTranslations("telephony");
  const format = useFormat();
  const locale = useLocale();
  const fact = (label: string, value: React.ReactNode) => (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side={locale === "ar" ? "left" : "right"} className="w-full overflow-y-auto data-[side=left]:sm:max-w-md data-[side=right]:sm:max-w-md" data-phone-sheet>
        <SheetHeader className="pe-12">
          <SheetTitle>{t("sheetTitle", { extension: phone.extension, name: phone.name || "—" })}</SheetTitle>
          <SheetDescription>
            <StatusBadge tone={TONE[phone.state]}>{t(`states.${phone.state}`)}</StatusBadge>
          </SheetDescription>
        </SheetHeader>
        <dl className="divide-y px-4 text-sm">
          {fact(
            t("name"),
            phone.employeeId ? (
              <Link href={`/people/directory/${phone.employeeId}`} className="text-primary hover:underline">
                {phone.name}
              </Link>
            ) : (
              phone.name || "—"
            ),
          )}
          {fact(
            t("ip"),
            phone.ip ? (
              <span dir="ltr" className="font-mono">
                {phone.assetId ? (
                  <Link href={`/assets/${phone.assetId}`} className="text-primary hover:underline">
                    {phone.ip}
                  </Link>
                ) : (
                  phone.ip
                )}
              </span>
            ) : (
              "—"
            ),
          )}
          {phone.via && fact(t("via"), <span dir="ltr" className="font-mono">{phone.via}</span>)}
          {fact(t("model"), phone.userAgent ?? "—")}
          {fact(t("response"), phone.latencyMs !== null ? `${format.number(phone.latencyMs)} ms` : "—")}
          {fact(t("lastSeen"), phone.lastSeenAt ? format.dateTime(phone.lastSeenAt) : t("never"))}
          {fact(t("last24"), <Strip history={phone.history} label={t("historyOf", { extension: phone.extension })} />)}
        </dl>
        {admin && (
          <div className="px-4 pb-6">
            <Button variant={phone.important ? "secondary" : "outline"} aria-pressed={phone.important} onClick={onImportant}>
              <Star className={cn(phone.important && "fill-warning text-warning")} />
              {phone.important ? t("isImportant") : t("makeImportant")}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">{t("importantHint")}</p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** A phone's last 24 hours, an hour to a bar: green when it answered, red when not, amber when both. */
function Strip({ history, label }: { history: Phone["history"]; label: string }) {
  return (
    <span className="flex h-4 w-28 gap-px" role="img" aria-label={label}>
      {history.map((h, i) => (
        <span key={i} className={cn("flex-1 rounded-[1px]", h === "up" ? "bg-success/70" : h === "down" ? "bg-danger" : h === "mixed" ? "bg-warning" : "bg-muted")} />
      ))}
    </span>
  );
}
