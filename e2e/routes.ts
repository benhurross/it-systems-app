import { expect, type Page } from "@playwright/test";
import type { Role } from "./env";

// Every page of the app. `:name` stands for the id of a record, filled in by `resolve`.
export const REQUEST = [
  "/home",
  "/requests",
  "/requests/new",
  "/requests/id-card",
  "/requests/:ticket",
  "/knowledge",
  "/knowledge/:article",
  "/tools",
  "/tools/pdf",
];
export const IT = [
  "/",
  "/my-work",
  "/kpis",
  "/reports",
  "/tickets",
  "/tickets/new",
  "/tickets/:ticket",
  "/tickets/:ticket/assign",
  "/knowledge/new",
  "/knowledge/:article/edit",
  "/changes",
  "/changes/:change",
  "/workstation-checks",
  "/it-forms",
  "/assets",
  "/assets/:asset",
  "/assets/inventory",
  "/assets/discovery",
  "/assets/tags",
  "/assets/import",
  "/cmdb",
  "/software",
  "/software/:license",
  "/network",
  "/network/status",
  "/network/telephony",
  "/website",
  "/network/daily",
  "/network/floor-plan",
  "/projects",
  "/projects/:project",
  "/finance",
  "/finance/budget",
  "/finance/purchases",
  "/finance/contracts",
  "/finance/vendors",
  "/risk",
  "/risk/register",
  "/risk/vulnerabilities",
  "/risk/patches",
  "/people",
  "/people/directory",
  "/people/directory/:employee",
  "/people/onboarding",
  "/people/offboarding",
  "/people/id-cards",
  "/people/id-cards/:card",
];
export const SETTINGS = [
  "/settings",
  "/settings/users",
  "/settings/lists",
  "/settings/rooms",
  "/settings/telephony",
  "/settings/service-desk",
  "/settings/monitoring",
  "/settings/email",
  "/settings/id-card",
  "/settings/label-printer",
  "/settings/tools",
  "/settings/api",
  "/settings/organisation",
];
/** The Admins' alone: not an IT Admin's. */
export const MANAGER = ["/settings/audit", "/team"];

/** Pages that only change things: an Executive, who only looks, is kept out. */
export const WRITERS_ONLY = ["/my-work", "/tickets/new", "/tickets/:ticket/assign", "/knowledge/new", "/knowledge/:article/edit", "/assets/discovery", "/assets/import"];

export const ALLOWED: Record<Role, string[]> = {
  admin: [...IT, ...REQUEST, ...SETTINGS, ...MANAGER],
  itAdmin: [...IT, ...REQUEST, ...SETTINGS],
  it: [...IT, ...REQUEST],
  employee: REQUEST,
  executive: [...IT.filter((r) => !WRITERS_ONLY.includes(r)), ...REQUEST, "/team"],
};

/** Where each placeholder's id comes from: the first record the role can list. */
const SOURCES: Record<string, string> = {
  ticket: "/api/tickets",
  article: "/api/kb",
  change: "/api/changes",
  asset: "/api/assets",
  license: "/api/licenses",
  project: "/api/projects",
  employee: "/api/employees",
  card: "/api/id-cards",
};

/** The route with each placeholder replaced by the id of a record the signed-in role can see. */
export async function resolve(page: Page, route: string) {
  let path = route;
  for (const [, name] of route.matchAll(/:(\w+)/g)) {
    const res = await page.request.get(SOURCES[name]);
    expect(res.ok(), `${SOURCES[name]} answered ${res.status()}`).toBe(true);
    const [first] = (await res.json()) as { id: number }[];
    expect(first, `no ${name} to open`).toBeDefined();
    path = path.replace(`:${name}`, String(first.id));
  }
  return path;
}

export const ALL = [...IT, ...REQUEST, ...SETTINGS, ...MANAGER];
