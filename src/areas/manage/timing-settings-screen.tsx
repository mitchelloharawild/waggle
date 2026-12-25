"use client";

/** How often to inspect at one site, what a good day is, and its reminder. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useUnsaved } from "@/components/app/unsaved";
import { useActor, useGroup } from "@/components/group/group-context";
import { useGroupIdentity } from "@/components/group/group-shell";
import { action, Card, MessageScreen, Screen } from "@/components/hive/screen";
import { PushToggle } from "@/components/pwa/push-toggle";
import { Switch } from "@/components/ui/switch";
import { useHive } from "@/lib/client/hive-store";
import type { SiteRow } from "@/lib/hive/types";
import { useTRPC } from "@/trpc/client";
import { NeedsReception, StepRow } from "./parts";
import { SeasonsCard, seasonsComplete } from "./seasons";
import { useSave } from "./use-save";

export function TimingSettingsScreen({ params }: { params: Record<string, string> }) {
  const t = useTranslations("manage.site");
  const { data } = useHive();
  const site = data.sites.find((s) => s.id === params.siteId);
  return site ? <TimingSettings key={site.id} site={site} /> : <MessageScreen title={t("notFound")} />;
}

function TimingSettings({ site }: { site: SiteRow }) {
  const t = useTranslations("manage.settings");
  const tt = useTranslations("manage.timing");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { online } = useHive();
  const { me } = useGroupIdentity();
  const { busy, save } = useSave();
  const remindId = useId();
  const update = useMutation(trpc.sites.update.mutationOptions());

  // Changes made here and not saved yet.
  const [draft, setDraft] = useState<Partial<Pick<SiteRow, "stages" | "goodDay" | "followUpDays" | "varroaEveryDays" | "remindersOn">>>({});
  const { stages, goodDay, followUpDays, varroaEveryDays, remindersOn } = { ...site, ...draft };
  const dirty = Object.keys(draft).length > 0;
  const setGood = (change: Partial<SiteRow["goodDay"]>) => setDraft({ ...draft, goodDay: { ...goodDay, ...change } });

  /** Handlers one step either way, left out at the ends. */
  const steps = (value: number, step: number, min: number, max: number, set: (value: number) => void) => ({
    less: value > min ? () => set(Math.max(min, value - step)) : undefined,
    more: value < max ? () => set(Math.min(max, value + step)) : undefined,
  });

  const submit = async () => {
    const saved = await save(() => update.mutateAsync({ groupId: group.id, siteId: site.id, patch: draft, actor: actor() }));
    if (saved) setDraft({});
    return saved;
  };
  useUnsaved(dirty && !busy, online && seasonsComplete(stages) ? submit : null);

  return (
    <Screen title={t("title")} eyebrow={site.name} link={{ href: `/groups/${group.id}/timing`, label: tt("title") }}>
      <NeedsReception />
      <SeasonsCard stages={stages} onChange={(stages) => setDraft({ ...draft, stages })} location={site.lat !== null && site.lon !== null ? { lat: site.lat, lon: site.lon } : null} />

      <Card title={t("soonerTitle")}>
        <div>
          <StepRow
            label={t("followUp")}
            hint={t("followUpHint")}
            value={t("days", { count: followUpDays })}
            {...steps(followUpDays, 1, 3, 28, (followUpDays) => setDraft({ ...draft, followUpDays }))}
          />
          <StepRow
            label={t("varroa")}
            hint={t("varroaHint")}
            value={t("days", { count: varroaEveryDays })}
            {...steps(varroaEveryDays, 10, 30, 365, (varroaEveryDays) => setDraft({ ...draft, varroaEveryDays }))}
          />
        </div>
      </Card>

      <Card title={t("goodDay")}>
        <div>
          <StepRow
            label={t("minHigh")}
            hint={t("minHighHint")}
            value={t("degrees", { value: goodDay.minHigh })}
            {...steps(goodDay.minHigh, 1, 5, goodDay.maxHigh - 1, (minHigh) => setGood({ minHigh }))}
          />
          <StepRow
            label={t("maxHigh")}
            hint={t("maxHighHint")}
            value={t("degrees", { value: goodDay.maxHigh })}
            {...steps(goodDay.maxHigh, 1, goodDay.minHigh + 1, 50, (maxHigh) => setGood({ maxHigh }))}
          />
          <StepRow
            label={t("maxRainChance")}
            hint={t("maxRainChanceHint")}
            value={t("percent", { value: goodDay.maxRainChance })}
            {...steps(goodDay.maxRainChance, 10, 0, 90, (maxRainChance) => setGood({ maxRainChance }))}
          />
          <StepRow label={t("maxWind")} value={t("speed", { value: goodDay.maxWind })} {...steps(goodDay.maxWind, 5, 5, 60, (maxWind) => setGood({ maxWind }))} />
        </div>
      </Card>

      <Card title={t("reminders")}>
        <label htmlFor={remindId} className="flex min-h-12 items-center gap-4 border-t pt-3">
          <span className="flex-1">
            <strong className="block text-[15px]">{t("remind")}</strong>
            <span className="text-sm text-muted-foreground">{t("remindHint")}</span>
          </span>
          <Switch id={remindId} checked={remindersOn} onCheckedChange={(remindersOn) => setDraft({ ...draft, remindersOn })} />
        </label>
        {remindersOn && <PushToggle groupId={group.id} memberId={me?.id ?? null} />}
      </Card>

      {dirty && (
        <div className="sticky bottom-0 -mx-4 flex flex-col gap-1 border-t bg-background px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
          <p className="text-center text-sm">{t("unsaved")}</p>
          <button type="button" className={action()} disabled={busy || !online || !seasonsComplete(stages)} onClick={() => void submit()}>
            {t("save")}
          </button>
        </div>
      )}
    </Screen>
  );
}
