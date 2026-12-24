"use client";

/** A hive event as one sentence. */
import { useTranslations } from "next-intl";
import { useHive } from "@/lib/client/hive-store";
import type { EventData, HiveEventInput } from "@/lib/hive/events";
import type { Snapshot } from "@/lib/hive/types";
import { useAssetName } from "./text";

/** Names come from `after` when the events are not saved yet. */
export function useEventText(after?: Snapshot) {
  const t = useTranslations("inspect.events");
  const name = useAssetName();
  const { data } = useHive();
  const { hive, sites } = after ?? data;
  const asset = (id: string) => {
    const row = hive.assets.find((a) => a.id === id);
    return row ? name(row) : t("somePart");
  };
  const parts = (list: EventData<"colony.started">["parts"]) => list.map((p) => asset(p.assetId)).join(", ");
  const colony = (id: string) => hive.colonies.find((c) => c.id === id)?.name ?? t("otherColony");
  const queen = (id: string) => hive.queens.find((q) => q.id === id)?.name ?? t("otherQueen");
  const record = (label: string, d: EventData<"fed">) => {
    const detail = [d.what, d.amount, d.note].filter(Boolean).join(", ");
    return detail ? t("withDetail", { label, detail }) : label;
  };

  return (saved: { type: string; data: unknown }): string => {
    const event = saved as HiveEventInput;
    switch (event.type) {
      case "colony.started":
        return t("started");
      case "colony.updated":
        return t("updated");
      case "colony.split":
        return t("split", { colony: event.data.colony.name });
      case "colony.combined":
        return t("combined", { colony: colony(event.data.intoColonyId) });
      case "colony.swarmed":
        return event.data.caught ? t("swarmCaught", { colony: event.data.caught.colony.name }) : t("swarmed");
      case "colony.ended": {
        const ended = t("ended", { reason: event.data.reason });
        const number = event.data.newKeeperRegistration;
        return number ? t("endedTo", { ended, number }) : ended;
      }
      case "site.moved":
        return t("siteMoved", { site: sites.find((s) => s.id === event.data.siteId)?.name ?? t("noSite") });
      case "box.added":
        return t("boxAdded", { part: asset(event.data.part.assetId) });
      case "box.removed":
        return t("boxRemoved", { part: asset(event.data.assetId) });
      case "gear.moved":
        return t("gearMoved", { from: event.data.remove.map(asset).join(", "), to: parts(event.data.parts) || t("nothing") });
      case "excluder.set":
        return event.data.belowAssetId ? t("excluderSet", { part: asset(event.data.belowAssetId) }) : t("excluderRemoved");
      case "hive.arranged":
        return t("arranged");
      case "queen.changed":
        return t("queenChanged", { queen: queen(event.data.queen.id) });
      case "queen.updated":
        return t("queenUpdated", { queen: queen(event.data.queenId) });
      case "queen.ended":
        return t("queenEnded", { queen: queen(event.data.queenId) });
      case "treated":
        return t("treated", { product: [event.data.product, event.data.amount].filter(Boolean).join(", ") });
      case "treatment.removed":
        return t("treatmentRemoved", { product: hive.treatments.find((x) => x.id === event.data.treatmentId)?.product ?? t("someTreatment") });
      case "harvested":
        return record(t("harvested"), event.data);
      case "fed":
        return record(t("fed"), event.data);
      case "trap.set":
        return record(t("trapSet"), event.data);
      default:
        return t("other");
    }
  };
}
