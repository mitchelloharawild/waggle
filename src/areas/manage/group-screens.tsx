"use client";

/** Group administration, each in the shared screen frame. */
import { useTranslations } from "next-intl";
import { Suspense, useEffect } from "react";
import { ActivityView } from "@/components/group/activity-view";
import { CreateGroupForm } from "@/components/group/create-group-form";
import { useGroupId } from "@/components/group/group-context";
import { HomeView } from "@/components/group/home-view";
import { MembersView } from "@/components/group/members-view";
import { SettingsView } from "@/components/group/settings-view";
import { Screen } from "@/components/hive/screen";
import { hiveStore } from "@/lib/client/hive-store";
import { useLocalGroups } from "@/lib/client/local-groups";
import { IntegrationsView } from "@/components/integrations/integrations-view";

/** Makes the smaller standard buttons and fields big enough for gloves. */
const roomy = "flex flex-col [&_[data-slot=button]]:min-h-12 [&_[data-slot=button]]:min-w-12 [&_[data-slot=input]]:min-h-12 [&_[data-slot=select-trigger]]:min-h-12 [&_select]:min-h-12 [&_summary]:min-h-12 [&_summary]:py-3";

function GroupPage({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTranslations("manage");
  return (
    <Screen title={title} link={{ href: `/groups/${useGroupId()}`, label: t("allColonies") }}>
      <div className={roomy}>
        <Suspense fallback={<p>{t("loading")}</p>}>{children}</Suspense>
      </div>
    </Screen>
  );
}

export function HomeScreen() {
  const t = useTranslations("group.home");
  const groups = useLocalGroups();
  const returning = groups.length > 0;
  const known = groups.map((g) => g.id).join(",");
  // Renew the copy of every group while there is reception, not only of the one opened next.
  useEffect(() => {
    for (const id of known.split(",").filter(Boolean)) void hiveStore(id).refresh().catch(() => {});
  }, [known]);
  return (
    <Screen title={t(returning ? "yourGroups" : "title")} eyebrow={!returning && t("eyebrow")} link={{ href: "/docs", label: t("docs") }}>
      <div className={roomy}>
        <HomeView />
      </div>
    </Screen>
  );
}

export function CreateGroupScreen() {
  const t = useTranslations("group.create");
  return (
    <Screen title={t("title")} link={{ href: "/", label: t("back") }}>
      <div className={roomy}>
        <CreateGroupForm />
      </div>
    </Screen>
  );
}

export function ActivityScreen() {
  const t = useTranslations("group.activity");
  return (
    <GroupPage title={t("title")}>
      <ActivityView />
    </GroupPage>
  );
}

export function MembersScreen() {
  const t = useTranslations("group.members");
  return (
    <GroupPage title={t("title")}>
      <MembersView />
    </GroupPage>
  );
}

export function SettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("title")}>
      <SettingsView />
    </GroupPage>
  );
}

export function IntegrationsScreen() {
  const t = useTranslations("integrations");
  return (
    <GroupPage title={t("title")}>
      <IntegrationsView />
    </GroupPage>
  );
}
