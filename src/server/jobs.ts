import { deliverPending, pruneOutbox } from "./mail/outbox";
import { pruneNotifications } from "./services/notifications";
import { pruneSiteHistory, runSiteChecks } from "./services/site-watch";
import { pruneTelephony, runTelephony } from "./services/telephony";
import { autoCloseResolved } from "./services/respond";
import { remindDueTasks } from "./services/team";
import { failureLog } from "./loop-errors";

const TICK_MS = 60_000;
const DAY_MS = 86_400_000;
const server = globalThis as typeof globalThis & { jobsStarted?: boolean };

/**
 * Housekeeping, once per server process: every minute, closing unanswered resolved tickets,
 * reminding of team tasks due (once a day each) and sending the email that is waiting; once a day, clearing old email from the outbox.
 */
export function startJobs() {
  if (server.jobsStarted) return;
  server.jobsStarted = true;
  let lastPrune = 0;
  // Each job on its own: one failing (a website that times out, a database hiccup) never stops the others.
  const logs = new Map<string, ReturnType<typeof failureLog>>();
  const run = async (name: string, job: () => Promise<unknown>) => {
    const log = logs.get(name) ?? logs.set(name, failureLog(`Background job: ${name}`)).get(name)!;
    try {
      await job();
      log.succeeded();
    } catch (error) {
      // The next tick tries again.
      log.failed(error);
    }
  };
  const tick = async () => {
    await run("closing resolved tickets", autoCloseResolved);
    await run("task reminders", remindDueTasks);
    // The website: each page every few minutes, and reminders of alerts nobody has acknowledged;
    // before the emails go, so its alerts leave in the same minute.
    await run("website watch", runSiteChecks);
    // The phones, from the phone system, each minute.
    await run("telephony", runTelephony);
    await run("sending email", deliverPending);
    if (Date.now() - lastPrune >= DAY_MS) {
      lastPrune = Date.now();
      await run("clearing old records", async () => {
        await pruneOutbox();
        await pruneNotifications(new Date());
        await pruneSiteHistory();
        await pruneTelephony();
      });
    }
    setTimeout(tick, TICK_MS).unref();
  };
  setTimeout(tick, TICK_MS).unref();
}
