"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { AttachmentList } from "@/components/attachments";
import { DeleteRecord } from "@/components/delete-record";
import { ComboboxField, DateField, FormDialog, SelectField, TextareaField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { api, ApiError } from "@/lib/api";
import type { Asset, PatchCheck } from "@/lib/api-types";
import { isoDate } from "@/lib/dates";
import { PATCH_BACKUP, PATCH_POST_CHECK, PATCH_REBOOT, PATCH_STATUSES } from "@/lib/domain";
import { patchCheckInput } from "@/lib/schemas";

/** The form keeps "updates found" as Yes, No or not said; the record as true, false or null. */
const patchForm = patchCheckInput.extend({
  updatesFound: z
    .enum(["yes", "no"])
    .nullish()
    .transform((v) => (v ? v === "yes" : null)),
});
type FormIn = z.input<typeof patchForm>;
type FormOut = z.output<typeof patchForm>;

/** A check of a server's updates, new or to change, with its screenshots once saved. */
export function PatchDialog({ check, onClose }: { check?: PatchCheck; onClose: () => void }) {
  const t = useTranslations("patches");
  const { data: assets = [] } = useApi<Asset[]>("/assets");
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(patchForm),
    defaultValues: check
      ? { ...check, updatesFound: check.updatesFound === null ? null : check.updatesFound ? "yes" : "no" }
      : { checkDate: isoDate(), server: "", status: "pending", details: "", evidence: "", assetId: null, updatesFound: null, backupVerified: null, rebootRequired: null, postCheck: null },
  });
  const save = useApiMutation((v: FormOut) => (check ? api(`/patches/${check.id}`, { method: "PATCH", body: v }) : api("/patches", { body: v })), {
    form,
    success: t("saved"),
    onSuccess: onClose,
  });
  const options = <T extends string>(values: readonly T[], group: string) => values.map((v) => ({ value: v, label: t(`${group}.${v}` as never) }));

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={check ? t("edit") : t("add")}
      form={form}
      onSubmit={(v) => save.mutate(v)}
      pending={save.isPending}
      wide
      extra={check && <DeleteRecord path={`/patches/${check.id}`} name={`${check.server}${check.checkDate ? ` (${check.checkDate})` : ""}`} onDeleted={onClose} />}
    >
      <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <DateField name="checkDate" label={t("checkDate")} optional />
        <TextField name="server" label={t("server")} description={t("serverHint")} />
      </div>
      <ComboboxField
        name="assetId"
        label={t("asset")}
        description={t("assetHint")}
        options={assets.filter((a) => a.status !== "retired").map((a) => ({ value: a.id, label: a.name }))}
        optional
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField name="updatesFound" label={t("updatesFound")} options={[{ value: "yes", label: t("yes") }, { value: "no", label: t("no") }]} optional />
        <SelectField name="backupVerified" label={t("backupVerified")} options={options(PATCH_BACKUP, "backup")} optional />
        <SelectField name="status" label={t("status")} options={options(PATCH_STATUSES, "statuses")} />
        <SelectField name="rebootRequired" label={t("rebootRequired")} options={options(PATCH_REBOOT, "reboot")} optional />
        <SelectField name="postCheck" label={t("postCheck")} options={options(PATCH_POST_CHECK, "post")} optional />
      </div>
      <TextareaField name="details" label={t("details")} description={t("detailsHint")} rows={3} optional />
      <TextareaField name="evidence" label={t("evidence")} description={t("evidenceHint")} rows={3} optional />
      {check ? (
        <div className="space-y-2">
          <Label>{t("screenshots")}</Label>
          <AttachmentList entity="patch_check" entityId={check.id} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t("screenshotsAfter")}</p>
      )}
    </FormDialog>
  );
}

type Plan = { add: number; already: number; problems: { row: number; problem: "noHeadings" | "noServer" }[]; applied: boolean };

/** Loads a patch log kept in Excel: checked first, then added; checks already here are left out. */
export function ImportPatchesDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("patches");
  const te = useTranslations("errors");
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const queries = useQueryClient();
  const send = async (apply: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      if (apply) form.set("apply", "1");
      const res = await fetch("/api/patches/import", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText);
      if (apply) {
        toast.success(t("imported", { count: data.add }));
        await queries.invalidateQueries();
        onClose();
      } else setPlan(data);
    } catch (error) {
      const code = error instanceof ApiError ? error.message : "";
      toast.error(["fileType", "fileSize", "fileEmpty"].includes(code) ? t(`importErrors.${code}` as never) : te("generic"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("import")}</DialogTitle>
          <DialogDescription>{t("importHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={id}>{t("importFile")}</Label>
          <Input
            id={id}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPlan(null);
            }}
          />
        </div>
        {plan && (
          <div className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm" role="status" data-import-plan>
            <p className="font-medium">{t("planAdd", { count: plan.add })}</p>
            {plan.already > 0 && <p className="text-muted-foreground">{t("planAlready", { count: plan.already })}</p>}
            {plan.problems.map((p) => (
              <p key={p.row} className="text-destructive">
                {t(`problems.${p.problem}`, { row: p.row })}
              </p>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          {plan && plan.add > 0 ? (
            <Button onClick={() => send(true)} disabled={busy}>
              {t("importApply", { count: plan.add })}
            </Button>
          ) : (
            <Button onClick={() => send(false)} disabled={!file || busy}>
              <FileUp />
              {t("importCheck")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
