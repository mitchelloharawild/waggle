"use client";

/** Every tag of the group: write it to an NFC chip, print it again, replace or remove it. */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useAssetName } from "@/areas/inspect/text";
import { AppLink, navigate } from "@/components/app/navigation";
import { useActor, useErrorMessage } from "@/components/group/group-context";
import { action, Card, Screen } from "@/components/hive/screen";
import { Input } from "@/components/ui/input";
import { NfcWriteDialog } from "@/components/tag/nfc-write-dialog";
import { useHive } from "@/lib/client/hive-store";
import { useTRPC } from "@/trpc/client";
import { ConfirmButton } from "./confirm-button";
import { activeTags, untagged, type TaggedPart } from "./parts";
import { PinField } from "./pin-field";
import { usePlace } from "./place";
import { WaitingNotice } from "./waiting-notice";

export function TagsScreen() {
  const t = useTranslations("tags.list");
  const { data, online } = useHive();
  const base = `/groups/${data.group.id}`;
  const [pin, setPin] = useState("");
  const tags = activeTags(data.hive);
  const missing = untagged(data.hive).length;
  const name = useAssetName();
  const [wanted, setWanted] = useState("");
  const words = wanted.trim().toLocaleLowerCase();
  const found = tags.filter(({ asset }) => !words || (asset && name(asset).toLocaleLowerCase().includes(words)));
  return (
    <Screen title={t("title")} detail={t("summary", { count: tags.length, missing })} link={{ href: `${base}/assets`, label: t("all") }}>
      {tags.length > 0 && (
        <Input type="search" aria-label={t("find")} placeholder={t("find")} autoComplete="off" value={wanted} onChange={(e) => setWanted(e.target.value)} className="min-h-[52px] rounded-[14px] bg-card px-4 text-base" />
      )}
      {!words && (
        <>
          <AppLink href={`${base}/tags/print`} className={action()}>
            {t("print")}
          </AppLink>
          <AppLink href={`${base}/scan`} className={action({ kind: "plain" })}>
            {t("scan")}
          </AppLink>
        </>
      )}
      <WaitingNotice />
      {!online && <p>{t("offline")}</p>}
      <PinField value={pin} onChange={setPin} />
      {tags.length === 0 ? (
        <p>{t("none")}</p>
      ) : (
        <Card title={t("tags")}>
          <ul className="flex flex-col divide-y">
            {found.map((tagged) => (
              <TagRow key={tagged.tag.id} tagged={tagged} pin={pin} />
            ))}
          </ul>
          {found.length === 0 && <p>{t("noMatch")}</p>}
        </Card>
      )}
    </Screen>
  );
}

function TagRow({ tagged: { tag, asset }, pin }: { tagged: TaggedPart; pin: string }) {
  const t = useTranslations("tags.list");
  const { data, online, store } = useHive();
  const trpc = useTRPC();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const name = useAssetName();
  const place = usePlace();
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const groupId = data.group.id;
  const list = useQuery({ ...trpc.tags.list.queryOptions({ groupId }), enabled: open && online });
  const url = list.data?.find((x) => x.id === tag.id)?.url;
  const options = { onError: (e: unknown) => void toast.error(errorMessage(e)) };
  const rotate = useMutation(trpc.tags.rotate.mutationOptions(options));
  const revoke = useMutation(trpc.tags.revoke.mutationOptions(options));
  const update = useMutation(trpc.tags.update.mutationOptions(options));
  const input = () => ({ groupId, tagId: tag.id, actor: actor(), pin: pin || null });
  const title = asset ? name(asset) : t("blank");
  const busy = !online || rotate.isPending || revoke.isPending;
  const id = `tag-${tag.id}`;
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center justify-between gap-3 text-left">
        <span>
          <strong>{title}</strong>
          {asset && <span className="block text-sm text-muted-foreground">{place(asset)}</span>}
        </span>
        <span className="flex items-center gap-3 text-sm">
          {t("made", { qr: String(tag.qr), nfc: String(tag.nfc) })}
          <span aria-hidden className="text-[26px] leading-none">
            {open ? "−" : "+"}
          </span>
        </span>
      </button>
      <div id={id} hidden={!open} className="pb-3">
        {open && (
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" disabled={busy || !url} className={action({ kind: "plain" })} onClick={() => setWriting(true)}>
              {t("write")}
            </button>
            <AppLink href={`/groups/${groupId}/tags/print?tags=${tag.id}`} className={action({ kind: "plain" })}>
              {t("printOne")}
            </AppLink>
            <ConfirmButton
              label={t("replace")}
              title={t("replaceTitle", { part: title })}
              body={t("replaceBody")}
              keep={t("keep")}
              disabled={busy}
              onConfirm={() =>
                rotate.mutate(input(), {
                  onSuccess: async (fresh) => {
                    await store.refresh();
                    navigate(`/groups/${groupId}/tags/print?tags=${fresh.id}`);
                  },
                })
              }
            />
            <ConfirmButton
              label={t("remove")}
              title={t("removeTitle", { part: title })}
              body={t("removeBody")}
              keep={t("keep")}
              disabled={busy}
              onConfirm={() => revoke.mutate(input(), { onSuccess: () => store.refresh() })}
            />
          </div>
        )}
      </div>
      {url && (
        <NfcWriteDialog
          url={url}
          open={writing}
          onOpenChange={setWriting}
          onWritten={() => update.mutate({ groupId, tagId: tag.id, actor: actor(), patch: { nfc: true } }, { onSuccess: () => store.refresh() })}
        />
      )}
    </li>
  );
}
