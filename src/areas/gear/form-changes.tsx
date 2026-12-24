"use client";

/** "What you did" in the inspection form. It collects events; the form submits them after its inspection. */
import { ChevronRightIcon, DropletIcon, LayersIcon, PackageOpenIcon, ShieldPlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { useEventText } from "@/areas/inspect/event-text";
import { useLocation } from "@/components/app/navigation";
import { action } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import type { HiveEventInput } from "@/lib/hive/events";
import { cn } from "@/lib/utils";
import { CHANGE_FORMS, type ChangeKey, MAIN_CHANGES, offersChange, OTHER_CHANGES } from "./change-list";
import { previewEvents, stillApplying, toEvents } from "./changes";

const ICONS = { boxes: LayersIcon, treat: ShieldPlusIcon, feed: DropletIcon, harvest: PackageOpenIcon };

export function FormChanges({
  colonyId,
  inspectionId,
  at,
  value,
  onChange,
  first,
}: {
  colonyId: string;
  inspectionId: string;
  at: string;
  value: HiveEventInput[];
  onChange: (events: HiveEventInput[]) => void;
  /** The change to open at the start, before what the address names. */
  first?: ChangeKey;
}) {
  const t = useTranslations("gear");
  const { data } = useHive();
  // Links to one change name it, and the part it is about.
  const query = useLocation()?.searchParams;
  const [open, setOpen] = useState(first ?? query?.get("do") ?? null);
  const [asset, setAsset] = useState(query?.get("asset") ?? null);
  const [rare, setRare] = useState(false);
  const form = useRef<HTMLElement>(null);
  const [linked] = useState(open !== null);
  useEffect(() => {
    if (linked) form.current?.scrollIntoView();
  }, [linked]);
  const close = () => {
    setOpen(null);
    setAsset(null);
  };
  // Later changes build on earlier ones, such as an excluder under a box added a moment ago.
  const after = useMemo(() => previewEvents(data, stillApplying(data, value)).data, [data, value]);

  const describe = useEventText(after);

  // The time of the inspection may be corrected after changes were chosen.
  useEffect(() => {
    if (value.some((e) => e.at !== at || e.inspectionId !== inspectionId)) onChange(value.map((e) => ({ ...e, at, inspectionId })));
  }, [at, inspectionId, value, onChange]);

  const colony = after.hive.colonies.find((c) => c.id === colonyId);
  const type = after.types.find((x) => x.id === colony?.typeId);
  const key = offersChange(open, type) ? open : null;
  const Form = key && CHANGE_FORMS[key];
  return (
    <div className="flex flex-col gap-3.5">
      {value.length > 0 && (
        <ul aria-label={t("form.recorded")} className="flex flex-col divide-y">
          {value.map((event) => {
            const text = describe(event);
            return (
              <li key={event.clientId} className="flex min-h-14 items-center gap-3">
                <span className="flex-1 font-bold">{text}</span>
                <button type="button" aria-label={t("form.undoNamed", { change: text })} className={action({ kind: "quiet" })} onClick={() => onChange(stillApplying(data, value.filter((e) => e !== event)))}>
                  {t("form.undo")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!colony || colony.endedAt ? (
        <p>{t("form.over")}</p>
      ) : Form ? (
        <section ref={form} aria-label={t(`actions.${key}`)} className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold">{t(`actions.${key}`)}</h3>
            <button type="button" className={action({ kind: "quiet" })} onClick={close}>
              {t("cancel")}
            </button>
          </div>
          <Form
            data={after}
            colonyId={colonyId}
            at={at}
            asset={asset}
            onSave={(changes) => {
              onChange([...value, ...toEvents(changes, at, inspectionId)]);
              close();
            }}
          />
        </section>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            {MAIN_CHANGES.map((name) => {
              const Icon = ICONS[name];
              return (
                <button key={name} type="button" onClick={() => setOpen(name)} className={action({ kind: "plain", className: "justify-start px-3 text-left leading-tight" })}>
                  <Icon aria-hidden className="size-6 flex-none" />
                  {t(`actions.${name}`)}
                </button>
              );
            })}
          </div>
          <div className="border-t pt-1">
            <button type="button" aria-expanded={rare} onClick={() => setRare(!rare)} className="flex min-h-13 w-full items-center gap-3 text-left">
              <span className="flex-1">
                <strong className="block">{t("form.rare")}</strong>
                <span className="text-sm text-muted-foreground">{t("form.rareHint")}</span>
              </span>
              <span aria-hidden className="text-[26px] leading-none">
                {rare ? "−" : "+"}
              </span>
            </button>
            {rare && (
              <ul className="mt-1 divide-y border-t">
                {OTHER_CHANGES.filter((name) => offersChange(name, type)).map((name) => (
                  <li key={name}>
                    <button type="button" onClick={() => setOpen(name)} className={cn("flex min-h-13 w-full items-center gap-3 text-left font-bold", name === "end" && "text-problem")}>
                      <span className="flex-1">{t(`actions.${name}`)}</span>
                      <ChevronRightIcon aria-hidden className="size-5 flex-none" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
