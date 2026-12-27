import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import { readSheet } from "read-excel-file/node";
import type { z } from "zod";
import { MAX_UPLOAD_BYTES } from "@/lib/files";
import { patchKey, readPatchSheet, type Cell } from "@/lib/patch-import";
import type { patchCheckInput } from "@/lib/schemas";
import { audit, type Actor } from "../audit";
import { db } from "../db";
import { assets, attachments, patchChecks } from "../db/schema";
import { removeStoredFile } from "../files";
import { badRequest, one } from "../http";

/** Every check, newest first, with its asset's name and how many screenshots it has. */
export async function listPatchChecks() {
  return db
    .select({
      ...getTableColumns(patchChecks),
      assetName: assets.name,
      files: sql<number>`(select count(*)::int from ${attachments} where ${attachments.entity} = 'patch_check' and ${attachments.entityId} = ${patchChecks.id})`,
    })
    .from(patchChecks)
    .leftJoin(assets, eq(assets.id, patchChecks.assetId))
    .orderBy(sql`${patchChecks.checkDate} desc nulls last`, desc(patchChecks.id));
}

export async function createPatchCheck(input: z.infer<typeof patchCheckInput>, actor: Actor) {
  const row = one(await db.insert(patchChecks).values({ ...input, createdByName: actor.name }).returning());
  await audit(actor, "create", "patch_check", row.id, `Logged a patch check of ${row.server}${row.checkDate ? ` on ${row.checkDate}` : ""} (${row.status.replace(/_/g, " ")})`);
  return row;
}

export async function updatePatchCheck(id: number, input: z.infer<typeof patchCheckInput>, actor: Actor) {
  const row = one(await db.update(patchChecks).set(input).where(eq(patchChecks.id, id)).returning());
  await audit(actor, "update", "patch_check", id, `Updated the patch check of ${row.server} (${row.status.replace(/_/g, " ")})`);
  return row;
}

/** A check, with its screenshots. */
export async function deletePatchCheck(id: number, actor: Actor) {
  const row = one(await db.delete(patchChecks).where(eq(patchChecks.id, id)).returning());
  const files = await db
    .delete(attachments)
    .where(and(eq(attachments.entity, "patch_check"), eq(attachments.entityId, id)))
    .returning({ key: attachments.storageKey });
  for (const f of files) await removeStoredFile(f.key);
  await audit(actor, "delete", "patch_check", id, `Deleted the patch check of ${row.server}`);
  return { id };
}

/**
 * What loading a patch log would do or, with `apply`, does: adds each check not already there (the
 * same date, server and details), linking it to the asset of the same name when there is one.
 */
export async function importPatchChecks(file: { name: string; bytes: Uint8Array }, apply: boolean, actor: Actor) {
  if (file.bytes.length === 0) throw badRequest("fileEmpty");
  if (file.bytes.length > MAX_UPLOAD_BYTES) throw badRequest("fileSize");
  // An .xlsx workbook is a zip file.
  if (file.bytes[0] !== 0x50 || file.bytes[1] !== 0x4b) throw badRequest("fileType");
  let rows: Cell[][];
  try {
    rows = (await readSheet(Buffer.from(file.bytes))) as Cell[][];
  } catch {
    throw badRequest("fileType");
  }
  const { checks, problems } = readPatchSheet(rows);
  const [existing, known] = await Promise.all([db.select().from(patchChecks), db.select({ id: assets.id, name: assets.name }).from(assets)]);
  const have = new Set(existing.map(patchKey));
  const fresh = checks.filter((c) => {
    const key = patchKey(c);
    if (have.has(key)) return false;
    have.add(key);
    return true;
  });
  if (apply && fresh.length) {
    const byName = new Map(known.map((a) => [a.name.trim().toLowerCase(), a.id]));
    await db.insert(patchChecks).values(
      fresh.map((c) => {
        const { row, ...check } = c;
        void row;
        return { ...check, assetId: byName.get(check.server.trim().toLowerCase()) ?? null, createdByName: actor.name };
      }),
    );
    await audit(actor, "import", "patch_check", file.name, `Imported ${fresh.length} patch checks from ${file.name}`);
  }
  return { add: fresh.length, already: checks.length - fresh.length, problems, applied: apply };
}
