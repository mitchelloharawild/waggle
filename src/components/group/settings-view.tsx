"use client";

import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import {
  BellIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FileJsonIcon,
  KeyRoundIcon,
  Loader2Icon,
  LockIcon,
  Share2Icon,
  SmartphoneIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { AppLink, navigate } from "@/components/app/navigation";
import { useUnsaved } from "@/components/app/unsaved";
import { useTranslations } from "next-intl";
import { Suspense, use, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { PushToggle } from "@/components/pwa/push-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, LinkRow } from "@/components/hive/screen";
import { HiveContext } from "@/lib/client/hive-store";
import { useHive } from "@/lib/client/hive-store";
import { exportLocalData, importLocalData, removeLocalGroup, useHydrated } from "@/lib/client/local-groups";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { errorReason, useActor, useErrorMessage, useGroup } from "./group-context";
import { useGroupIdentity } from "./group-shell";
import { MemberAvatar } from "./member-avatar";
import { QrCode } from "./qr-code";
import { TimezoneSelect } from "./timezone-select";

function Section({
  title,
  hint,
  icon,
  children,
  className,
}: {
  title: string;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-4 rounded-2xl border bg-card p-4", className)}>
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 font-heading text-base font-semibold">
          {icon}
          {title}
        </h2>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The way to every group setting, by what it is about. */
export function SettingsView() {
  const t = useTranslations("group.settings");
  const { me } = useGroupIdentity();
  const { data } = useHive();
  const root = `/groups/${data.group.id}`;
  const archived = data.sites.filter((s) => s.archivedAt);
  const groups = [
    {
      title: t("people"),
      rows: [
        { href: `${root}/members`, label: t("members"), hint: me ? t("youAre", { name: me.name }) : undefined },
        { href: `${root}/settings/share`, label: t("share"), hint: t("shareRow") },
        { href: `${root}/activity`, label: t("activity"), hint: t("activityRow") },
      ],
    },
    {
      title: t("inspections"),
      rows: [
        { href: `${root}/questions`, label: t("questions"), hint: t("questionsRow") },
        { href: `${root}/settings/notifications`, label: t("notifications"), hint: t("notificationsRow") },
      ],
    },
    {
      title: t("general"),
      rows: [
        { href: `${root}/settings/group`, label: t("details"), hint: t("detailsRow") },
        { href: `${root}/settings/access`, label: t("access"), hint: t("accessRow") },
        { href: `${root}/integrations`, label: t("integrations"), hint: t("integrationsRow") },
        { href: `${root}/settings/data`, label: t("data") },
      ],
    },
    {
      title: t("localData"),
      rows: [{ href: `${root}/settings/device`, label: t("device"), hint: t("deviceRow") }],
    },
    ...(archived.length > 0 ? [{ title: t("archivedSites"), rows: archived.map((s) => ({ href: `${root}/sites/${s.id}`, label: s.name })) }] : []),
  ];
  return (
    <div className="flex flex-col gap-3.5">
      {groups.map((group) => (
        <Card key={group.title} title={group.title} className="gap-1 pb-1">
          <ul className="flex flex-col divide-y">
            {group.rows.map((row) => (
              <li key={row.href}>
                <LinkRow {...row} />
              </li>
            ))}
          </ul>
        </Card>
      ))}
      <Card className="py-1">
        <LinkRow href="/docs/privacy" label={t("privacy")} />
      </Card>
    </div>
  );
}

/** The settings PIN once unlocked, kept only in memory for this page. */
function usePin() {
  const group = useGroup();
  const [pin, setPin] = useState<string | null>(null);
  return { pin, setPin, locked: group.hasSettingsPin && pin === null, onPinRejected: () => setPin(null) };
}

/** Save changes to the group, and say how it went. Resolves to whether it worked. */
function useSaveGroup(pin: string | null, onPinRejected: () => void) {
  const t = useTranslations("group.settings");
  const trpc = useTRPC();
  const { store } = useHive();
  const group = useGroup();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const update = useMutation(trpc.groups.update.mutationOptions());
  type Patch = Parameters<typeof update.mutateAsync>[0]["patch"];
  async function save(patch: Patch): Promise<boolean> {
    try {
      await update.mutateAsync({ groupId: group.id, pin, actor: actor(), patch });
      await store.refresh();
      toast.success(t("saved"));
      return true;
    } catch (err) {
      const reason = errorReason(err);
      if (reason === "PIN_INVALID" || reason === "PIN_REQUIRED") onPinRejected();
      toast.error(errorMessage(err));
      return false;
    }
  }
  return { save, saving: update.isPending };
}

export function GroupSettings() {
  const group = useGroup();
  const { pin, setPin, locked, onPinRejected } = usePin();
  return (
    <div className="flex flex-col gap-4">
      {locked && <UnlockCard onUnlock={setPin} />}
      <GeneralSettings key={`${group.name}|${group.timezone}|${group.contactPhone}|${group.registration}`} pin={pin} locked={locked} onPinRejected={onPinRejected} />
    </div>
  );
}

/** Who can get in, and who can change the settings. */
export function AccessSettings() {
  const group = useGroup();
  const { pin, setPin, locked, onPinRejected } = usePin();
  return (
    <div className="flex flex-col gap-4">
      {locked && <UnlockCard onUnlock={setPin} />}
      <TagSettings key={`${group.joinFromTag}`} pin={pin} locked={locked} onPinRejected={onPinRejected} />
      <PinSettings pin={pin} locked={locked} onPinChange={setPin} />
    </div>
  );
}

export function DataSettings() {
  const { pin, setPin, locked, onPinRejected } = usePin();
  return (
    <div className="flex flex-col gap-4">
      {locked && <UnlockCard onUnlock={setPin} />}
      <ExportGroup pin={pin} locked={locked} onPinRejected={onPinRejected} />
      <Suspense fallback={null}>
        <DeleteGroup pin={pin} locked={locked} />
      </Suspense>
    </div>
  );
}

export function DeviceSettings() {
  return (
    <div className="flex flex-col gap-4">
      <TransferSettings />
      <LocalDataSettings />
    </div>
  );
}

function UnlockCard({ onUnlock }: { onUnlock: (pin: string) => void }) {
  const t = useTranslations("group.settings");
  const trpc = useTRPC();
  const group = useGroup();
  const errorMessage = useErrorMessage();
  const [value, setValue] = useState("");
  const verify = useMutation(trpc.groups.verifyPin.mutationOptions());
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await verify.mutateAsync({ groupId: group.id, pin: value });
      onUnlock(value);
    } catch (err) {
      toast.error(errorMessage(err));
      setValue("");
    }
  }
  return (
    <Section title={t("locked")} hint={t("lockedHint")} icon={<LockIcon className="size-4" />} className="border-primary/40">
      <form onSubmit={submit} className="flex gap-2">
        <Input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d*"
          maxLength={8}
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
          placeholder={t("pin")}
          aria-label={t("pin")}
          className="h-11 text-center text-lg tracking-[0.4em]"
        />
        <Button type="submit" size="lg" className="h-11" disabled={value.length < 4 || verify.isPending}>
          {verify.isPending && <Loader2Icon className="animate-spin" />}
          {t("unlock")}
        </Button>
      </form>
    </Section>
  );
}

function GeneralSettings({
  pin,
  locked,
  onPinRejected,
}: {
  pin: string | null;
  locked: boolean;
  onPinRejected: () => void;
}) {
  const t = useTranslations("group.settings");
  const group = useGroup();
  const { save, saving } = useSaveGroup(pin, onPinRejected);
  const [f, setF] = useState({
    name: group.name,
    timezone: group.timezone,
    contactPhone: group.contactPhone ?? "",
    registration: group.registration ?? "",
  });
  const dirty =
    f.name.trim() !== group.name ||
    f.timezone !== group.timezone ||
    f.contactPhone.trim() !== (group.contactPhone ?? "") ||
    f.registration.trim() !== (group.registration ?? "");

  const store = () => save({ name: f.name.trim(), timezone: f.timezone, contactPhone: f.contactPhone, registration: f.registration });
  useUnsaved(dirty && !saving, !locked && f.name.trim() ? store : null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void store();
  }

  return (
    <form onSubmit={submit} className="contents">
      <fieldset disabled={locked} className="contents">
        <Section title={t("general")}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="group-name">{t("name")}</Label>
            <Input
              id="group-name"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              maxLength={80}
              required
              className="h-10"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="group-tz">{t("timezone")}</Label>
            <TimezoneSelect id="group-tz" value={f.timezone} onChange={(timezone) => setF({ ...f, timezone })} disabled={locked} />
          </div>
        </Section>
        <Section title={t("labelsSection")}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="group-phone">{t("contactPhone")}</Label>
            <Input
              id="group-phone"
              type="tel"
              value={f.contactPhone}
              onChange={(e) => setF({ ...f, contactPhone: e.target.value })}
              maxLength={20}
              aria-describedby="group-phone-hint"
              className="h-10"
            />
            <p id="group-phone-hint" className="text-xs text-muted-foreground">
              {t("contactPhoneHint")}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="group-registration">{t("registration")}</Label>
            <Input
              id="group-registration"
              value={f.registration}
              onChange={(e) => setF({ ...f, registration: e.target.value })}
              maxLength={20}
              aria-describedby="group-registration-hint"
              className="h-10"
            />
            <p id="group-registration-hint" className="text-xs text-muted-foreground">
              {t("labelsHint")}
            </p>
          </div>
          <Button type="submit" size="lg" className="h-11" disabled={locked || !dirty || saving}>
            {saving && <Loader2Icon className="animate-spin" />}
            {t("save")}
          </Button>
        </Section>
      </fieldset>
    </form>
  );
}

function TagSettings({
  pin,
  locked,
  onPinRejected,
}: {
  pin: string | null;
  locked: boolean;
  onPinRejected: () => void;
}) {
  const t = useTranslations("group.settings");
  const group = useGroup();
  const { save, saving } = useSaveGroup(pin, onPinRejected);
  const [joinFromTag, setJoinFromTag] = useState(group.joinFromTag);
  const dirty = joinFromTag !== group.joinFromTag;
  const store = () => save({ joinFromTag });
  useUnsaved(dirty && !saving, locked ? null : store);
  return (
    <Section title={t("tagsSection")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void store();
        }}
        className="flex flex-col gap-4"
      >
        <label className="flex items-start justify-between gap-4">
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{t("joinFromTag")}</span>
            <span className="text-xs text-muted-foreground">{t("joinFromTagHint")}</span>
          </span>
          <Switch checked={joinFromTag} onCheckedChange={setJoinFromTag} disabled={locked} />
        </label>
        <Button type="submit" size="lg" className="h-11" disabled={locked || !dirty || saving}>
          {saving && <Loader2Icon className="animate-spin" />}
          {t("save")}
        </Button>
      </form>
    </Section>
  );
}

function PinSettings({
  pin,
  locked,
  onPinChange,
}: {
  pin: string | null;
  locked: boolean;
  onPinChange: (pin: string | null) => void;
}) {
  const t = useTranslations("group.settings");
  const trpc = useTRPC();
  const { store } = useHive();
  const group = useGroup();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const setPinM = useMutation(trpc.groups.setPin.mutationOptions());
  const mismatch = confirm.length > 0 && next !== confirm;
  const validNew = /^\d{4,8}$/.test(next) && next === confirm;

  async function save(newPin: string | null): Promise<boolean> {
    try {
      await setPinM.mutateAsync({ groupId: group.id, currentPin: pin, newPin, actor: actor() });
      await store.refresh();
      onPinChange(newPin);
      setNext("");
      setConfirm("");
      toast.success(newPin ? t("pinSaved") : t("pinCleared"));
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    }
  }
  useUnsaved(Boolean(next || confirm) && !setPinM.isPending, !locked && validNew ? () => save(next) : null);

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 8);

  return (
    <Section
      title={t("pinSection")}
      hint={
        <>
          {t("pinHint")} <strong className="font-medium">{group.hasSettingsPin ? t("pinIsSet") : t("pinNotSet")}</strong>
        </>
      }
      icon={<KeyRoundIcon className="size-4" />}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (validNew) void save(next);
        }}
        className="flex flex-col gap-3"
      >
        <fieldset disabled={locked} className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-pin">{t("newPin")}</Label>
            <Input
              id="new-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(digits(e.target.value))}
              className="h-10 tracking-widest"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="confirm-pin">{t("confirmPin")}</Label>
            <Input
              id="confirm-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(digits(e.target.value))}
              aria-invalid={mismatch}
              className="h-10 tracking-widest"
            />
          </div>
        </fieldset>
        {mismatch && <p className="text-sm text-destructive">{t("pinMismatch")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={locked || !validNew || setPinM.isPending}>
            {setPinM.isPending && <Loader2Icon className="animate-spin" />}
            {group.hasSettingsPin ? t("changePin") : t("setPin")}
          </Button>
          {group.hasSettingsPin && (
            <Button type="button" variant="outline" disabled={locked || setPinM.isPending} onClick={() => save(null)}>
              {t("clearPin")}
            </Button>
          )}
        </div>
      </form>
    </Section>
  );
}

export function NotificationSettings() {
  const t = useTranslations("group.settings");
  const group = useGroup();
  const { me } = useGroupIdentity();
  return (
    <Section title={t("notifications")} hint={t("notificationsHint")} icon={<BellIcon className="size-4" />}>
      <PushToggle groupId={group.id} memberId={me?.id ?? null} />
      <InstallPrompt />
    </Section>
  );
}

function useGroupUrl() {
  const group = useGroup();
  const hydrated = useHydrated();
  return hydrated ? `${window.location.origin}/groups/${group.id}` : "";
}

export function ShareSettings() {
  const t = useTranslations("group.settings");
  const group = useGroup();
  const url = useGroupUrl();
  const canShare = url !== "" && typeof navigator.share === "function";
  return (
    <Section title={t("share")} hint={t("shareHint")} icon={<Share2Icon className="size-4" />}>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        {url && <QrCode value={url} label={t("share")} />}
        <div className="flex w-full min-w-0 flex-1 flex-col gap-2">
          <Input readOnly value={url} onFocus={(e) => e.target.select()} className="h-10 font-mono text-xs" />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={async () => (await copy(url)) && toast.success(t("linkCopied"))}
              disabled={!url}
            >
              <CopyIcon /> {t("copyLink")}
            </Button>
            {canShare && (
              <Button
                type="button"
                variant="outline"
                onClick={() => navigator.share({ title: group.name, url }).catch(() => {})}
              >
                <Share2Icon /> {t("shareNative")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Section>
  );
}

function TransferSettings() {
  const t = useTranslations("group.settings");
  const group = useGroup();
  const url = useGroupUrl();
  const { me } = useGroupIdentity();
  const [chosen, setChosen] = useState<string | null>(null);
  const memberId = chosen ?? me?.id ?? null;
  const member = group.members.find((m) => m.id === memberId);
  const active = group.members.filter((m) => !m.archivedAt);
  const link = url && memberId ? `${url}?as=${encodeURIComponent(memberId)}` : "";
  return (
    <Section
      title={t("transfer")}
      hint={member ? t("transferHint", { name: member.name }) : t("transferNoIdentity")}
      icon={<SmartphoneIcon className="size-4" />}
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm text-muted-foreground">{t("transferAs")}</span>
        <Select value={memberId ?? undefined} onValueChange={setChosen}>
          <SelectTrigger className="h-10 flex-1">
            <SelectValue placeholder="—" />
          </SelectTrigger>
          <SelectContent>
            {active.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <MemberAvatar member={m} size="xs" /> {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {link && (
        <div className="flex flex-col items-center gap-2">
          <QrCode value={link} label={t("transfer")} className="w-56" />
          <Button type="button" variant="ghost" size="sm" onClick={async () => (await copy(link)) && toast.success(t("linkCopied"))}>
            <CopyIcon /> {t("copyLink")}
          </Button>
        </div>
      )}
    </Section>
  );
}

/** Save `text` as a file download. */
function downloadFile(text: string, filename: string) {
  const blob = new Blob([text], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function ExportGroup({
  pin,
  locked,
  onPinRejected,
}: {
  pin: string | null;
  locked: boolean;
  onPinRejected: () => void;
}) {
  const t = useTranslations("group.settings");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const exportM = useMutation(trpc.groups.export.mutationOptions());
  const hasPhotos = (use(HiveContext)?.data.photos?.rows.length ?? 0) > 0;
  const [photos, setPhotos] = useState(false);

  async function download() {
    try {
      const doc = await exportM.mutateAsync({ groupId: group.id, pin, actor: actor(), photos: hasPhotos && photos });
      const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group";
      downloadFile(JSON.stringify(doc, null, 2), `beekeep-${slug}-${new Date().toISOString().slice(0, 10)}.json`);
      toast.success(t("exportGroupDone"));
    } catch (err) {
      const reason = errorReason(err);
      if (reason === "PIN_INVALID" || reason === "PIN_REQUIRED") onPinRejected();
      toast.error(errorMessage(err));
    }
  }

  return (
    <Section title={t("exportGroup")} hint={t("exportGroupHint")} icon={<FileJsonIcon className="size-4" />}>
      {hasPhotos && (
        <label className="flex min-h-12 items-center gap-3 text-sm">
          <input type="checkbox" className="size-6" checked={photos} onChange={(e) => setPhotos(e.target.checked)} />
          {t("exportPhotos")}
        </label>
      )}
      <Button type="button" variant="outline" className="self-start" disabled={locked || exportM.isPending} onClick={download}>
        {exportM.isPending ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
        {t("exportGroupButton")}
      </Button>
      <AppLink href="/groups/create" className="flex min-h-12 items-center justify-between gap-3 border-t pt-2 text-sm">
        <span>
          <span className="block font-medium">{t("importLink")}</span>
          <span className="text-muted-foreground">{t("importLinkHint")}</span>
        </span>
        <ChevronRightIcon aria-hidden className="size-5 flex-none text-muted-foreground" />
      </AppLink>
    </Section>
  );
}

function LocalDataSettings() {
  const t = useTranslations("group.settings");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const file = useRef<HTMLInputElement>(null);

  function download() {
    downloadFile(exportLocalData(), `beekeep-${new Date().toISOString().slice(0, 10)}.json`);
  }

  function doImport(json: string) {
    try {
      const n = importLocalData(json, mode);
      setText("");
      toast.success(t("imported", { count: n }));
    } catch {
      toast.error(t("importInvalid"));
    }
  }

  return (
    <Section title={t("localData")} hint={t("localDataHint")} icon={<DownloadIcon className="size-4" />}>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={download}>
          <DownloadIcon /> {t("download")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={async () => (await copy(exportLocalData())) && toast.success(t("exportCopied"))}
        >
          <CopyIcon /> {t("export")}
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="import-data">{t("import")}</Label>
        <Textarea
          id="import-data"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("importPlaceholder")}
          className="min-h-20 font-mono text-xs"
          spellCheck={false}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Select value={mode} onValueChange={(v) => setMode(v as "merge" | "replace")}>
            <SelectTrigger className="h-9 w-auto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="merge">{t("importMerge")}</SelectItem>
              <SelectItem value="replace">{t("importReplace")}</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" onClick={() => doImport(text)} disabled={!text.trim()}>
            <UploadIcon /> {t("import")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => file.current?.click()}>
            {t("importFile")}
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) doImport(await f.text());
              e.target.value = "";
            }}
          />
        </div>
      </div>
    </Section>
  );
}

function DeleteGroup({ pin, locked }: { pin: string | null; locked: boolean }) {
  const t = useTranslations("group.settings");
  const tc = useTranslations("common.actions");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const { data: config } = useSuspenseQuery(trpc.groups.config.queryOptions());
  const del = useMutation(trpc.groups.delete.mutationOptions());
  if (!config.enableGroupDeletion) return null;

  async function confirm() {
    try {
      await del.mutateAsync({ groupId: group.id, pin, actor: actor() });
      removeLocalGroup(group.id);
      toast.success(t("deleted"));
      navigate("/");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Section title={t("danger")} hint={t("deleteHint")} className="border-destructive/40">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" disabled={locked || del.isPending} className="self-start">
            <Trash2Icon /> {t("delete")}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirmTitle", { name: group.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteConfirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirm}>
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
