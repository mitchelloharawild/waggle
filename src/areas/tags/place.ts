"use client";

/** Where a part is, in words. */
import { useTranslations } from "next-intl";
import { useHive } from "@/lib/client/hive-store";
import { colonyOf } from "@/lib/hive/resolve";
import type { AssetRow } from "@/lib/hive/types";

/** "In Banksia" or "In storage". */
export function usePlace() {
  const t = useTranslations("tags");
  const statuses = useTranslations("hive.statuses");
  const { hive } = useHive().data;
  return (asset: AssetRow) => {
    const colony = colonyOf(hive, asset.id);
    return colony ? t("inColony", { colony: colony.name }) : statuses(asset.status);
  };
}
