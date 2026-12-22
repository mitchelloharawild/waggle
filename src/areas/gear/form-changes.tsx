"use client";

/** "Changes to the hive" in the inspection form. It collects events; the form submits them after its inspection. */
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { useEventText } from "@/areas/inspect/event-text";
import { action } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import type { HiveEventInput } from "@/lib/hive/events";
import { CHANGE_FORMS, changesFor, type ChangePath } from "./change-list";
import { previewEvents, stillApplying, toEvents } from "./changes";

export function FormChanges({
  colonyId,
  inspectionId,
  at,
  value,
  onChange,
}: {
  colonyId: string;
  inspectionId: string;
  at: string;
  value: HiveEventInput[];
  onChange: (events: HiveEventInput[]) => void;
}) {
  const t = useTranslations("gear");
  const { data } = useHive();
  const [open, setOpen] = useState<ChangePath | null>(null);
  // Later changes build on earlier ones, such as an excluder under a box added a moment ago.
  const after = useMemo(() => previewEvents(data, stillApplying(data, value)).data, [data, value]);

  const describe = useEventText(after);

  // The time of the inspection may be corrected after changes were chosen.
  useEffect(() => {
    if (value.some((e) => e.at !== at || e.inspectionId !== inspectionId)) onChange(value.map((e) => ({ ...e, at, inspectionId })));
  }, [at, inspectionId, value, onChange]);

  const colony = after.hive.colonies.find((c) => c.id === colonyId);
  const type = after.types.find((x) => x.id === colony?.typeId);
  const Form = open && CHANGE_FORMS[open];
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
        <section aria-label={t(`actions.${open}.label`)} className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold">{t(`actions.${open}.label`)}</h3>
            <button type="button" className={action({ kind: "quiet" })} onClick={() => setOpen(null)}>
              {t("cancel")}
            </button>
          </div>
          <Form
            data={after}
            colonyId={colonyId}
            at={at}
            onSave={(changes) => {
              onChange([...value, ...toEvents(changes, at, inspectionId)]);
              setOpen(null);
            }}
          />
        </section>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {changesFor(type)
            .filter((path) => path !== "edit")
            .map((path) => (
              <button key={path} type="button" className={action({ kind: "plain" })} onClick={() => setOpen(path)}>
                {t(`actions.${path}.label`)}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
