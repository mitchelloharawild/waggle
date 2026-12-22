"use client";

/** Group administration, each in the shared screen frame. */
import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { ActivityView } from "@/components/group/activity-view";
import { CreateGroupForm } from "@/components/group/create-group-form";
import { useGroupId } from "@/components/group/group-context";
import { HomeView } from "@/components/group/home-view";
import { MembersView } from "@/components/group/members-view";
import { SettingsView } from "@/components/group/settings-view";
import { Screen } from "@/components/hive/screen";
import { IntegrationsView } from "@/components/integrations/integrations-view";

function GroupPage({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTranslations("manage");
  return (
    <Screen title={title} link={{ href: `/groups/${useGroupId()}`, label: t("allColonies") }}>
      <Suspense fallback={<p>{t("loading")}</p>}>{children}</Suspense>
    </Screen>
  );
}

export function HomeScreen() {
  const t = useTranslations("group.home");
  return (
    <Screen title={t("yourGroups")} link={{ href: "/docs", label: t("docs") }}>
      <HomeView />
    </Screen>
  );
}

export function CreateGroupScreen() {
  const t = useTranslations("group.create");
  return (
    <Screen title={t("title")} link={{ href: "/", label: t("back") }}>
      <CreateGroupForm />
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
