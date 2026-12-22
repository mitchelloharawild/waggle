"use client";

/** One line saying what an event did. */
import { useTranslations } from "next-intl";
import type { HiveEventInput } from "@/lib/hive/events";
import type { Snapshot } from "@/lib/hive/types";
import { usePartText } from "./text";

export function useDescribeEvent() {
  const t = useTranslations("gear.did");
  const text = usePartText();
  /** `data` must hold the parts and colonies the event names. */
  return (data: Snapshot, event: HiveEventInput): string => {
    const part = (id: string | null) => {
      const asset = data.hive.assets.find((a) => a.id === id);
      return asset ? text.name(asset) : "";
    };
    const site = (id: string | null) => data.sites.find((s) => s.id === id)?.name;
    switch (event.type) {
      case "box.added":
        return t("added", { part: part(event.data.part.assetId) });
      case "box.removed":
        return t("removed", { part: part(event.data.assetId) });
      case "gear.moved":
        return t("moved", { parts: event.data.parts.map((p) => part(p.assetId)).join(", ") });
      case "excluder.set":
        return event.data.belowAssetId ? t("excluder", { part: part(event.data.belowAssetId) }) : t("noExcluder");
      case "colony.split":
        return t("split", { name: event.data.colony.name });
      case "colony.combined":
        return t("combined", { name: data.hive.colonies.find((c) => c.id === event.data.intoColonyId)?.name ?? "" });
      case "colony.swarmed":
        return event.data.caught ? t("swarmCaught", { name: event.data.caught.colony.name }) : t("swarmed");
      case "colony.ended":
        return t(`ended.${event.data.reason}`);
      case "colony.updated":
        return t("updated");
      case "site.moved": {
        const name = site(event.data.siteId);
        return name ? t("site", { name }) : t("noSite");
      }
      case "queen.changed":
        return t("queen", { name: event.data.queen.name });
      case "queen.ended":
        return t("queenEnded");
      case "treated":
        return t("treated", { product: event.data.product });
      case "treatment.removed":
        return t("treatmentRemoved", { product: data.hive.treatments.find((x) => x.id === event.data.treatmentId)?.product ?? "" });
      case "fed":
      case "harvested":
      case "trap.set":
        return t(event.type === "trap.set" ? "trap" : event.type, { detail: [event.data.what, event.data.amount].filter(Boolean).join(", ") || "none" });
      default:
        return t("other");
    }
  };
}
