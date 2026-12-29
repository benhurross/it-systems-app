import { AsyncLocalStorage } from "node:async_hooks";
import { promisify } from "node:util";
import { gzip as gzipCallback } from "node:zlib";
import { z } from "zod";
import { can, canEdit, type Area } from "@/lib/permissions";
import type { SessionUser } from "./auth";
import { currentSession, currentUser } from "./current-user";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new HttpError(404, "Not found");
export const badRequest = (message: string) => new HttpError(400, message);
export const forbidden = (message = "Not allowed") => new HttpError(403, message);

/** The signed-in user, provided their role reaches `area`. 401 when signed out, 403 when not allowed. */
export async function requireUser(area: Area): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Sign in required");
  if (!can(user.role, area)) throw forbidden();
  mayWrite(user.role, area);
  return user;
}

/** The method of the request a route handler is answering, so a read-only role is held to reading. */
const method = new AsyncLocalStorage<string>();
const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** A read-only role may read anything it sees, but change only what is its own (its requests). */
function mayWrite(role: string | null | undefined, area: Area) {
  if (canEdit(role, area)) return;
  if (READS.has(method.getStore() ?? "POST")) return;
  throw forbidden("readOnly");
}

/** As requireUser, with the sign-in itself: for what acts on where one is signed in. */
export async function requireSession(area: Area) {
  const found = await currentSession();
  if (!found) throw new HttpError(401, "Sign in required");
  if (!can(found.user.role, area)) throw forbidden();
  mayWrite(found.user.role, area);
  return found;
}

/** Postgres error codes, read through Drizzle's wrapper. */
const pgCode = (error: unknown): string | undefined =>
  (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;

const gzip = promisify(gzipCallback);
/** Smaller replies are sent as they are: compressing them would save less than it costs. */
const COMPRESS_FROM = 8 * 1024;

/**
 * A value as JSON, compressed when it is large and the browser accepts gzip. Next.js compresses
 * pages but not route handlers' replies, and a long list sent in full is slow over Wi-Fi.
 */
async function json(req: Request, value: unknown) {
  const text = JSON.stringify(value ?? null);
  if (text.length < COMPRESS_FROM || !/\bgzip\b/.test(req.headers.get("accept-encoding") ?? "")) {
    return new Response(text, { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  return new Response(new Uint8Array(await gzip(text)), {
    headers: { "content-type": "application/json; charset=utf-8", "content-encoding": "gzip", vary: "Accept-Encoding" },
  });
}

/** Wraps a route handler: returns plain values as JSON and maps known errors to status codes. */
export function handler<C = unknown>(fn: (req: Request, ctx: C) => Promise<unknown>) {
  return (req: Request, ctx: C): Promise<Response> => method.run(req.method, async () => {
    try {
      const result = await fn(req, ctx);
      return result instanceof Response ? result : json(req, result);
    } catch (error) {
      if (error instanceof HttpError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof z.ZodError) {
        return Response.json({ error: "Invalid input", issues: error.issues }, { status: 400 });
      }
      if (pgCode(error) === "23505") return Response.json({ error: "That already exists" }, { status: 409 });
      if (pgCode(error) === "23503") return Response.json({ error: "A linked record does not exist" }, { status: 400 });
      throw error;
    }
  });
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  return schema.parse(await req.json());
}

/** The numeric `[id]` segment of a route; 404 for anything else. */
export async function idParam(ctx: { params: Promise<{ id: string }> }): Promise<number> {
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) throw notFound();
  return id;
}

/** The first row, or 404. */
export function one<T>(rows: T[]): T {
  if (rows.length === 0) throw notFound();
  return rows[0];
}

/** The year a request asks for with `?year=`; the current year when it names none. */
export function yearParam(req: Request) {
  const year = new URL(req.url).searchParams.get("year");
  if (!year) return new Date().getFullYear();
  const n = Number(year);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) throw badRequest("year");
  return n;
}

/** The quarter (1 to 4) a request asks for with `?quarter=`; null for the whole year. */
export function quarterParam(req: Request) {
  const q = new URL(req.url).searchParams.get("quarter");
  if (!q) return null;
  const n = Number(q);
  if (!Number.isInteger(n) || n < 1 || n > 4) throw badRequest("quarter");
  return n;
}

/** A JSON field of a multipart form, as sent with a file; 400 when it is not JSON. */
export function formJson(form: FormData, name: string): unknown {
  const value = form.get(name);
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    throw badRequest(name);
  }
}
