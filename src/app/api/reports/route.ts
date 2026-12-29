import { handler, requireUser } from "@/server/http";
import { reportsOverview } from "@/server/services/reports";

export const GET = handler(async () => reportsOverview(await requireUser("it")));
