"use client";

import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ACCOUNT_PHOTO } from "@/lib/account-photo";
import { api, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { MAX_UPLOAD_BYTES, sniffType } from "@/lib/files";

/** The circle the photo is placed in, in screen pixels. */
const FRAME = 224;
const MAX_ZOOM = 4;

type Source = { url: string; img: HTMLImageElement; width: number; height: number };
type View = { zoom: number; dx: number; dy: number };

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

/** Only the app's own photo addresses are shown: an account's `image` could otherwise point anywhere. */
export const ownPhoto = (image: string | null | undefined) => (image && image.startsWith("/api/users/") ? image : undefined);

/** The person's photo in a circle, or their initials until they add one. */
export function UserAvatar({ name, image, className, fallbackClassName }: { name: string; image?: string | null; className?: string; fallbackClassName?: string }) {
  return (
    <Avatar className={className}>
      <AvatarImage src={ownPhoto(image)} alt="" className="object-cover" />
      <AvatarFallback className={fallbackClassName}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

/** The view kept within bounds: the photo always covers the whole circle. */
function bounded(source: Source, view: View): View {
  const zoom = Math.min(Math.max(view.zoom, 1), MAX_ZOOM);
  const k = (FRAME * zoom) / Math.min(source.width, source.height);
  const maxX = (source.width * k - FRAME) / 2;
  const maxY = (source.height * k - FRAME) / 2;
  return { zoom, dx: Math.min(Math.max(view.dx, -maxX), maxX), dy: Math.min(Math.max(view.dy, -maxY), maxY) };
}

/** Where the photo is drawn inside the frame, in frame pixels. */
function placement(source: Source, view: View) {
  const k = (FRAME * view.zoom) / Math.min(source.width, source.height);
  const width = source.width * k;
  const height = source.height * k;
  return { x: (FRAME - width) / 2 + view.dx, y: (FRAME - height) / 2 + view.dy, width, height };
}

/** Reads a chosen file as an image, or says why it cannot be used. */
async function prepare(file: File): Promise<Source> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("fileSize");
  const type = sniffType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (type !== "image/jpeg" && type !== "image/png") throw new Error("photoType");
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("photoType");
  }
  if (Math.min(img.naturalWidth, img.naturalHeight) < ACCOUNT_PHOTO.min) {
    URL.revokeObjectURL(url);
    throw new Error("photoSmall");
  }
  return { url, img, width: img.naturalWidth, height: img.naturalHeight };
}

/**
 * Changing one's own photo: choose a picture, drag it and zoom it inside the circle, save. It is
 * saved as a small square JPEG. With a photo already there, it can be removed to show initials.
 */
export function AccountPhotoDialog({ open, onOpenChange, name, image }: { open: boolean; onOpenChange: (open: boolean) => void; name: string; image?: string | null }) {
  const t = useTranslations("account.photo");
  const { refetch } = authClient.useSession();
  const [source, setSource] = useState<Source | null>(null);
  const [view, setView] = useState<View>({ zoom: 1, dx: 0, dy: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const inputId = useId();
  const zoomId = useId();
  const hintId = useId();

  useEffect(() => () => void (source && URL.revokeObjectURL(source.url)), [source]);

  const close = () => {
    setSource(null);
    setError(null);
    onOpenChange(false);
  };
  const explain = (key: string) => t((["fileSize", "photoType", "photoSmall", "photoShape", "fileEmpty"] as const).includes(key as "fileSize") ? `errors.${key as "fileSize"}` : "errors.generic");
  const move = (dx: number, dy: number) => source && setView((v) => bounded(source, { ...v, dx: v.dx + dx, dy: v.dy + dy }));
  const zoomTo = (zoom: number) => source && setView((v) => bounded(source, { ...v, zoom }));

  const save = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const p = placement(source, view);
      const f = ACCOUNT_PHOTO.saved / FRAME;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = ACCOUNT_PHOTO.saved;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source.img, p.x * f, p.y * f, p.width * f, p.height * f);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("photoType"))), "image/jpeg", 0.9));
      const form = new FormData();
      form.set("photo", blob, "photo.jpg");
      const res = await fetch("/api/me/photo", { method: "PUT", body: form });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "");
      await refetch();
      toast.success(t("saved"));
      close();
    } catch (e) {
      setError(explain(e instanceof Error ? e.message : ""));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api("/me/photo", { method: "DELETE" });
      await refetch();
      toast.success(t("removed"));
      close();
    } catch (e) {
      setError(explain(e instanceof ApiError ? e.message : ""));
    } finally {
      setBusy(false);
    }
  };

  const p = source ? placement(source, view) : null;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4">
          {source && p ? (
            <div
              role="group"
              tabIndex={0}
              aria-label={t("position")}
              aria-describedby={hintId}
              className="relative cursor-grab touch-none overflow-hidden rounded-full bg-muted outline-none ring-offset-2 ring-offset-background focus-visible:ring-[3px] focus-visible:ring-ring active:cursor-grabbing"
              style={{ width: FRAME, height: FRAME }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerMove={(e) => {
                if (!drag.current) return;
                move(e.clientX - drag.current.x, e.clientY - drag.current.y);
                drag.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerUp={() => (drag.current = null)}
              onWheel={(e) => zoomTo(view.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 10 : 2;
                const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                if (moves[e.key]) move(...moves[e.key]);
                else if (e.key === "+" || e.key === "=") zoomTo(view.zoom * 1.1);
                else if (e.key === "-" || e.key === "_") zoomTo(view.zoom / 1.1);
                else return;
                e.preventDefault();
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a local file being cropped, not a page image */}
              <img
                src={source.url}
                alt=""
                draggable={false}
                className="pointer-events-none absolute max-w-none select-none"
                style={{ left: p.x, top: p.y, width: p.width, height: p.height }}
              />
            </div>
          ) : (
            <UserAvatar name={name} image={image} className="size-28" fallbackClassName="bg-primary text-3xl text-primary-foreground" />
          )}

          {source && (
            <>
              <p id={hintId} className="text-center text-xs text-muted-foreground">
                {t("hint")}
              </p>
              <div className="flex w-full items-center gap-2">
                <label htmlFor={zoomId} className="text-sm font-medium">
                  {t("zoom")}
                </label>
                <Button type="button" variant="outline" size="icon-sm" aria-label={t("zoomOut")} disabled={view.zoom <= 1} onClick={() => zoomTo(view.zoom / 1.1)}>
                  <Minus />
                </Button>
                <input
                  id={zoomId}
                  type="range"
                  min={1}
                  max={MAX_ZOOM}
                  step={0.01}
                  value={view.zoom}
                  onChange={(e) => zoomTo(Number(e.target.value))}
                  className="min-w-0 flex-1 accent-primary"
                />
                <Button type="button" variant="outline" size="icon-sm" aria-label={t("zoomIn")} disabled={view.zoom >= MAX_ZOOM} onClick={() => zoomTo(view.zoom * 1.1)}>
                  <Plus />
                </Button>
              </div>
            </>
          )}

          <div className="grid w-full gap-2">
            <label htmlFor={inputId} className="text-sm font-medium">
              {source || ownPhoto(image) ? t("chooseAnother") : t("choose")}
            </label>
            <Input
              id={inputId}
              type="file"
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              aria-invalid={error ? true : undefined}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                setError(null);
                if (!file) return;
                try {
                  const next = await prepare(file);
                  setSource(next);
                  setView({ zoom: 1, dx: 0, dy: 0 });
                } catch (err) {
                  setError(explain(err instanceof Error ? err.message : ""));
                }
              }}
            />
            <p className="text-xs text-muted-foreground">{t("files")}</p>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {ownPhoto(image) && !source ? (
            <Button variant="outline" className="text-destructive hover:text-destructive" disabled={busy} onClick={remove}>
              {t("remove")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={close}>
              {t("cancel")}
            </Button>
            <Button disabled={!source || busy} onClick={save}>
              {t("save")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
