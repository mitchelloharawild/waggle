"use client";

/** The photos of one record: small copies, one button to add, and the full picture on a tap. */
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { action } from "@/components/hive/screen";
import { useDates } from "@/areas/inspect/text";
import { useHive } from "@/lib/client/hive-store";
import { fetchPhoto, photosOf, shrinkPhoto } from "@/lib/client/photos";
import { sameTarget, type PhotoTarget } from "@/lib/photos";
import { cn } from "@/lib/utils";

interface Shown {
  id: string;
  takenAt: string;
  /** Held on this phone. */
  blob?: Blob;
  thumb?: string;
  waiting: boolean;
}

/** The photos of a record on this phone and on the server. */
export function usePhotos(target: PhotoTarget): Shown[] {
  const { data, photos } = useHive();
  const stored = (data.photos?.rows ?? []).filter((r) => sameTarget(r.target, target));
  const known = new Set(stored.map((r) => r.id));
  return [
    ...stored.map((r) => ({ id: r.id, takenAt: r.takenAt, thumb: r.thumb, waiting: false })),
    ...photosOf(photos, target)
      .filter((p) => !known.has(p.clientId))
      .map((p) => ({ id: p.clientId, takenAt: p.takenAt, blob: p.blob, waiting: !p.sentAt })),
  ].sort((a, b) => a.takenAt.localeCompare(b.takenAt));
}

export function Photos({
  target,
  of,
  offer = true,
  before,
}: {
  target: PhotoTarget;
  /** What is in the pictures, for screen readers and the button. */
  of?: string;
  /** Whether more can be added. */
  offer?: boolean;
  /** Runs before the first photo is stored, such as storing the draft it belongs to. */
  before?: () => Promise<void>;
}) {
  const t = useTranslations("hive.photos");
  const errors = useTranslations("hive.errors");
  const { data, store } = useHive();
  const photos = usePhotos(target);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  if (!data.photos) return null;
  const { perRecord, maxBytes } = data.photos;
  const room = perRecord - photos.length;
  const open = photos.find((p) => p.id === openId);

  async function add(files: File[]) {
    setBusy(true);
    try {
      const ready = [];
      for (const file of files.slice(0, room)) {
        ready.push({ target, takenAt: new Date().toISOString(), blob: await shrinkPhoto(file, maxBytes) });
      }
      await before?.();
      await store.addPhotos(ready);
      if (files.length > room) toast.warning(t("tooMany", { count: perRecord }));
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      toast.error(errors.has(reason as never) ? errors(reason as never) : t("notStored"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2.5 empty:hidden">
      {photos.length > 0 && (
        <ul aria-label={of ? t("listOf", { what: of }) : t("list")} className="flex flex-wrap gap-2.5">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button type="button" onClick={() => setOpenId(p.id)} className="block cursor-pointer text-sm">
                <Picture photo={p} thumb alt={t("open", { number: i + 1 })} className="size-24 rounded-[10px] border object-cover" />
                {p.waiting && <span className="block text-muted-foreground">{t("waiting")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {offer && room > 0 && (
        <>
          <button type="button" disabled={busy} className={action({ kind: "plain" })} onClick={() => input.current?.click()}>
            {busy ? t("adding") : of ? t("addOf", { what: of }) : t("add")}
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label={of ? t("addOf", { what: of }) : t("add")}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void add(files);
            }}
          />
        </>
      )}
      {open && <FullPhoto photo={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

/** A picture from this phone, or fetched from the server. */
function Picture({ photo, thumb = false, alt, className }: { photo: Shown; thumb?: boolean; alt: string; className?: string }) {
  const t = useTranslations("hive.photos");
  const { data } = useHive();
  const small = thumb && !photo.blob ? photo.thumb : undefined;
  const query = useQuery({
    queryKey: ["photo", data.group.id, photo.id, thumb],
    queryFn: () => fetchPhoto(data.group.id, photo.id, thumb),
    enabled: !photo.blob && !small,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
  const blob = photo.blob ?? query.data;
  // eslint-disable-next-line @next/next/no-img-element
  if (small) return <img src={small} alt={alt} className={className} />;
  if (!blob) {
    return (
      <span role="img" aria-label={alt} className={cn("flex items-center justify-center bg-muted p-1 text-center text-sm", className)}>
        {query.isError ? t("offline") : t("loading")}
      </span>
    );
  }
  return <BlobPicture blob={blob} alt={alt} className={className} />;
}

/** A picture held in memory. */
export function BlobPicture({ blob, alt, className }: { blob: Blob; alt: string; className?: string }) {
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(blob);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [blob],
  );
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={show} alt={alt} className={className} />;
}

function FullPhoto({ photo, onClose }: { photo: Shown; onClose: () => void }) {
  const t = useTranslations("hive.photos");
  const errors = useTranslations("hive.errors");
  const { data, store } = useHive();
  const dates = useDates(data.group.timezone);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[95dvh] overflow-y-auto">
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{dates.dateTime(photo.takenAt)}</DialogDescription>
        <Picture photo={photo} alt={t("title")} className="min-h-40 w-full rounded-[10px] object-contain" />
        {asking && <p>{t("deleteBody")}</p>}
        <button
          type="button"
          disabled={busy}
          className={action({ kind: asking ? "chosen" : "plain" })}
          onClick={() => {
            if (!asking) return setAsking(true);
            setBusy(true);
            store.deletePhoto(photo.id).then(onClose, () => {
              setBusy(false);
              toast.error(errors("generic"));
            });
          }}
        >
          {asking ? t("deleteConfirm") : t("delete")}
        </button>
      </DialogContent>
    </Dialog>
  );
}

/** How many photos were added to a record, for a list. */
export function PhotoCount({ id }: { id: string }) {
  const t = useTranslations("hive.photos");
  const { data, photos } = useHive();
  const ids = new Set([...(data.photos?.rows ?? []).filter((r) => r.target.id === id).map((r) => r.id), ...photos.filter((p) => p.target.id === id).map((p) => p.clientId)]);
  return data.photos && ids.size > 0 ? <span className="block text-[15px]">{t("count", { count: ids.size })}</span> : null;
}
