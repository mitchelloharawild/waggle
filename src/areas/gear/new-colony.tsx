"use client";

/** Starting a colony, on its own screen and in the first run. */
import { nanoid } from "nanoid";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AppLink, navigate, useLocation } from "@/components/app/navigation";
import { useChanged, useUnsaved } from "@/components/app/unsaved";
import { action, Card, Screen } from "@/components/hive/screen";
import { FIRST_COLONY_DAY } from "@/lib/hive/events";
import type { AssetRow, Snapshot } from "@/lib/hive/types";
import { previewEvents, toEvents, type Change } from "./changes";
import { ColonyFields, draftToColony, emptyColony, useColonyMissing } from "./colony-fields";
import { SaveButton } from "./fields";
import { QueenFields, useQueenMissing } from "./queen-fields";
import { draftToQueen, emptyQueen, type QueenDraft } from "./queens";
import { useSaveChanges } from "./save";
import { useWhen, WhenField, wrongDay } from "./when-field";

/** The whole form. `onSaved` gets the new colony's id. */
export function NewColonyForm({ data, save, busy, siteId, asset, onSaved }: { data: Snapshot; save: ReturnType<typeof useSaveChanges>["save"]; busy: boolean; siteId: string | null; asset?: AssetRow; onSaved: (colonyId: string) => void }) {
  const t = useTranslations("gear.colony");
  const requeen = useTranslations("gear.requeen");
  const { timezone } = data.group;
  const when = useWhen(timezone, FIRST_COLONY_DAY);
  const [draft, setDraft] = useState(() => emptyColony(data, nanoid(), siteId, asset));
  const [queenDraft, setQueenDraft] = useState<QueenDraft | null>(null);
  const colonyMissing = useColonyMissing();
  const queenMissing = useQueenMissing();
  const stingless = data.types.find((x) => x.id === draft.hive?.typeId)?.stingless ?? false;
  const arriving = { colony: { id: draft.id, name: draft.name.trim() }, at: when.at, timezone };
  const queen = queenDraft && !stingless ? draftToQueen(data.hive, queenDraft, arriving) : null;
  const changes: Change[] = [
    {
      type: "colony.started",
      colonyId: draft.id,
      data: { colony: draftToColony(draft), parts: draft.parts, queen },
    },
  ];
  const missing = colonyMissing(data, draft) ?? (queenDraft && !stingless ? queenMissing(queenDraft) : null) ?? (wrongDay(when) ? t("dayWrong") : null);
  const { problem } = previewEvents(data, missing ? [] : toEvents(changes, when.at));
  const store = () => save(changes, when.atSave());
  useUnsaved(useChanged([draft, queenDraft, when.day]) && !busy, missing || problem ? null : store);
  return (
    <>
      <ColonyFields data={data} value={draft} onChange={setDraft} />
      {draft.hive && !stingless && (
        <Card title={t("queen")}>
          {queenDraft ? (
            <>
              <QueenFields
                data={data}
                arriving={arriving}
                arrivals={[
                  { value: "bought", label: requeen("bought") },
                  { value: "swarm", label: requeen("swarm") },
                  { value: "other", label: requeen("other") },
                  { value: "unknown", label: requeen("unknown") },
                ]}
                value={queenDraft}
                onChange={setQueenDraft}
              />
              <button type="button" className={action({ kind: "quiet" })} onClick={() => setQueenDraft(null)}>
                {t("withoutQueen")}
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{t("queenHint")}</p>
              <button type="button" className={action({ kind: "plain" })} onClick={() => setQueenDraft(emptyQueen(nanoid(), "unknown"))}>
                {t("addQueen")}
              </button>
            </>
          )}
        </Card>
      )}
      {draft.hive && (
        <Card>
          <WhenField when={when} label={t("since")} />
        </Card>
      )}
      <SaveButton
        label={t("save")}
        missing={missing}
        problem={problem}
        busy={busy}
        onSave={async () => {
          if (await store()) onSaved(draft.id);
        }}
      />
    </>
  );
}

export function NewColonyScreen() {
  const t = useTranslations("gear.colony");
  const { data, save, busy } = useSaveChanges();
  const search = useLocation()?.searchParams;
  const wanted = search?.get("asset");
  const base = `/groups/${data.group.id}`;
  const used = data.hive.placements.some((p) => p.assetId === wanted && !p.toAt);
  const asset = used ? undefined : data.hive.assets.find((a) => a.id === wanted);
  const sites = data.sites.filter((s) => !s.archivedAt);
  return (
    <Screen title={t("title")} link={{ href: base, label: t("cancel") }}>
      {sites.length === 0 && (
        <p>
          {t("noSites")}{" "}
          <AppLink href={`${base}/sites/new`} className="font-bold underline">
            {t("addSite")}
          </AppLink>
        </p>
      )}
      <NewColonyForm data={data} save={save} busy={busy} siteId={(sites.find((s) => s.id === search?.get("site")) ?? sites[0])?.id ?? null} asset={asset} onSaved={(id) => navigate(`${base}/colonies/${id}`)} />
    </Screen>
  );
}
