"use client";

import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import { initials, ownPhoto } from "./account-photo-dialog";

type Photo = { userId: string; employeeId: number | null; name: string; image: string | null };

/**
 * Finds a person's photo: by their account, else the directory entry an account is linked to, else
 * their name (for records that keep only a name). One list for the whole app, fetched once.
 */
export function usePhotoOf() {
  const { data = [] } = useApi<Photo[]>("/users/photos");
  return (who: { userId?: string | null; employeeId?: number | null; name?: string | null }) => {
    const found =
      (who.userId && data.find((p) => p.userId === who.userId)) ||
      (who.employeeId != null && data.find((p) => p.employeeId === who.employeeId)) ||
      (who.name && data.find((p) => p.name.trim().toLowerCase() === who.name!.trim().toLowerCase())) ||
      null;
    return found ? found.image : null;
  };
}

/** The photo alone, in a small circle (initials until they add one): for lines that name them already. */
export function PersonAvatar({ name, userId, employeeId, size = "sm" }: { name: string; userId?: string | null; employeeId?: number | null; size?: "sm" | "md" }) {
  const photoOf = usePhotoOf();
  const photo = ownPhoto(photoOf({ userId, employeeId, name }));
  return (
    // Decoration: the name is beside it. Initials are drawn by CSS, so the text of a cell, a search
    // or an export is the name alone.
    <span
      aria-hidden
      data-person-avatar
      data-initials={initials(name)}
      className={cn(
        "relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary/15 align-middle font-semibold text-primary before:content-[attr(data-initials)]",
        size === "md" ? "size-7 text-[0.7rem]" : "size-5 text-[0.55rem]",
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a small avatar from the app's own API */}
      {photo && <img src={photo} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

/**
 * A person as the app names them: their photo in a small circle (their initials until they add
 * one), then their name. As tall as the text beside it, so tables keep their rows.
 */
export function Person({
  name,
  userId,
  employeeId,
  size = "sm",
  className,
  nameClassName,
}: {
  name: string | null | undefined;
  userId?: string | null;
  employeeId?: number | null;
  size?: "sm" | "md";
  className?: string;
  nameClassName?: string;
}) {
  if (!name) return null;
  return (
    <span className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle", className)}>
      <PersonAvatar name={name} userId={userId} employeeId={employeeId} size={size} />
      <span className={cn("min-w-0 truncate", nameClassName)}>{name}</span>
    </span>
  );
}
