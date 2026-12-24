"use client";

/** Labels to print: choose parts and blank tags, then a sheet of labels, one label at a time, or a Phomemo printer. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useAssetName } from "@/areas/inspect/text";
import { AppLink, navigate, useLocation } from "@/components/app/navigation";
import { useActor, useErrorMessage } from "@/components/group/group-context";
import { NumberRow } from "@/components/hive/answer-row";
import { action, Card, Screen } from "@/components/hive/screen";
import { Checkbox } from "@/components/ui/checkbox";
import { useHive } from "@/lib/client/hive-store";
import { darkRuns, useMeasure } from "@/lib/labels/draw";
import { placeLabel } from "@/lib/labels/layout";
import { webSerial } from "@/lib/labels/printer";
import { usePrinterSettings } from "@/lib/labels/settings";
import { cn } from "@/lib/utils";
import { useTRPC } from "@/trpc/client";
import { useLabelContent, type PrintableTag } from "./label-content";
import { activeTags, untagged } from "./parts";
import { PhomemoLabels } from "./phomemo";
import { PinField } from "./pin-field";
import { usePlace } from "./place";

/** Most tags the server makes at once. */
const MAX_NEW = 200;

export function PrintScreen() {
  const query = useLocation()?.searchParams;
  const tags = query?.get("tags");
  return tags ? <Labels key={tags} ids={tags.split(",")} /> : <Choose first={query?.get("asset") ?? null} />;
}

function Choose({ first }: { first: string | null }) {
  const t = useTranslations("tags.print");
  const { data, online, store } = useHive();
  const trpc = useTRPC();
  const queries = useQueryClient();
  const actor = useActor();
  const errorMessage = useErrorMessage();
  const name = useAssetName();
  const place = usePlace();
  const groupId = data.group.id;
  const existing = activeTags(data.hive);
  const without = untagged(data.hive);
  const unused = existing.filter((x) => !x.asset);
  const tagOf = (assetId: string) => existing.find((x) => x.asset?.id === assetId)?.tag;
  const assets = data.hive.assets.filter((a) => a.status !== "retired").sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(first ? [first] : without.map((a) => a.id)));
  const [oldBlanks, setOldBlanks] = useState(false);
  const [blank, setBlank] = useState(0);
  const [pin, setPin] = useState("");
  const picked = assets.filter((a) => chosen.has(a.id));
  const missing = picked.filter((a) => !tagOf(a.id));
  const count = picked.length + blank + (oldBlanks ? unused.length : 0);
  const create = useMutation(trpc.tags.create.mutationOptions({ onError: (e) => toast.error(errorMessage(e)) }));

  async function show() {
    let made: { id: string }[] = [];
    if (missing.length || blank) {
      try {
        made = await create.mutateAsync({ groupId, actor: actor(), pin: pin || null, tags: { assetIds: missing.map((a) => a.id), blank } });
      } catch {
        return;
      }
      await Promise.all([store.refresh(), queries.invalidateQueries({ queryKey: trpc.tags.printable.queryKey() })]);
    }
    const ids = [...picked.flatMap((a) => tagOf(a.id)?.id ?? []), ...(oldBlanks ? unused.map((x) => x.tag.id) : []), ...made.map((x) => x.id)];
    navigate(`/groups/${groupId}/tags/print?tags=${ids.join(",")}`);
  }
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };

  return (
    <Screen title={t("title")} link={{ href: `/groups/${groupId}/tags`, label: t("allTags") }}>
      {!online && <p>{t("offline")}</p>}
      <Card title={t("blanks")}>
        <p>{t("blanksHint")}</p>
        <NumberRow label={t("newBlanks")} value={blank} checked={blank > 0} plain max={MAX_NEW} onChange={setBlank} />
        {unused.length > 0 && (
          <label className="flex min-h-12 items-center gap-3">
            <Checkbox checked={oldBlanks} onCheckedChange={(on) => setOldBlanks(on === true)} className="size-6" />
            {t("oldBlanks", { count: unused.length })}
          </label>
        )}
      </Card>
      <Card title={t("parts")} aside={t("chosen", { count: picked.length })}>
        <div className="flex gap-2.5">
          <button type="button" className={cn(action({ kind: "plain" }), "flex-1")} onClick={() => setChosen(new Set(assets.map((a) => a.id)))}>
            {t("everything")}
          </button>
          <button type="button" className={cn(action({ kind: "plain" }), "flex-1")} onClick={() => setChosen(new Set())}>
            {t("nothing")}
          </button>
        </div>
        <ul className="flex flex-col divide-y">
          {assets.map((asset) => (
            <li key={asset.id}>
              <label className="flex min-h-14 items-center gap-3">
                <Checkbox checked={chosen.has(asset.id)} onCheckedChange={() => toggle(asset.id)} className="size-6" />
                <strong className="flex-1">{name(asset)}</strong>
                <span className="text-right text-sm text-muted-foreground">
                  {place(asset)}
                  {!tagOf(asset.id) && <span className="block">{t("noTag")}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Card>
      <PinField value={pin} onChange={setPin} />
      <button type="button" className={action()} disabled={!online || count === 0 || missing.length > MAX_NEW || create.isPending} onClick={() => void show()}>
        {t("show", { count })}
      </button>
    </Screen>
  );
}

const SIZES = ["sheet", "single"] as const;
type Size = (typeof SIZES)[number];
/** An A4 sheet of 21 labels, 63.5 by 38.1 mm (Avery L7160), or a roll of labels 57 by 32 mm. */
const PER_SHEET = 21;
const LABEL: Record<Size, { widthMm: number; heightMm: number }> = {
  sheet: { widthMm: 63.5, heightMm: 38.1 },
  single: { widthMm: 57, heightMm: 32 },
};
/** Paper has no dots. These are as fine as those of the label printers, which the layout is made for. */
const DOTS_PER_MM = 203 / 25.4;
const PAGE: Record<Size, string> = { sheet: "size: A4 portrait; margin: 0", single: "size: 57mm 32mm; margin: 0" };

function Labels({ ids }: { ids: string[] }) {
  const t = useTranslations("tags.print");
  const { data, online } = useHive();
  const trpc = useTRPC();
  const [{ device }] = usePrinterSettings();
  const serial = webSerial() !== null;
  // Someone who connected a printer before most likely wants it again.
  const [size, setSize] = useState<Size | "phomemo">(serial && device ? "phomemo" : "sheet");
  const list = useQuery({ ...trpc.tags.printable.queryOptions({ groupId: data.group.id }), enabled: online });
  const labels = ids.flatMap((id) => list.data?.find((x) => x.id === id) ?? []);
  return (
    <Screen title={t("ready", { count: labels.length || ids.length })} link={{ href: `/groups/${data.group.id}/tags`, label: t("allTags") }}>
      {labels.length === 0 ? (
        <p role="status">{t(list.isLoading ? "loading" : online && list.data ? "gone" : "offline")}</p>
      ) : (
        <>
          <div role="group" aria-label={t("size")} className="flex gap-2.5">
            {[...SIZES, ...(serial ? (["phomemo"] as const) : [])].map((s) => (
              <button key={s} type="button" aria-pressed={s === size} onClick={() => setSize(s)} className={cn(action({ kind: s === size ? "chosen" : "plain" }), "min-w-0 flex-1 px-2 leading-tight")}>
                {t(s)}
              </button>
            ))}
          </div>
          {!data.group.contactPhone && !data.group.registration && (
            <p className="text-sm text-muted-foreground">
              {t.rich("contact", {
                link: (text) => (
                  <AppLink href={`/groups/${data.group.id}/settings/group`} className="underline">
                    {text}
                  </AppLink>
                ),
              })}
            </p>
          )}
          {!serial && <p className="text-sm text-muted-foreground">{t("noSerial")}</p>}
          {size === "phomemo" ? <PhomemoLabels tags={labels} /> : <PaperLabels size={size} labels={labels} />}
        </>
      )}
      <AppLink href={`/groups/${data.group.id}/tags/print`} className={action({ kind: "plain" })}>
        {t("chooseOthers")}
      </AppLink>
    </Screen>
  );
}

/** Labels printed by the browser, on a sheet or one to a page. */
function PaperLabels({ size, labels }: { size: Size; labels: PrintableTag[] }) {
  const t = useTranslations("tags.print");
  const label = (tag: (typeof labels)[number]) => <Label key={tag.id} size={size} tag={tag} />;
  const sheets = Array.from({ length: Math.ceil(labels.length / PER_SHEET) }, (_, i) => labels.slice(i * PER_SHEET, (i + 1) * PER_SHEET));
  return (
    <>
      <p>{t(`${size}Hint`)}</p>
      <button type="button" className={action()} onClick={() => window.print()}>
        {t("print")}
      </button>
      <section aria-label={t("preview")} className="flex flex-wrap justify-center gap-2 rounded-[14px] border bg-card p-3">
        {labels.map(label)}
      </section>
      {createPortal(
        <div data-labels aria-hidden className="hidden bg-white print:block">
          <style>{`@page { ${PAGE[size]} } @media print { html, body { height: auto; min-height: 0; background: #fff } body > :not([data-labels]) { display: none !important } }`}</style>
          {size === "sheet"
            ? sheets.map((sheet, i) => (
                <div
                  key={i}
                  className="grid content-start break-after-page overflow-hidden last:break-after-auto"
                  style={{ width: "210mm", height: "296mm", padding: "15.1mm 7.2mm 0", gridTemplateColumns: "repeat(3, 63.5mm)", columnGap: "2.5mm" }}
                >
                  {sheet.map(label)}
                </div>
              ))
            : labels.map((tag) => (
                <div key={tag.id} className="break-after-page overflow-hidden last:break-after-auto" style={{ height: "31.9mm" }}>
                  {label(tag)}
                </div>
              ))}
        </div>,
        document.body,
      )}
    </>
  );
}

/** One label, black on white in both themes. */
function Label({ size, tag }: { size: Size; tag: PrintableTag }) {
  const t = useTranslations("tags.print");
  const contentOf = useLabelContent();
  const measure = useMeasure();
  const { widthMm, heightMm } = LABEL[size];
  const [width, height] = [widthMm, heightMm].map((mm) => Math.round(mm * DOTS_PER_MM));
  const placed = measure && placeLabel(contentOf(tag), { width, height, dotsPerMm: DOTS_PER_MM }, measure);
  return (
    <svg
      data-label
      role="img"
      aria-label={t("code", { code: tag.asset?.code ?? t("blank") })}
      viewBox={`0 0 ${width} ${height}`}
      className="block max-w-full flex-none bg-white font-bold text-black"
      style={{ width: `${widthMm}mm`, height: `${heightMm}mm` }}
    >
      {placed && (
        <>
          <path shapeRendering="crispEdges" d={darkRuns(placed.qr).map((r) => `M${r.x} ${r.y}h${r.width}v${r.height}h-${r.width}z`).join("")} />
          {placed.logo && (
            <svg x={placed.logo.x} y={placed.logo.y} width={placed.logo.width} height={placed.logo.height} viewBox={placed.logo.art.box.join(" ")} dangerouslySetInnerHTML={{ __html: placed.logo.art.markup }} />
          )}
          {placed.lines.map((line) => (
            <text key={line.baseline} x={line.x} y={line.baseline} fontSize={line.size}>
              {line.text}
            </text>
          ))}
          {placed.rules.map((r) => (
            <rect key={r.y} x={r.x} y={r.y} width={r.width} height={r.height} />
          ))}
        </>
      )}
    </svg>
  );
}
