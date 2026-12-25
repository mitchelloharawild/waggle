"use client";

/**
 * Every screen of the app. The page itself is static and the same for every
 * address, so the service worker can serve it for a place never visited before.
 */
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { gearRoutes } from "@/areas/gear/routes";
import { inspectRoutes } from "@/areas/inspect/routes";
import { CreateGroupScreen, HomeScreen, manageRoutes } from "@/areas/manage/routes";
import { TagScreen, tagsRoutes } from "@/areas/tags/routes";
import { GroupProvider } from "@/components/group/group-context";
import { GroupShell } from "@/components/group/group-shell";
import { GroupNotFound } from "@/components/group/group-not-found";
import { action, LoadingScreen, MessageScreen } from "@/components/hive/screen";
import { HiveContext, useHiveStore, hiveStore } from "@/lib/client/hive-store";
import { useLocation } from "./navigation";
import { matchRoute, type AppRoute } from "./routes";
import { LeaveDialog } from "./unsaved";

const ROUTES: AppRoute[] = [...inspectRoutes, ...gearRoutes, ...manageRoutes, ...tagsRoutes];

export function HiveApp() {
  return (
    <>
      <CurrentScreen />
      <LeaveDialog />
    </>
  );
}

function CurrentScreen() {
  const location = useLocation();
  const t = useTranslations("hive.app");
  if (!location) return <LoadingScreen />;
  const [first, second, ...rest] = location.pathname.split("/").filter(Boolean);
  if (!first || (first === "groups" && !second) || first === "shell") return <HomeScreen />;
  if (first === "groups" && second === "create") return <CreateGroupScreen />;
  if (first === "t" && second) return <TagScreen key={second} token={second} />;
  if (first === "groups") return <GroupApp key={second} groupId={second} path={rest.join("/")} />;
  return <MessageScreen title={t("notFound")} />;
}

function GroupApp({ groupId, path }: { groupId: string; path: string }) {
  const view = useHiveStore(groupId);
  const t = useTranslations("hive.app");
  const { data } = view;
  const value = useMemo(() => (data ? { ...view, data, store: hiveStore(groupId) } : null), [view, data, groupId]);
  if (view.status === "gone") return <GroupNotFound groupId={groupId} />;
  if (view.status === "loading") return <LoadingScreen />;
  if (!value) {
    return (
      <MessageScreen title={t("noCopy")} body={t("noCopyHint")}>
        <button type="button" className={action()} onClick={() => void hiveStore(groupId).sync()}>
          {t("retry")}
        </button>
      </MessageScreen>
    );
  }
  const match = matchRoute(ROUTES, path);
  return (
    <HiveContext value={value}>
      <GroupProvider groupId={groupId}>
        <GroupShell>
          {match ? <match.route.screen key={path} params={match.params} /> : <MessageScreen title={t("notFound")} />}
        </GroupShell>
      </GroupProvider>
    </HiveContext>
  );
}
