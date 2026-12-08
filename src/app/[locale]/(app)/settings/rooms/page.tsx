"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { columnHelper, DataTable } from "@/components/data-table";
import { FormDialog, SelectField, TextField } from "@/components/form";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { api } from "@/lib/api";
import type { FloorPlanSummary, RoomEntry } from "@/lib/api-types";
import { roomInput, roomRename } from "@/lib/schemas";

const col = columnHelper<RoomEntry>();

/**
 * The Room / area list assets are put in: the room names read from the floor plans' drawings, those
 * IT added, and those written on assets. A room is renamed everywhere it is used (two become one when
 * given the same name), added, or removed once nothing is in it.
 */
export default function RoomsPage() {
  const t = useTranslations("settings.rooms");
  const format = useFormat();
  const { data = [], isLoading } = useApi<RoomEntry[]>("/rooms/manage");
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<RoomEntry | null>(null);
  const remove = useApiMutation((r: RoomEntry) => api("/rooms/manage", { method: "DELETE", body: { room: r.room, planId: r.planId } }), { success: t("removed") });

  const columns = [
    col.accessor("room", { header: t("room"), cell: (info) => <span className="font-medium break-words">{info.getValue()}</span> }),
    col.accessor((r) => r.planName ?? t("noPlan"), { id: "plan", header: t("plan") }),
    col.display({
      id: "source",
      header: t("source"),
      cell: ({ row: { original: r } }) => (
        <span className="flex flex-wrap gap-1">
          {r.drawn && <StatusBadge tone="info">{t("drawn")}</StatusBadge>}
          {r.added && <StatusBadge tone="brand">{t("added")}</StatusBadge>}
          {!r.drawn && !r.added && <StatusBadge tone="neutral">{t("typed")}</StatusBadge>}
        </span>
      ),
    }),
    col.accessor("assets", { header: t("assets"), cell: (info) => format.number(info.getValue()) }),
    col.accessor("outlets", { header: t("outlets"), cell: (info) => format.number(info.getValue()) }),
    col.display({
      id: "actions",
      header: () => <span className="sr-only">{t("actions")}</span>,
      cell: ({ row: { original: r } }) => (
        <span className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setRenaming(r)} aria-label={t("renameRoom", { name: r.room })}>
            <Pencil />
            {t("rename")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={r.assets + r.outlets > 0 || remove.isPending}
            title={r.assets + r.outlets > 0 ? t("inUse") : undefined}
            onClick={() => remove.mutate(r)}
            aria-label={t("removeRoom", { name: r.room })}
          >
            <Trash2 />
            {t("remove")}
          </Button>
        </span>
      ),
    }),
  ];

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted-foreground">{t("intro")}</p>
      <DataTable
        data={data}
        columns={columns}
        loading={isLoading}
        pageSize={50}
        toolbar={
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus />
            {t("add")}
          </Button>
        }
      />
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {renaming && <RenameDialog room={renaming} onClose={() => setRenaming(null)} />}
    </div>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("settings.rooms");
  const { data: plans = [] } = useApi<FloorPlanSummary[]>("/floor-plans");
  const form = useForm<z.input<typeof roomInput>, unknown, z.output<typeof roomInput>>({ resolver: zodResolver(roomInput), defaultValues: { name: "", planId: null } });
  const save = useApiMutation((v: z.output<typeof roomInput>) => api("/rooms/manage", { body: v }), { form, success: t("saved"), onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={t("add")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <TextField name="name" label={t("room")} />
      <SelectField name="planId" label={t("plan")} description={t("planHint")} options={plans.map((p) => ({ value: p.id, label: p.name }))} optional />
    </FormDialog>
  );
}

function RenameDialog({ room, onClose }: { room: RoomEntry; onClose: () => void }) {
  const t = useTranslations("settings.rooms");
  const form = useForm<z.input<typeof roomRename>, unknown, z.output<typeof roomRename>>({
    resolver: zodResolver(roomRename),
    defaultValues: { room: room.room, planId: room.planId, name: room.room },
  });
  const save = useApiMutation((v: z.output<typeof roomRename>) => api("/rooms/manage", { method: "PATCH", body: v }), { form, success: t("saved"), onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={t("renameRoom", { name: room.room })} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <TextField name="name" label={t("newName")} />
      <p className="text-sm text-muted-foreground">
        {t("renameHint", { assets: room.assets, outlets: room.outlets })}
        {room.drawn && ` ${t("drawnHint")}`}
      </p>
    </FormDialog>
  );
}
