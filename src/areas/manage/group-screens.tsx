"use client";

/** Group administration, each in the shared screen frame. */
import { useTranslations } from "next-intl";
import { Suspense, useEffect } from "react";
import { ActivityView } from "@/components/group/activity-view";
import { CreateGroupForm } from "@/components/group/create-group-form";
import { useGroupId } from "@/components/group/group-context";
import { HomeView } from "@/components/group/home-view";
import { MembersView } from "@/components/group/members-view";
import { AccessSettings, DataSettings, DeviceSettings, GroupSettings, NotificationSettings, SettingsView, ShareSettings } from "@/components/group/settings-view";
import { Screen } from "@/components/hive/screen";
import { hiveStore } from "@/lib/client/hive-store";
import { useLocalGroups } from "@/lib/client/local-groups";
import { IntegrationsView } from "@/components/integrations/integrations-view";

/** Makes the smaller standard buttons and fields big enough for gloves. */
const roomy = "flex flex-col [&_[data-slot=button]]:min-h-12 [&_[data-slot=button]]:min-w-12 [&_[data-slot=input]]:min-h-12 [&_[data-slot=select-trigger]]:min-h-12 [&_select]:min-h-12 [&_summary]:min-h-12 [&_summary]:py-3";

function GroupPage({ title, home = false, children }: { title: string; /** Leads back to the colonies, not to Settings. */ home?: boolean; children: React.ReactNode }) {
  const t = useTranslations("manage");
  const root = `/groups/${useGroupId()}`;
  return (
    <Screen title={title} link={home ? { href: root, label: t("allColonies") } : { href: `${root}/settings`, label: t("home.settings") }}>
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
    <Screen title={t(returning ? "yourGroups" : "title")} eyebrow={!returning && t("eyebrow")} side={{ href: "/docs", label: t("docs") }}>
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
    <GroupPage title={t("title")} home>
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

export function GroupSettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("details")}>
      <GroupSettings />
    </GroupPage>
  );
}

export function AccessSettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("access")}>
      <AccessSettings />
    </GroupPage>
  );
}

export function ShareSettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("share")}>
      <ShareSettings />
    </GroupPage>
  );
}

export function NotificationSettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("notifications")}>
      <NotificationSettings />
    </GroupPage>
  );
}

export function DataSettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("data")}>
      <DataSettings />
    </GroupPage>
  );
}

export function DeviceSettingsScreen() {
  const t = useTranslations("group.settings");
  return (
    <GroupPage title={t("device")}>
      <DeviceSettings />
    </GroupPage>
  );
}
