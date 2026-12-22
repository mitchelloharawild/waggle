"use client";

import { useTranslations } from "next-intl";
import { AppLink } from "@/components/app/navigation";
import { useGroup } from "@/components/group/group-context";
import { Card, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";

/** All colonies by site. */
export function ColoniesScreen() {
  const t = useTranslations("manage");
  const group = useGroup();
  const { data } = useHive();
  const live = data.hive.colonies.filter((c) => !c.endedAt);
  return (
    <Screen title={group.name}>
      {live.length === 0 && <p>{t("noColonies")}</p>}
      {data.sites.map((site) => (
        <Card key={site.id} title={site.name}>
          <ul className="flex flex-col divide-y">
            {live
              .filter((c) => c.siteId === site.id)
              .map((c) => (
                <li key={c.id}>
                  <AppLink href={`/groups/${group.id}/colonies/${c.id}`} className="flex min-h-14 items-center font-bold">
                    {c.name}
                  </AppLink>
                </li>
              ))}
          </ul>
        </Card>
      ))}
    </Screen>
  );
}
