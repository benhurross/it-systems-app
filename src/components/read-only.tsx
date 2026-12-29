"use client";

import { createContext, useContext, type ReactNode } from "react";
import { canEdit, isReadOnly, type Area } from "@/lib/permissions";
import { homeFor } from "@/lib/nav";
import { StatusPage } from "./status-page";
import { useCurrentUser } from "./app-shell/current-user";

/**
 * Where the signed-in role only looks (an Executive across IT): forms show their values but cannot
 * be saved, and add, edit and delete are left out. The API refuses such changes all the same.
 */
const ReadOnly = createContext(false);

/** Marks the IT pages: read-only there for roles that only look. Their own requests stay theirs. */
export function ReadOnlyArea({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  return <ReadOnly.Provider value={isReadOnly(user.role)}>{children}</ReadOnly.Provider>;
}

export const useReadOnly = () => useContext(ReadOnly);

/** What changes things: shown only to those who may. */
export function Editors({ children }: { children: ReactNode }) {
  return useReadOnly() ? null : children;
}

/** A page that only changes things (an import, a new record): not there for those who only look. */
export function WritersOnly({ area = "it", children }: { area?: Area; children: ReactNode }) {
  const user = useCurrentUser();
  return canEdit(user.role, area) ? children : <StatusPage kind="forbidden" home={homeFor(user.role)} />;
}
