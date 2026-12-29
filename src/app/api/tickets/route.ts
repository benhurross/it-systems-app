import { ticketCreate } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { createTicket, listTickets } from "@/server/services/tickets";

/** IT sees every ticket; everyone else sees and raises their own. */
export const GET = handler(async (req) => {
  const user = await requireUser("request");
  // `?mine=1`: only one's own requests, for someone who also sees everyone's (an Executive).
  return listTickets(user, { mine: new URL(req.url).searchParams.get("mine") === "1" });
});

export const POST = handler(async (req) => {
  const user = await requireUser("request");
  return createTicket(user, await body(req, ticketCreate));
});
