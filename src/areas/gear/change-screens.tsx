"use client";

/** The screens under colonies/:colonyId that change a hive, and the list of them. */
import { useTranslations } from "next-intl";
import type { AppRoute } from "@/components/app/routes";
import { AppLink, navigate } from "@/components/app/navigation";
import { action, Card, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { cn } from "@/lib/utils";
import { CHANGE_FORMS, CHANGE_PATHS, changesFor, type ChangePath } from "./change-list";
import type { Change } from "./changes";
import { useSaveChanges } from "./save";
import { HiveFigure } from "./stack";
import { useWhen, WhenField, wrongDay } from "./when-field";

/** Where to go after saving: a colony that ended has no hive left to show. */
function nextPath(groupId: string, colonyId: string, changes: Change[]): string {
  for (const c of changes) {
    if (c.type === "colony.ended") return `/groups/${groupId}`;
    if (c.type === "colony.combined") return `/groups/${groupId}/colonies/${c.data.intoColonyId}`;
  }
  return `/groups/${groupId}/colonies/${colonyId}`;
}

function ChangeScreen({ path, colonyId }: { path: ChangePath; colonyId: string }) {
  const t = useTranslations("gear");
  const { data, save, busy } = useSaveChanges();
  const when = useWhen(data.group.timezone);
  const colony = data.hive.colonies.find((c) => c.id === colonyId);
  if (!colony) return <MessageScreen title={t("noColony")} />;
  const groupId = data.group.id;
  const site = data.sites.find((s) => s.id === colony.siteId);
  if (colony.endedAt) return <MessageScreen title={t("ended", { name: colony.name })} />;
  const Form = CHANGE_FORMS[path];
  return (
    <Screen title={t(`actions.${path}.title`, { name: colony.name })} eyebrow={site?.name} link={{ href: `/groups/${groupId}/colonies/${colonyId}`, label: t("cancel") }}>
      {path !== "edit" && (
        <Card>
          <WhenField when={when} />
          {wrongDay(when) && <p className="text-sm font-bold text-problem">{t("when.wrong")}</p>}
        </Card>
      )}
      <Form
        data={data}
        colonyId={colonyId}
        at={when.at}
        busy={busy || wrongDay(when)}
        onSave={async (changes) => {
          if (await save(changes, when.atSave())) navigate(nextPath(groupId, colonyId, changes));
        }}
      />
    </Screen>
  );
}

/** The hive with every change that can be made to it. */
function ChangesScreen({ params: { colonyId } }: { params: Record<string, string> }) {
  const t = useTranslations("gear");
  const { data } = useHive();
  const colony = data.hive.colonies.find((c) => c.id === colonyId);
  if (!colony) return <MessageScreen title={t("noColony")} />;
  const base = `/groups/${data.group.id}/colonies/${colonyId}`;
  const type = data.types.find((x) => x.id === colony.typeId);
  if (colony.endedAt) return <MessageScreen title={t("ended", { name: colony.name })} />;
  return (
    <Screen title={t("menuTitle", { name: colony.name })} eyebrow={type?.name} link={{ href: base, label: t("cancel") }}>
      <Card>
        <HiveFigure data={data} colonyId={colonyId} title={colony.name} empty={t("stack.empty")} />
      </Card>
      <nav aria-label={t("menuTitle", { name: colony.name })} className="grid grid-cols-2 gap-2.5">
        {changesFor(type).map((path) => (
          <AppLink key={path} href={`${base}/${path}`} className={cn(action({ kind: "plain" }))}>
            {t(`actions.${path}.label`)}
          </AppLink>
        ))}
      </nav>
    </Screen>
  );
}

export const changeRoutes: AppRoute[] = [
  { path: "colonies/:colonyId/change", screen: ChangesScreen },
  ...CHANGE_PATHS.map((path) => ({
    path: `colonies/:colonyId/${path}`,
    screen: function Change({ params }: { params: Record<string, string> }) {
      return <ChangeScreen path={path} colonyId={params.colonyId} />;
    },
  })),
];
