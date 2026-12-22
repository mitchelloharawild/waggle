"use client";

import { useTranslations } from "next-intl";
import { action, MessageScreen } from "@/components/hive/screen";
import { removeLocalGroup, useLocalGroups } from "@/lib/client/local-groups";

/** For an unknown or deleted group. Offers to forget it on this device. */
export function GroupNotFound({ groupId }: { groupId: string }) {
  const t = useTranslations("group.notFound");
  const known = useLocalGroups().some((g) => g.id === groupId);
  return (
    <MessageScreen title={t("title")} body={t("body")}>
      {known && (
        <button type="button" className={action({ kind: "plain" })} onClick={() => removeLocalGroup(groupId)}>
          {t("removeLocal")}
        </button>
      )}
    </MessageScreen>
  );
}
