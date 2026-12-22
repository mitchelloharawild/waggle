"use client";

/** What still needs reception or a decision, linking to the list. Nothing when there is nothing to tell. */
import { useNow, useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { useHive } from "@/lib/client/hive-store";
import { draftOf } from "@/lib/client/photos";
import { currentNotices } from "@/lib/hive/notices";
import { cn } from "@/lib/utils";
import { abandonedDrafts } from "./open-drafts";

export function WaitingNotice() {
  const t = useTranslations("tags.notice");
  const { data, waiting, refused, photos, drafts } = useHive();
  const pictures = data.photos ? photos.filter((p) => !p.sentAt && !drafts.some((d) => draftOf(d) === p.target.id)) : [];
  const abandoned = abandonedDrafts(data, drafts).length;
  const stuck = pictures.filter((p) => p.refused).length;
  const moved = currentNotices(data.notices, useNow({ updateInterval: 60_000 })).length;
  if (waiting.length + refused.length + moved + pictures.length + abandoned === 0) return null;
  const problem = refused.length + stuck > 0;
  return (
    <AppLink
      href={`/groups/${data.group.id}/waiting`}
      className={cn("flex min-h-14 items-center justify-between gap-3 rounded-[14px] border px-4 py-3 no-underline", problem ? "border-problem bg-problem-soft" : "bg-card")}
    >
      <span className="flex flex-col">
        {refused.length > 0 && <strong className="text-problem">{t("refused", { count: refused.length })}</strong>}
        {waiting.length > 0 && <span>{t("waiting", { count: waiting.length })}</span>}
        {stuck > 0 && <strong className="text-problem">{t("photosRefused", { count: stuck })}</strong>}
        {pictures.length > stuck && <span>{t("photosWaiting", { count: pictures.length - stuck })}</span>}
        {abandoned > 0 && <span>{t("abandoned", { count: abandoned })}</span>}
        {moved > 0 && <span>{t("moved", { count: moved })}</span>}
      </span>
      <span className="flex-none font-bold underline">{t("show")}</span>
    </AppLink>
  );
}
