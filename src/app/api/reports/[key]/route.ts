import { z } from "zod";
import { REPORT_FORMATS, REPORT_KEYS, type ReportKey } from "@/lib/reports";
import { handler, notFound, requireUser } from "@/server/http";
import { makeReport } from "@/server/services/reports";

const day = z.iso.date();
const query = z.object({ from: day, to: day, format: z.enum(REPORT_FORMATS) });

/** A report, made now: `?from=YYYY-MM-DD&to=YYYY-MM-DD&format=pdf|xlsx`. Reading, so an Executive may. */
export const GET = handler(async (req, ctx: RouteContext<"/api/reports/[key]">) => {
  const user = await requireUser("it");
  const { key } = await ctx.params;
  if (!(REPORT_KEYS as string[]).includes(key)) throw notFound();
  const params = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const file = await makeReport(key as ReportKey, params, params.format, user);
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
    },
  });
});
