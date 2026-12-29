import { Activity, AppWindow, BookOpen, ClipboardCheck, FileBarChart, FileText, FolderKanban, GitPullRequestArrow, Globe, Inbox, LayoutDashboard, ListTodo, Monitor, Network, Settings, ShieldAlert, SquarePen, Target, Ticket, Users, UsersRound, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { can, canEdit, type Area } from "./permissions";

export type NavItem = {
  key:
    | "home"
    | "dashboard"
    | "kpis"
    | "tickets"
    | "knowledge"
    | "changes"
    | "workstationChecks"
    | "itForms"
    | "assets"
    | "cmdb"
    | "software"
    | "network"
    | "website"
    | "projects"
    | "finance"
    | "risk"
    | "people"
    | "settings"
    | "team"
    | "myWork"
    | "myRequests"
    | "newRequest"
    | "tools"
    | "reports";
  href: string;
  icon: LucideIcon;
  /** Narrower than its group's: only roles reaching this area see it. */
  area?: Area;
  /** Hidden from roles that also reach this area, as its group's hiddenWith. */
  hiddenWith?: Area;
  /** Only for roles that work in the group's area, not those who only look (an Executive). */
  workers?: boolean;
};

export type NavGroup = {
  key: "overview" | "serviceDesk" | "infrastructure" | "management" | "self" | "workspace" | "system";
  area: Area;
  /** Hidden from roles that work in this area; self service is for people outside IT. */
  hiddenWith?: Area;
  items: NavItem[];
};

export const NAV: NavGroup[] = [
  {
    key: "overview",
    area: "it",
    items: [
      { key: "dashboard", href: "/", icon: LayoutDashboard },
      { key: "myWork", href: "/my-work", icon: ListTodo, workers: true },
      { key: "kpis", href: "/kpis", icon: Target },
      { key: "reports", href: "/reports", icon: FileBarChart },
    ],
  },
  {
    key: "serviceDesk",
    area: "it",
    items: [
      { key: "tickets", href: "/tickets", icon: Ticket },
      { key: "knowledge", href: "/knowledge", icon: BookOpen },
      { key: "changes", href: "/changes", icon: GitPullRequestArrow },
      { key: "workstationChecks", href: "/workstation-checks", icon: ClipboardCheck },
      { key: "itForms", href: "/it-forms", icon: FileText },
    ],
  },
  {
    key: "infrastructure",
    area: "it",
    items: [
      { key: "assets", href: "/assets", icon: Monitor },
      { key: "cmdb", href: "/cmdb", icon: Network },
      { key: "software", href: "/software", icon: AppWindow },
      { key: "network", href: "/network", icon: Activity },
      { key: "website", href: "/website", icon: Globe },
    ],
  },
  {
    key: "management",
    area: "it",
    items: [
      { key: "team", href: "/team", icon: UsersRound, area: "manager" },
      { key: "projects", href: "/projects", icon: FolderKanban },
      { key: "finance", href: "/finance", icon: Wallet },
      { key: "risk", href: "/risk", icon: ShieldAlert },
      { key: "people", href: "/people", icon: Users },
    ],
  },
  {
    key: "self",
    area: "request",
    hiddenWith: "it",
    items: [
      // An Executive, who only looks at IT, raises requests here; the rest they find under IT.
      { key: "home", href: "/home", icon: LayoutDashboard, hiddenWith: "it" },
      { key: "myRequests", href: "/requests", icon: Inbox },
      { key: "newRequest", href: "/requests/new", icon: SquarePen },
      { key: "knowledge", href: "/knowledge", icon: BookOpen, hiddenWith: "it" },
    ],
  },
  {
    // Everyone's: tools for everyday work.
    key: "workspace",
    area: "request",
    items: [{ key: "tools", href: "/tools", icon: Wrench }],
  },
  {
    key: "system",
    area: "settings",
    items: [{ key: "settings", href: "/settings", icon: Settings }],
  },
];

export function navFor(role: string | null | undefined): NavGroup[] {
  return NAV.filter((g) => can(role, g.area) && !(g.hiddenWith && canEdit(role, g.hiddenWith))).map((g) => ({
    ...g,
    items: g.items.filter(
      (i) => (!i.area || can(role, i.area)) && !(i.hiddenWith && can(role, i.hiddenWith)) && (!i.workers || canEdit(role, g.area)),
    ),
  }));
}

/** Where a role lands after signing in, and where the logo points. */
export function homeFor(role: string | null | undefined): string {
  return can(role, "it") ? "/" : "/home";
}

const matches = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** The nav href a pathname belongs to: the longest one that matches, so /requests/new is not also /requests. */
export function activeHref(groups: NavGroup[], pathname: string): string | undefined {
  return groups
    .flatMap((g) => g.items.map((i) => i.href))
    .filter((href) => matches(href, pathname))
    .sort((a, b) => b.length - a.length)[0];
}
