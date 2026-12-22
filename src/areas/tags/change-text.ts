"use client";

/** One change made on this phone, as a short title. */
import { useTranslations } from "next-intl";
import { useEventText } from "@/areas/inspect/event-text";
import { useAssetName } from "@/areas/inspect/text";
import { useHive } from "@/lib/client/hive-store";
import type { Submission } from "@/lib/hive/submission";

export function useChangeText() {
  const t = useTranslations("tags.change");
  const event = useEventText();
  const name = useAssetName();
  const { hive, inspections } = useHive().data;
  const colony = (id: string | null | undefined) => hive.colonies.find((c) => c.id === id)?.name;
  const part = (id: string) => {
    const asset = hive.assets.find((a) => a.id === id);
    return asset ? name(asset) : t("somePart");
  };
  return (item: Submission): string => {
    if (item.kind === "inspection") return t("inspection", { colony: colony(item.input.colonyId) ?? t("someColony") });
    if (item.kind === "inspection.update") {
      const id = Object.keys(inspections).find((key) => inspections[key].id === item.input.inspectionId);
      return t("correction", { colony: colony(id) ?? t("someColony") });
    }
    const { input } = item;
    switch (input.type) {
      case "asset.registered":
        return t("registered", { part: name({ ...input.data.asset, depth: input.data.asset.depth ?? null }) });
      case "asset.updated":
        return t("updated", { part: part(input.data.assetId) });
      case "asset.status":
        return t("status", { part: part(input.data.assetId), status: input.data.status });
      case "asset.cleaned":
        return t("cleaned", { part: part(input.data.assetId) });
      case "tag.assigned":
        return t("tagged", { part: part(input.data.assetId) });
      case "queen.recorded":
        return t("queen", { queen: input.data.queen.name });
      default: {
        const where = colony(input.colonyId);
        return where ? t("inColony", { colony: where, change: event(input) }) : event(input);
      }
    }
  };
}
