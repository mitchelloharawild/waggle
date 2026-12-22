"use client";

import { useMutation } from "@tanstack/react-query";
import { Loader2Icon, PlusIcon, UploadIcon, XIcon } from "lucide-react";
import { navigate } from "@/components/app/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { enqueuePhotos } from "@/lib/client/photos";
import { getDeviceId, setIdentity, touchGroup, useHydrated } from "@/lib/client/local-groups";
import { useTRPC } from "@/trpc/client";
import { useErrorMessage } from "./group-context";
import { MEMBER_COLOURS } from "./member-avatar";
import { browserTimezone, TimezoneSelect } from "./timezone-select";

export function CreateGroupForm() {
  const t = useTranslations("group.create");
  const trpc = useTRPC();
  const errorMessage = useErrorMessage();
  const hydrated = useHydrated();
  const [name, setName] = useState("");
  const [me, setMe] = useState("");
  // null = the browser's timezone (only known after hydration).
  const [tzChoice, setTzChoice] = useState<string | null>(null);
  const timezone = tzChoice ?? (hydrated ? browserTimezone() : "UTC");
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const createGroup = useMutation(trpc.groups.create.mutationOptions());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(t("nameRequired"));
      return;
    }
    if (!me.trim()) {
      toast.error(t("yourNameRequired"));
      return;
    }
    setBusy(true);
    try {
      const deviceId = getDeviceId();
      const group = await createGroup.mutateAsync({
        name: name.trim(),
        timezone,
        members: [me, ...members]
          .map((m) => m.trim())
          .filter(Boolean)
          .map((m, i) => ({ name: m, colour: MEMBER_COLOURS[(i * 5) % MEMBER_COLOURS.length] })),
        actor: { deviceId },
      });
      setIdentity(group.id, group.members[0].id, group.name);
      toast.success(t("created"));
      navigate(`/groups/${group.id}/start`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  const setMember = (i: number, v: string) => setMembers((ms) => ms.map((m, j) => (j === i ? v : m)));

  return (
    <form onSubmit={submit} className="flex flex-col gap-6 pb-10">
      <p className="text-muted-foreground">{t("subtitle")}</p>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="name">{t("name")}</Label>
        <Input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("namePlaceholder")}
          maxLength={80}
          required
          autoFocus
          className="h-12 text-base"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="me">{t("yourName")}</Label>
        <Input
          id="me"
          value={me}
          onChange={(e) => setMe(e.target.value)}
          placeholder={t("yourNamePlaceholder")}
          maxLength={50}
          required
          className="h-12 text-base"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tz">{t("timezone")}</Label>
        <TimezoneSelect id="tz" value={timezone} onChange={setTzChoice} />
        <p className="text-xs text-muted-foreground">{t("timezoneHint")}</p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t("members")}</legend>
        <p className="-mt-1 text-xs text-muted-foreground">{t("membersHint")}</p>
        {members.map((m, i) => (
          <div key={i} className="flex gap-2">
            <Input
              value={m}
              onChange={(e) => setMember(i, e.target.value)}
              placeholder={t("memberPlaceholder")}
              aria-label={t("memberPlaceholder")}
              maxLength={50}
              className="h-12 text-base"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="size-12"
              aria-label={t("removeMember", { name: m || String(i + 1) })}
              onClick={() => setMembers((ms) => ms.filter((_, j) => j !== i))}
            >
              <XIcon />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-12 self-start"
          onClick={() => setMembers((ms) => [...ms, ""])}
          disabled={members.length >= 49}
        >
          <PlusIcon /> {t("addMember")}
        </Button>
      </fieldset>

      <Button type="submit" size="lg" className="h-12 rounded-full text-base" disabled={busy || !name.trim() || !me.trim()}>
        {busy && <Loader2Icon className="animate-spin" />}
        {busy ? t("creating") : t("submit")}
      </Button>

      <ImportGroup />
    </form>
  );
}

/** Create a group from a file made by Settings → Export group (possibly on another server). */
function ImportGroup() {
  const t = useTranslations("group.create");
  const te = useTranslations("group.errors");
  const trpc = useTRPC();
  const errorMessage = useErrorMessage();
  const file = useRef<HTMLInputElement>(null);
  const importGroup = useMutation(trpc.groups.import.mutationOptions());

  async function run(f: File) {
    let data: unknown;
    let pictures: string[] = [];
    try {
      data = JSON.parse(await f.text());
      const { photos } = (data ?? {}) as { photos?: { data?: string }[] };
      // The pictures follow one at a time, after the records.
      if (Array.isArray(photos)) {
        pictures = photos.map((p) => p.data ?? "");
        data = { ...(data as object), photos: photos.map((p) => ({ ...p, data: undefined })) };
      }
    } catch {
      toast.error(te("IMPORT_INVALID"));
      return;
    }
    try {
      const group = await importGroup.mutateAsync({ data, actor: { deviceId: getDeviceId() } });
      touchGroup({ id: group.id, name: group.name });
      const sent = (data as { photos?: { takenAt: string }[] }).photos ?? [];
      const queue = group.photoTargets.flatMap((target, i) => {
        try {
          const bytes = Uint8Array.from(atob(pictures[i]), (c) => c.charCodeAt(0));
          return target && bytes.length ? [{ target, takenAt: sent[i].takenAt, blob: new Blob([bytes], { type: "image/webp" }) }] : [];
        } catch {
          return [];
        }
      });
      if (queue.length < pictures.length) toast.warning(t("importPhotosLeftOut", { count: pictures.length - queue.length }));
      if (queue.length > 0) await enqueuePhotos(group.id, queue).catch(() => toast.error(t("importPhotosFailed")));
      toast.success(t("imported"));
      if (group.reissuedTags > 0) toast.warning(t("importedReissued", { count: group.reissuedTags }));
      navigate(`/groups/${group.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col items-start gap-2 rounded-2xl border border-dashed p-4">
      <p className="text-sm font-medium">{t("importTitle")}</p>
      <p className="text-xs text-muted-foreground">{t("importHint")}</p>
      <Button
        type="button"
        variant="outline"
        className="h-10"
        disabled={importGroup.isPending || importGroup.isSuccess}
        onClick={() => file.current?.click()}
      >
        {importGroup.isPending ? <Loader2Icon className="animate-spin" /> : <UploadIcon />}
        {importGroup.isPending ? t("importing") : t("importButton")}
      </Button>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void run(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
