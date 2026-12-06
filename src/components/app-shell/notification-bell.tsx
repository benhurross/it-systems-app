"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PersonAvatar } from "@/components/person";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import type { NotificationKind } from "@/lib/domain";
import { cn } from "@/lib/utils";

type Note = {
  id: number;
  kind: NotificationKind;
  actorId: string | null;
  actorName: string | null;
  params: Record<string, string | number>;
  link: string;
  readAt: string | null;
  createdAt: string;
};

const PATH = "/notifications";

/** The bell in the top bar: what happened to you, newest first, checked every minute. */
export function NotificationBell() {
  const t = useTranslations();
  const format = useFormat();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useApi<{ unread: number; list: Note[] }>(PATH, { refetchInterval: 60_000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [PATH] });
  const readOne = useApiMutation((id: number) => api(`${PATH}/${id}`, { method: "POST" }), { onSuccess: refresh });
  const readAll = useApiMutation(() => api(PATH, { method: "POST" }), { onSuccess: refresh });
  const unread = data?.unread ?? 0;
  const list = data?.list ?? [];

  /** The sentence for one notification, with its values put in their words. */
  const text = (n: Note) => {
    const p = { ...n.params, actor: n.actorName ?? t("notifications.someone") } as Record<string, string | number>;
    if (n.kind === "project_changed") {
      const health = p.field === "health";
      p.value = health ? t(`projects.health.${p.value}` as never) : t(`enums.projectStatus.${p.value}` as never);
      p.field = t(health ? "notifications.fields.health" : "notifications.fields.status");
    }
    if (n.kind === "site_alert") p.finding = t(`website.findings.${p.finding}` as never);
    if (n.kind === "task_due" || n.kind === "task_overdue") p.due = p.due ? format.date(String(p.due)) : "";
    return t(`notifications.kinds.${n.kind}`, p);
  };
  const detail = (n: Note) => {
    if (n.kind === "project_decision" && n.params.recommendation) return t(`projects.recommendations.${n.params.recommendation}` as never);
    return n.params.text ? String(n.params.text) : null;
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* The count sits over the button's corner, outside it, so the button keeps its size. */}
      <span className="relative inline-flex">
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("notifications.bell", { count: unread })} data-notification-bell>
            <Bell />
          </Button>
        </PopoverTrigger>
        {unread > 0 && (
          <span
            aria-hidden
            data-unread
            className="pointer-events-none absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.6rem] leading-none font-semibold text-white"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </span>
      <PopoverContent
        align="end"
        aria-label={t("notifications.title")}
        className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 rounded-2xl bg-popover/80 p-0 shadow-glass ring-foreground/10 backdrop-blur-md dark:bg-popover/60 dark:ring-white/15"
      >
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <h2 className="font-semibold">{t("notifications.title")}</h2>
          <Button variant="ghost" size="sm" className="ms-auto h-auto py-1 break-words whitespace-normal" disabled={unread === 0 || readAll.isPending} onClick={() => readAll.mutate(undefined)}>
            <CheckCheck />
            {t("notifications.markAll")}
          </Button>
        </div>
        {list.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("notifications.empty")}</p>
        ) : (
          <ul className="max-h-[min(28rem,70vh)] overflow-y-auto py-1" aria-label={t("notifications.title")}>
            {list.map((n) => {
              const more = detail(n);
              return (
                <li key={n.id} className="relative">
                  <Link
                    href={n.link}
                    data-notification={n.kind}
                    data-read={n.readAt ? "" : undefined}
                    onClick={() => {
                      setOpen(false);
                      if (!n.readAt) readOne.mutate(n.id);
                    }}
                    className={cn("flex gap-2.5 px-3 py-2 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none", !n.readAt && "bg-primary/5")}
                  >
                    {n.actorName ? <PersonAvatar name={n.actorName} userId={n.actorId} size="md" /> : <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-muted"><Bell className="size-3.5" /></span>}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block break-words", !n.readAt && "font-medium")}>{text(n)}</span>
                      {more && <span className="line-clamp-2 block break-words text-muted-foreground">{more}</span>}
                      <span className="block text-xs text-muted-foreground">{format.relative(n.createdAt)}</span>
                    </span>
                    {!n.readAt && (
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
                        <span className="sr-only">{t("notifications.unread")}</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
