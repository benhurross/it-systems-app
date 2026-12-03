import { handler, requireUser } from "@/server/http";
import { markAllRead, myNotifications } from "@/server/services/notifications";

/** One's own notifications, newest first, and how many are unread. */
export const GET = handler(async () => myNotifications((await requireUser("request")).id));

/** All read. */
export const POST = handler(async () => markAllRead((await requireUser("request")).id));
