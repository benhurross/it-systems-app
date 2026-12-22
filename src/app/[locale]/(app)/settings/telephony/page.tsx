"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { PlugZap } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { NumberField, SelectField, SwitchField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { telephonySettings } from "@/lib/schemas";
import { SettingsCard } from "../settings-card";

type Input = z.input<typeof telephonySettings>;
const HOURS = Array.from({ length: 25 }, (_, h) => h);
const clock = (h: number) => `${String(h).padStart(2, "0")}:00`;
type Output = z.output<typeof telephonySettings>;
type Saved = Omit<Output, "password"> & { hasPassword: boolean };

/** Where the phone system's Manager Interface is, and the read-only user the app signs in with. */
export default function TelephonySettingsPage() {
  const t = useTranslations("settings.telephony");
  const ts = useTranslations("settings");
  const { data, isLoading } = useApi<Saved>("/settings/telephony");
  const form = useForm<Input, unknown, Output>({ resolver: zodResolver(telephonySettings) });
  useEffect(() => {
    if (!data) return;
    const values: Input & { hasPassword?: boolean } = { ...data, password: "" };
    delete values.hasPassword;
    form.reset(values);
  }, [data, form]);
  const save = useApiMutation((values: Output) => api("/settings/telephony", { method: "PUT", body: values }), { success: ts("saved"), form });
  const test = useApiMutation(
    () => api<{ ok: true; extensions: number; online: number } | { ok: false; error: string }>("/settings/telephony/test", { body: telephonySettings.parse(form.getValues()) }),
    { onSuccess: (r) => (r.ok ? toast.success(t("testOk", { extensions: r.extensions, online: r.online })) : toast.error(r.error)) },
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <SettingsCard title={t("title")} description={t("description")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending} loading={isLoading} className="xl:max-w-none">
        <SwitchField name="enabled" label={t("enabled")} description={t("enabledHint")} />
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <TextField name="host" label={t("host")} description={t("hostHint")} dir="ltr" autoComplete="off" />
          <NumberField name="port" label={t("port")} min={1} />
        </div>
        <TextField name="username" label={t("username")} dir="ltr" autoComplete="off" />
        <TextField name="password" label={t("password")} description={data?.hasPassword ? t("passwordSaved") : t("passwordNone")} type="password" dir="ltr" autoComplete="new-password" />
        <TextField name="subnet" label={t("subnet")} description={t("subnetHint")} dir="ltr" autoComplete="off" />
        <fieldset className="grid gap-4 rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">{t("alertsTitle")}</legend>
          <p className="text-xs text-muted-foreground">{t("alertsHint")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField name="alertFromHour" label={t("alertFrom")} options={HOURS.slice(0, 24).map((h) => ({ value: h, label: clock(h) }))} />
            <SelectField name="alertToHour" label={t("alertTo")} options={HOURS.slice(1).map((h) => ({ value: h, label: clock(h) }))} />
          </div>
          <NumberField name="alertAfterMinutes" label={t("alertAfter")} description={t("alertAfterHint")} min={1} step={1} />
          <SwitchField name="alertWeekends" label={t("alertWeekends")} description={t("alertWeekendsHint")} />
        </fieldset>
        <Button type="button" variant="outline" onClick={() => test.mutate(undefined)} disabled={test.isPending} className="justify-self-start">
          <PlugZap />
          {test.isPending ? t("testing") : t("test")}
        </Button>
      </SettingsCard>
      <Card>
        <CardHeader>
          <CardTitle>{t("setupTitle")}</CardTitle>
          <CardDescription>{t("setupIntro")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{t("setup1")}</p>
          <pre dir="ltr" className="overflow-x-auto rounded-md border bg-muted/40 p-3 text-xs whitespace-pre-wrap">
            {`[itapp]
secret = ${t("setupPassword")}
deny = 0.0.0.0/0.0.0.0
permit = ${t("setupServer")}/255.255.255.255
read = system,reporting
write = system,reporting`}
          </pre>
          <p>{t("setup2")}</p>
          <p>{t("setup3")}</p>
          <p className="text-muted-foreground">{t("setupSafe")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
