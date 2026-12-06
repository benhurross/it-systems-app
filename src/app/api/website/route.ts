import { watchedPageInput } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { addPage, listPages } from "@/server/services/site-watch";

/** The watched pages, their alerts and their last day of checks. */
export const GET = handler(async () => {
  await requireUser("it");
  return listPages();
});

/** A page to watch: Admins and IT Admins. */
export const POST = handler(async (req) => {
  const user = await requireUser("settings");
  return addPage(await body(req, watchedPageInput), user);
});
