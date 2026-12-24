"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowRightIcon,
  ClipboardPasteIcon,
  NfcIcon,
  PlusIcon,
  RepeatIcon,
  ShieldCheckIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { AppLink, navigate } from "@/components/app/navigation";
import { useNow, useTranslations, useFormatter } from "next-intl";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { action, Card, LinkRow } from "@/components/hive/screen";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import {
  importLocalData,
  removeLocalGroup,
  renameLocalGroup,
  setStarred,
  sortLocalGroups,
  useHydrated,
  useLocalGroups,
  type LocalGroup,
} from "@/lib/client/local-groups";
import { parseJoinLink } from "@/lib/join-link";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";

/**
 * Home page. Returning visitors (groups remembered on this device) get their
 * groups and little else, so nobody mistakes the create button for "you need
 * to set up again". First-timers get the pitch and that button.
 */
export function HomeView() {
  const t = useTranslations("group.home");
  const hydrated = useHydrated();
  const groups = sortLocalGroups(useLocalGroups());
  const returning = hydrated && groups.length > 0;

  const features = (
    <section className="grid gap-3 sm:grid-cols-3">
      <Feature icon={<NfcIcon className="size-5" />} title={t("features.tapTitle")} body={t("features.tapBody")} />
      <Feature icon={<RepeatIcon className="size-5" />} title={t("features.fairTitle")} body={t("features.fairBody")} />
      <Feature
        icon={<ShieldCheckIcon className="size-5" />}
        title={t("features.privateTitle")}
        body={t("features.privateBody")}
      />
    </section>
  );

  if (returning) {
    return (
      <div className="flex flex-col gap-3.5">
        <GroupList groups={groups} />
        <InstallPrompt />
        <Card title={t("anotherGroupTitle")}>
          <p className="text-sm text-muted-foreground">{t("anotherGroupBody")}</p>
          <AppLink href="/groups/create" className={action({ kind: "plain" })}>
            <PlusIcon aria-hidden className="size-5" />
            {t("createAnother")}
          </AppLink>
          <JoinGroupForm />
        </Card>
        <PrivacyLink />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      <section className="flex flex-col gap-4 pt-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/wordmark.svg" alt="" className="w-full max-w-sm dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/wordmark-dark.svg" alt="" className="hidden w-full max-w-sm dark:block" />
        <p className="font-heading text-2xl font-semibold">{t("tagline")}</p>
        <p className="max-w-prose text-lg text-muted-foreground">{t("pitch")}</p>
        <AppLink href="/groups/create" className={action()}>
          <PlusIcon aria-hidden className="size-6" />
          {t("createGroup")}
        </AppLink>
        <JoinGroupForm />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-semibold">{t("yourGroups")}</h2>
        {!hydrated ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-22 rounded-2xl" />
            <Skeleton className="h-22 rounded-2xl" />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center">
            <p className="font-medium">{t("emptyTitle")}</p>
            <p className="max-w-sm text-sm text-muted-foreground">{t("emptyBody")}</p>
          </div>
        )}
      </section>

      <InstallPrompt />

      {features}
      <PrivacyLink />
    </div>
  );
}

function PrivacyLink() {
  const t = useTranslations("group.home");
  return (
    <AppLink href="/docs/privacy" className="flex min-h-12 items-center self-start text-sm underline">
      {t("privacy")}
    </AppLink>
  );
}

/**
 * Paste-a-link field. An installed iOS PWA has no address bar and can't
 * capture links (they open in Safari), so this is the only way in to an
 * existing group from a fresh home-screen install.
 */
function JoinGroupForm() {
  const t = useTranslations("group.home.join");
  const hydrated = useHydrated();
  const id = useId();
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  // Checked after hydration so the server render and first client render match.
  const canPaste = hydrated && typeof navigator.clipboard?.readText === "function";

  function join(text: string) {
    const link = parseJoinLink(text);
    if (!link) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (link.host && link.host !== window.location.host) toast(t("otherServer", { host: link.host }));
    // Transfer links (`?as=`) are read from window.location while the group
    // shell first renders; a full load guarantees it's already updated.
    if (link.transfer) window.location.assign(link.path);
    else navigate(link.path);
  }

  async function paste() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        toast(t("clipboardEmpty"));
        return;
      }
      setValue(text);
      join(text);
    } catch {
      // Denied, or the user dismissed iOS's Paste bubble.
      toast(t("pasteFailed"));
    }
  }

  return (
    <form
      className="max-w-md"
      onSubmit={(e) => {
        e.preventDefault();
        join(value);
      }}
    >
      <Field data-invalid={invalid || undefined}>
        <FieldLabel htmlFor={`${id}-link`}>{t("label")}</FieldLabel>
        <InputGroup className="h-11">
          <InputGroupInput
            id={`${id}-link`}
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder={t("placeholder")}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setInvalid(false);
            }}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-${invalid ? "error" : "hint"}`}
            className="text-base"
          />
          <InputGroupAddon align="inline-end">
            {canPaste && !value.trim() ? (
              <InputGroupButton size="sm" onClick={paste}>
                <ClipboardPasteIcon /> {t("paste")}
              </InputGroupButton>
            ) : (
              <InputGroupButton type="submit" size="sm" variant="default" disabled={!value.trim()}>
                {t("submit")} <ArrowRightIcon />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
        {invalid ? (
          <FieldError id={`${id}-error`}>{t("invalid")}</FieldError>
        ) : (
          <FieldDescription id={`${id}-hint`}>{t("hint")}</FieldDescription>
        )}
      </Field>
    </form>
  );
}

function Feature({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[14px] border bg-card p-4">
      <span className="inline-flex size-9 items-center justify-center rounded-xl bg-honey text-ink">{icon}</span>
      <h3 className="font-medium">{title}</h3>
      <p className="text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

function GroupList({ groups }: { groups: LocalGroup[] }) {
  const t = useTranslations("group.home");
  const tc = useTranslations("common.actions");
  const trpc = useTRPC();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const ids = groups.map((g) => g.id);
  const { data: server } = useQuery({
    ...trpc.groups.getMany.queryOptions({ groupIds: ids.slice(0, 100) }),
    enabled: ids.length > 0,
  });
  const byId = server ? new Map(server.map((g) => [g.id, g])) : null;

  // Keep locally cached names in sync with the server.
  useEffect(() => {
    for (const g of server ?? []) {
      const local = groups.find((x) => x.id === g.id);
      if (local && local.name !== g.name) renameLocalGroup(g.id, g.name);
    }
  }, [server, groups]);

  function remove(g: LocalGroup) {
    const backup = JSON.stringify({ version: 1, groups: [g] });
    removeLocalGroup(g.id);
    toast(t("removed", { name: g.name || t("unnamed") }), {
      action: { label: tc("undo"), onClick: () => importLocalData(backup, "merge") },
    });
  }

  return (
    <ul className="flex flex-col gap-2.5">
      {groups.map((g) => {
        const unavailable = byId !== null && !byId.has(g.id);
        const opened = g.lastOpened ? t("openedAgo", { when: format.relativeTime(g.lastOpened, now) }) : t("neverOpened");
        return (
          <li key={g.id} className={cn("flex items-center rounded-[14px] border bg-card pr-1 pl-4", unavailable && "opacity-60")}>
            <div className="min-w-0 flex-1">
              <LinkRow href={`/groups/${g.id}`} label={g.name || t("unnamed")} hint={unavailable ? t("unavailable") : opened} />
            </div>
            <button type="button" aria-label={g.starred ? t("unstar") : t("star")} aria-pressed={g.starred} onClick={() => setStarred(g.id, !g.starred)} className="flex size-12 flex-none items-center justify-center">
              <StarIcon aria-hidden className={cn("size-5", g.starred && "fill-honey")} />
            </button>
            <button type="button" aria-label={t("remove")} onClick={() => remove(g)} className="flex size-12 flex-none items-center justify-center text-muted-foreground">
              <XIcon aria-hidden className="size-5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
