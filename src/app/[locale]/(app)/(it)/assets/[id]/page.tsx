"use client";

import { Archive, ArrowLeft, ArrowRightLeft, Network, Pencil, Tag } from "lucide-react";
import { Editors } from "@/components/read-only";
import { useTranslations } from "next-intl";
import { use, useState, type ReactNode } from "react";
import { AttachmentList, AttachmentsCard } from "@/components/attachments";
import { AssetPhoto } from "@/components/assets/asset-photo";
import { OnPlansCard } from "@/components/network/floor-plan/on-plans-card";
import { SignInCard } from "@/components/assets/sign-in-card";
import { BeyondRepairNote, MarkBeyondRepair } from "@/components/assets/beyond-repair";
import { WorkstationChecksCard } from "@/components/workstation/checks-card";
import { AnydeskConnect } from "@/components/assets/anydesk-connect";
import { AssetDialog, toAssetInput } from "@/components/assets/asset-dialog";
import { MoveDialog } from "@/components/assets/move-dialog";
import { EnumBadge } from "@/components/badges";
import { StatusBadge } from "@/components/status-badge";
import { StatusPage } from "@/components/status-page";
import { DeleteRecord } from "@/components/delete-record";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { useLookups } from "@/hooks/use-lookups";
import { Link, useRouter } from "@/i18n/navigation";
import { formatAnydeskId } from "@/lib/anydesk";
import { api } from "@/lib/api";
import type { AssetDetail } from "@/lib/api-types";
import { assetSpecs, driveSize } from "@/lib/asset-specs";
import { isoDate } from "@/lib/dates";
import { ref } from "@/lib/domain";
import { assetFlags, type AssetFlags } from "@/lib/lifecycle";

export default function AssetPage({ params }: PageProps<"/[locale]/assets/[id]">) {
  const { id } = use(params);
  const t = useTranslations();
  const router = useRouter();
  const format = useFormat();
  const lookups = useLookups();
  const [dialog, setDialog] = useState<"edit" | "move" | null>(null);
  const { data: asset, isLoading } = useApi<AssetDetail>(`/assets/${id}`);
  const retire = useApiMutation(
    () => api(`/assets/${id}`, { method: "PATCH", body: { ...toAssetInput(asset!), status: "retired", assignedTo: null } }),
    { success: t("assets.retired") },
  );

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (!asset) return <StatusPage kind="notFound" home="/assets/inventory" />;

  const flags = assetFlags(asset, isoDate());
  const raised = (Object.keys(flags) as (keyof AssetFlags)[]).filter((k) => flags[k]);
  const dash = <span className="text-muted-foreground">—</span>;

  return (
    <div className="space-y-6">
      <Link href="/assets/inventory" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 rtl:rotate-180" />
        {t("assets.back")}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono text-muted-foreground">{ref("asset", asset.id)}</span>
            <EnumBadge kind="assetStatus" value={asset.status} />
            <EnumBadge kind="criticality" value={asset.criticality} />
            {asset.monitorMethod !== "none" && <EnumBadge kind="deviceStatus" value={asset.monitorStatus} />}
            {raised.map((f) => (
              <StatusBadge key={f} tone={f === "warrantyExpiring" ? "warning" : "danger"}>
                {t(`assets.flags.${f}`)}
              </StatusBadge>
            ))}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{asset.name}</h1>
          <p className="text-muted-foreground">
            {lookups.label("asset_type", asset.type)} · {lookups.label("location", asset.location)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {asset.anydeskId && <AnydeskConnect id={asset.anydeskId} />}
          <Button variant="outline" asChild>
            <Link href={`/cmdb?item=${asset.id}`}>
              <Network />
              {t("assets.openCmdb")}
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/assets/tags?ids=${asset.id}`}>
              <Tag />
              {t("assets.tags.printTag")}
            </Link>
          </Button>
          <Editors>
          <Button variant="outline" onClick={() => setDialog("edit")}>
            <Pencil />
            {t("common.edit")}
          </Button>
          {asset.status !== "retired" && (
            <>
              <Button variant="outline" onClick={() => setDialog("move")}>
                <ArrowRightLeft />
                {t("assets.move")}
              </Button>
              <MarkBeyondRepair asset={asset} />
              <Button variant="outline" onClick={() => retire.mutate(undefined)} disabled={retire.isPending}>
                <Archive />
                {t("assets.retire")}
              </Button>
            </>
          )}
          <DeleteRecord impact={`asset/${asset.id}`} path={`/assets/${asset.id}`} name={asset.name} detail={t("assets.deleteDetail")} onDeleted={() => router.push("/assets/inventory")} />
          </Editors>
        </div>
      </div>

      <BeyondRepairNote asset={asset} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <CardTitle>{t("assets.specs")}</CardTitle>
                <div className="w-36 shrink-0 sm:w-44">
                  <AssetPhoto assetId={asset.id} name={asset.name} />
                </div>
              </CardHeader>
              <CardContent>
                <dl className="@container divide-y text-sm">
                  <Row label={t("assets.category")}>{lookups.label("asset_category", asset.category)}</Row>
                  <Row label={t("assets.model")}>
                    {[lookups.label("manufacturer", asset.manufacturer), asset.model].filter(Boolean).join(" ") || dash}
                  </Row>
                  <Row label={t("assets.serial")}>{asset.serial ?? dash}</Row>
                  <Row label={t("assets.os")}>{asset.os ?? dash}</Row>
                  <HardwareRows asset={asset} />
                  <Row label={t("assets.ipAddress")}>{asset.ipAddress ? <span dir="ltr" className="font-mono">{asset.ipAddress}</span> : dash}</Row>
                  <Row label={t("assets.macAddress")}>{asset.macAddress ? <span dir="ltr" className="font-mono">{asset.macAddress}</span> : dash}</Row>
                  <Row label={t("assets.anydeskId")}>{asset.anydeskId ? <span dir="ltr" className="font-mono">{formatAnydeskId(asset.anydeskId)}</span> : dash}</Row>
                  <Row label={t("assets.assignedTo")}>{asset.assignedName ?? t("assets.unassigned")}</Row>
                  <Row label={t("assets.room")}>
                    {asset.room || dash}
                    {asset.room && asset.planId && (
                      <Link href={`/network/floor-plan?plan=${asset.planId}&device=${asset.id}`} className="ms-2 text-primary hover:underline">
                        {t("assets.showOnPlan")}
                      </Link>
                    )}
                  </Row>
                  <Row label={t("assets.monitorMethod")}>
                    {t(`enums.monitorMethod.${asset.monitorMethod}`)}
                    {asset.monitorMethod === "tcp" && asset.monitorPort && ` ${asset.monitorPort}`}
                  </Row>
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t("assets.lifecycle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="@container divide-y text-sm">
                  <Row label={t("assets.purchaseDate")}>{asset.purchaseDate ? format.date(asset.purchaseDate) : dash}</Row>
                  <Row label={t("assets.purchaseCost")}>{asset.purchaseCost !== null ? format.currency(asset.purchaseCost) : dash}</Row>
                  {asset.purchaseId && (
                    <Row label={t("assets.purchase")}>
                      <Link href="/finance/purchases" className="font-mono text-primary hover:underline">
                        {ref("purchase", asset.purchaseId)}
                      </Link>
                    </Row>
                  )}
                  <Row label={t("assets.warrantyEnd")}>{asset.warrantyEnd ? format.date(asset.warrantyEnd) : dash}</Row>
                  <Row label={t("assets.supportStatus")}>
                    <EnumBadge kind="supportStatus" value={asset.supportStatus} />
                  </Row>
                  {asset.notes && <Row label={t("assets.notes")}>{asset.notes}</Row>}
                </dl>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t("assets.movements")}</CardTitle>
            </CardHeader>
            <CardContent>
              {asset.movements.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("assets.noMovements")}</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("common.date")}</TableHead>
                      <TableHead>{t("assets.from")}</TableHead>
                      <TableHead>{t("assets.to")}</TableHead>
                      <TableHead>{t("assets.reason")}</TableHead>
                      <TableHead>{t("assets.by")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {asset.movements.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell className="whitespace-nowrap">{format.date(m.movedAt)}</TableCell>
                        <TableCell>{[lookups.label("location", m.fromLocation), m.fromRoom, m.fromEmployeeName].filter(Boolean).join(" · ")}</TableCell>
                        <TableCell>{[lookups.label("location", m.toLocation), m.toRoom, m.toEmployeeName].filter(Boolean).join(" · ")}</TableCell>
                        <TableCell>{m.reason}</TableCell>
                        <TableCell>{m.movedBy}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <AttachmentsCard entity="asset" entityId={asset.id}>
            {asset.purchaseId && (
              <section className="space-y-2">
                <h3 className="text-sm font-medium">{t("attachments.fromPurchase", { ref: ref("purchase", asset.purchaseId) })}</h3>
                <AttachmentList entity="purchase" entityId={asset.purchaseId} readOnly />
              </section>
            )}
          </AttachmentsCard>
          <OnPlansCard assetId={asset.id} />
          <SignInCard asset={asset} />
          <WorkstationChecksCard assetId={asset.id} />
          <Card>
            <CardHeader>
              <CardTitle>{t("assets.relationships")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {asset.relationships.map((r) => {
                  const outgoing = r.sourceId === asset.id;
                  const otherId = outgoing ? r.targetId : r.sourceId;
                  const otherName = outgoing ? r.targetName : r.sourceName;
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">
                        {outgoing ? t(`enums.relationType.${r.type}`) : `${t("cmdb.reliedOnBy")} (${t(`enums.relationType.${r.type}`)})`}
                      </span>
                      <Link href={`/assets/${otherId}`} className="font-medium text-primary hover:underline">
                        {otherName}
                      </Link>
                    </li>
                  );
                })}
                {asset.relationships.length === 0 && <li className="text-muted-foreground">{t("cmdb.noImpact")}</li>}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("assets.software")}</CardTitle>
            </CardHeader>
            <CardContent>
              {asset.software.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("assets.noSoftware")}</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {asset.software.map((s) => (
                    <li key={s.licenseId}>
                      <Link href={`/software/${s.licenseId}`} className="text-primary hover:underline">
                        {s.product}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("assets.tickets")}</CardTitle>
            </CardHeader>
            <CardContent>
              {asset.tickets.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("assets.noTickets")}</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {asset.tickets.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <Link href={`/tickets/${x.id}`} className="min-w-0 break-words text-primary hover:underline">
                        <span className="font-mono">{ref("ticket", x.id)}</span> {x.subject}
                      </Link>
                      <EnumBadge kind="ticketStatus" value={x.status} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      {dialog === "edit" && <AssetDialog asset={asset} onClose={() => setDialog(null)} />}
      {dialog === "move" && <MoveDialog asset={asset} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2 @[16rem]:grid-cols-[9rem_1fr] @[16rem]:gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** The asset's hardware, as far as its type has it and it is recorded. */
function HardwareRows({ asset }: { asset: AssetDetail }) {
  const t = useTranslations("assets.hardware");
  const lookups = useLookups();
  const specs = assetSpecs.parse(asset.specs ?? {});
  const cpu = lookups.label("processor", specs.cpu);
  const drives = specs.drives.map((d) => [driveSize(d), lookups.label("storage_type", d.type)].filter(Boolean).join(" ")).filter(Boolean);
  return (
    <>
      {cpu && <Row label={t("processor")}>{cpu}</Row>}
      {specs.vcpus && <Row label={t("vcpus")}>{specs.vcpus}</Row>}
      {specs.ramGb && <Row label={t("ram")}>{specs.ramGb}</Row>}
      {drives.length > 0 && <Row label={t("storage")}>{drives.join(" + ")}</Row>}
      {specs.screenInches && <Row label={t("screen")}>{specs.screenInches}″</Row>}
      {specs.portCount && <Row label={t("portCount")}>{specs.portCount}</Row>}
    </>
  );
}
