"use client";

/** What a new group does first: a site, a colony, then its first inspection. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { AppLink } from "@/components/app/navigation";
import { leave, useUnsaved } from "@/components/app/unsaved";
import { useActor, useErrorMessage } from "@/components/group/group-context";
import { browserTimezone } from "@/components/group/timezone-select";
import { action, Card, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { useTRPC } from "@/trpc/client";
import { SaveButton, TextField } from "./fields";
import { NewColonyForm } from "./new-colony";
import { useSaveChanges } from "./save";

export function FirstRunScreen() {
  const t = useTranslations("gear.first");
  const { data, save, busy, settle } = useSaveChanges();
  const [skipped, setSkipped] = useState<"none" | "site" | "colony">("none");
  const base = `/groups/${data.group.id}`;
  const sites = data.sites.filter((s) => !s.archivedAt);
  const colonies = data.hive.colonies.filter((c) => !c.endedAt);
  const allColonies = { href: base, label: t("allColonies") };

  if (colonies.length === 0 && skipped !== "colony") {
    if (sites.length === 0 && skipped === "none") {
      return (
        <Screen title={t("siteTitle")} eyebrow={t("step", { step: 1 })} detail={t("siteDetail")}>
          <SiteStep />
          <button type="button" className={action({ kind: "quiet" })} onClick={() => leave(() => setSkipped("site"))}>
            {t("skip")}
          </button>
        </Screen>
      );
    }
    return (
      <Screen key="colony" title={t("colonyTitle")} eyebrow={t("step", { step: 2 })} detail={t("colonyDetail")}>
        <NewColonyForm data={data} save={save} busy={busy} siteId={sites[0]?.id ?? null} onSaved={() => { settle(); window.scrollTo(0, 0); }} />
        <button type="button" className={action({ kind: "quiet" })} onClick={() => leave(() => { settle(); setSkipped("colony"); })}>
          {t("skip")}
        </button>
      </Screen>
    );
  }
  const placeless = sites.find((s) => s.lat === null);
  const colony = colonies.at(-1);
  if (!colony) {
    return (
      <Screen title={t("laterTitle")} link={allColonies} detail={t("laterDetail")}>
        <AppLink href={`${base}/colonies/new`} className={action()}>
          {t("addColony")}
        </AppLink>
      </Screen>
    );
  }
  return (
    <Screen key="done" title={t("readyTitle", { name: colony.name })} eyebrow={t("step", { step: 3 })} link={allColonies} detail={t("readyDetail")}>
      <AppLink href={`${base}/colonies/${colony.id}/inspect`} className={action()}>
        {t("inspect")}
      </AppLink>
      {placeless && (
        <Card title={t("placeTitle", { site: placeless.name })}>
          <p>{t("placeBody")}</p>
          <AppLink href={`${base}/sites/${placeless.id}`} className={action({ kind: "plain" })}>
            {t("place")}
          </AppLink>
        </Card>
      )}
      <Card title={t("tagsTitle")}>
        <p>{t("tagsBody")}</p>
        <AppLink href={`${base}/tags`} className={action({ kind: "plain" })}>
          {t("tags")}
        </AppLink>
      </Card>
      <AppLink href={`${base}/colonies/new`} className={action({ kind: "plain" })}>
        {t("another")}
      </AppLink>
    </Screen>
  );
}

/** Only what a colony needs from a site: its name. */
function SiteStep() {
  const t = useTranslations("gear.first");
  const { data, store } = useHive();
  const trpc = useTRPC();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const [name, setName] = useState("");
  const create = useMutation(
    trpc.sites.create.mutationOptions({
      onSuccess: () => store.sync(),
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );
  const busy = create.isPending || create.isSuccess;
  const saveSite = () =>
    create.mutateAsync({ groupId: data.group.id, actor: actor(), site: { name: name.trim(), timezone: browserTimezone(), lat: null, lon: null } }).then(
      () => true,
      () => false,
    );
  useUnsaved(Boolean(name.trim()) && !busy, saveSite);
  return (
    <>
      <Card>
        <TextField label={t("siteName")} placeholder={t("sitePlaceholder")} value={name} maxLength={60} onChange={setName} />
        <p className="text-sm text-muted-foreground">{t("siteLater")}</p>
      </Card>
      <SaveButton
        label={t("saveSite")}
        missing={name.trim() ? null : t("siteMissing")}
        busy={busy}
        onSave={() => void saveSite()}
      />
    </>
  );
}
