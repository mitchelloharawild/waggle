"use client";

/** Adding a site in two steps, and changing one. */
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { AppLink, navigate } from "@/components/app/navigation";
import { leave, useChanged, useUnsaved } from "@/components/app/unsaved";
import { useActor, useGroup } from "@/components/group/group-context";
import { browserTimezone, TimezoneSelect } from "@/components/group/timezone-select";
import { action, Card, MessageScreen, Screen } from "@/components/hive/screen";
import { useHive } from "@/lib/client/hive-store";
import { inSiteOrder } from "@/lib/hive/site-order";
import type { SiteRow, StageRow } from "@/lib/hive/types";
import { roundCoordinate } from "@/lib/weather";
import { useTRPC } from "@/trpc/client";
import { ColonyOrder } from "./colony-order";
import { inputClass, NeedsReception } from "./parts";
import { SeasonsCard, seasonsComplete } from "./seasons";
import { useSave } from "./use-save";

interface Fields {
  name: string;
  lat: string;
  lon: string;
  timezone: string;
}

/** The location typed in, rounded; null when left out and undefined when it is not one. */
function parseLocation({ lat, lon }: Fields): { lat: number; lon: number } | null | undefined {
  if (!lat.trim() && !lon.trim()) return null;
  const [a, b] = [lat, lon].map((v) => (v.trim() ? Number(v) : NaN));
  if (!(Math.abs(a) <= 90) || !(Math.abs(b) <= 180)) return undefined;
  return { lat: roundCoordinate(a), lon: roundCoordinate(b) };
}

function SiteFields({ fields, onChange }: { fields: Fields; onChange: (fields: Fields) => void }) {
  const t = useTranslations("manage.site");
  const id = useId();
  const [finding, setFinding] = useState(false);

  function locate() {
    setFinding(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setFinding(false);
        onChange({ ...fields, lat: String(roundCoordinate(coords.latitude)), lon: String(roundCoordinate(coords.longitude)) });
      },
      () => {
        setFinding(false);
        toast.error(t("locationFailed"));
      },
      { enableHighAccuracy: false, timeout: 20_000, maximumAge: 3_600_000 },
    );
  }

  return (
    <>
      <Card>
        <label htmlFor={`${id}-name`} className="font-bold">
          {t("name")}
        </label>
        <input
          id={`${id}-name`}
          value={fields.name}
          onChange={(e) => onChange({ ...fields, name: e.target.value })}
          placeholder={t("namePlaceholder")}
          maxLength={60}
          required
          className={inputClass}
        />
      </Card>
      <Card title={t("location")}>
        <p className="text-sm text-muted-foreground">
          {t("locationHint")} {t("locationPrivacy")}
        </p>
        <button type="button" onClick={locate} disabled={finding} className={action({ kind: "plain" })}>
          {t(finding ? "finding" : "useMine")}
        </button>
        <div className="grid grid-cols-2 gap-3">
          {(["lat", "lon"] as const).map((key) => (
            <div key={key} className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-${key}`} className="text-sm font-bold">
                {t(key === "lat" ? "latitude" : "longitude")}
              </label>
              <input
                id={`${id}-${key}`}
                type="number"
                step="any"
                value={fields[key]}
                onChange={(e) => onChange({ ...fields, [key]: e.target.value })}
                aria-invalid={parseLocation(fields) === undefined}
                className={inputClass}
              />
            </div>
          ))}
        </div>
        {parseLocation(fields) === undefined && <p className="text-sm font-bold text-problem">{t("locationInvalid")}</p>}
        {(fields.lat || fields.lon) && (
          <button type="button" onClick={() => onChange({ ...fields, lat: "", lon: "" })} className={action({ kind: "quiet" })}>
            {t("clear")}
          </button>
        )}
      </Card>
      <Card>
        <label htmlFor={`${id}-tz`} className="font-bold">
          {t("timezone")}
        </label>
        <TimezoneSelect id={`${id}-tz`} value={fields.timezone} onChange={(timezone) => onChange({ ...fields, timezone })} className={inputClass} />
      </Card>
    </>
  );
}

export function NewSiteScreen() {
  const t = useTranslations("manage.site");
  const tm = useTranslations("manage");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { online } = useHive();
  const { busy, save } = useSave();
  const create = useMutation(trpc.sites.create.mutationOptions());
  const suggest = useMutation(trpc.sites.suggestStages.mutationOptions());
  const [fields, setFields] = useState<Fields>(() => ({ name: "", lat: "", lon: "", timezone: browserTimezone() }));
  const [stages, setStages] = useState<StageRow[] | null>(null);
  const location = parseLocation(fields);

  async function next(e: React.FormEvent) {
    e.preventDefault();
    const suggestion = location ? await suggest.mutateAsync({ groupId: group.id, ...location }).catch(() => null) : null;
    setStages(suggestion?.stages ?? []);
    window.scrollTo(0, 0);
  }
  function store() {
    const site = { name: fields.name.trim(), timezone: fields.timezone, lat: location?.lat, lon: location?.lon, stages: stages ?? [] };
    return save(() => create.mutateAsync({ groupId: group.id, site, actor: actor() }));
  }
  async function submit() {
    if (await store()) navigate(`/groups/${group.id}`);
  }
  // The first step cannot be saved: the seasons are still to come.
  useUnsaved(useChanged([fields, stages]) && !busy, stages && online && seasonsComplete(stages) ? store : null);

  return (
    <Screen title={stages ? t("seasons") : t("new")} eyebrow={stages && fields.name} link={{ href: `/groups/${group.id}`, label: tm("allColonies") }}>
      <NeedsReception />
      {stages ? (
        <>
          {location && <SuggestionNote found={Boolean(suggest.data)} />}
          <SeasonsCard stages={stages} onChange={setStages} location={location ?? null} />
          <button type="button" className={action()} disabled={busy || !online || !seasonsComplete(stages)} onClick={submit}>
            {t("create")}
          </button>
          <button type="button" className={action({ kind: "plain" })} onClick={() => setStages(null)}>
            {t("back")}
          </button>
        </>
      ) : (
        <form onSubmit={next} className="flex flex-col gap-3.5">
          <SiteFields fields={fields} onChange={setFields} />
          <button type="submit" className={action()} disabled={!fields.name.trim() || location === undefined || suggest.isPending}>
            {t("next")}
          </button>
        </form>
      )}
    </Screen>
  );
}

function SuggestionNote({ found }: { found: boolean }) {
  const t = useTranslations("manage.settings");
  return <p>{t(found ? "suggested" : "noSuggestion")}</p>;
}

export function SiteScreen({ params }: { params: Record<string, string> }) {
  const t = useTranslations("manage.site");
  const { data } = useHive();
  const site = data.sites.find((s) => s.id === params.siteId);
  return site ? <EditSite key={site.id} site={site} /> : <MessageScreen title={t("notFound")} />;
}

function EditSite({ site }: { site: SiteRow }) {
  const t = useTranslations("manage.site");
  const tm = useTranslations("manage");
  const trpc = useTRPC();
  const group = useGroup();
  const actor = useActor();
  const { data, online } = useHive();
  const { busy, save } = useSave();
  const update = useMutation(trpc.sites.update.mutationOptions());
  const setArchived = useMutation(trpc.sites.setArchived.mutationOptions());
  const [fields, setFields] = useState<Fields>({ name: site.name, lat: site.lat?.toString() ?? "", lon: site.lon?.toString() ?? "", timezone: site.timezone });
  const location = parseLocation(fields);
  const colonies = inSiteOrder(data.hive.colonies.filter((c) => c.siteId === site.id && !c.endedAt), site.colonyOrder);
  const inUse = colonies.length > 0;
  /** Null until someone moves a hive. One that arrives meanwhile goes last. */
  const [order, setOrder] = useState<string[] | null>(null);
  const ordered = inSiteOrder(colonies, order ?? colonies.map((c) => c.id)).map((c) => c.id);
  const home = `/groups/${group.id}`;

  function store() {
    const moved = location?.lat !== (site.lat ?? undefined) || location?.lon !== (site.lon ?? undefined);
    const patch = { name: fields.name.trim(), timezone: fields.timezone, ...(moved ? { lat: location?.lat ?? null, lon: location?.lon ?? null } : {}), ...(order ? { colonyOrder: ordered } : {}) };
    return save(() => update.mutateAsync({ groupId: group.id, siteId: site.id, patch, actor: actor() }));
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await store()) navigate(home);
  }
  const valid = Boolean(fields.name.trim()) && location !== undefined;
  useUnsaved(useChanged([fields, order && ordered]) && !busy, valid && online ? store : null);
  async function archive(archived: boolean) {
    if ((await save(() => setArchived.mutateAsync({ groupId: group.id, siteId: site.id, archived, actor: actor() }))) && archived) navigate(home);
  }

  return (
    <Screen title={site.name} eyebrow={t(site.archivedAt ? "archived" : "edit")} link={{ href: home, label: tm("allColonies") }}>
      <NeedsReception />
      <AppLink href={`${home}/timing/${site.id}`} className={action({ kind: "plain" })}>
        {t("timing")}
      </AppLink>
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <SiteFields fields={fields} onChange={setFields} />
        {colonies.length > 1 && <ColonyOrder colonies={colonies} order={ordered} onChange={setOrder} />}
        <button type="submit" className={action()} disabled={busy || !online || !valid}>
          {tm("save")}
        </button>
      </form>
      <button type="button" className={action({ kind: "plain" })} disabled={busy || !online || (inUse && !site.archivedAt)} onClick={() => leave(() => void archive(!site.archivedAt))}>
        {t(site.archivedAt ? "restore" : "archive")}
      </button>
      {!site.archivedAt && <p className="text-sm text-muted-foreground">{t(inUse ? "inUse" : "archiveHint")}</p>}
    </Screen>
  );
}
