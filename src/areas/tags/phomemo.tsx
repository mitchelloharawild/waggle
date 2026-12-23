"use client";

/** Printing labels straight to a Phomemo printer: connecting it, its settings, and sending the labels. */
import { useTranslations } from "next-intl";
import { DEVICE_MODELS, mmToDots, PAPER_TYPE, type DeviceModel } from "phomemo-protocol";
import { useEffect, useRef, useState } from "react";
import { SelectField, TextField } from "@/areas/gear/fields";
import { action, CollapsedSection } from "@/components/hive/screen";
import { Checkbox } from "@/components/ui/checkbox";
import { drawLabel, labelBitmap, type LabelContent, type LabelSize } from "@/lib/labels/draw";
import { placeLabel } from "@/lib/labels/layout";
import { printer } from "@/lib/labels/printer";
import { LABEL_SIZES, MAX_SIDE, MIN_SIDE, settingsFor, usePrinterSettings } from "@/lib/labels/settings";
import { cn } from "@/lib/utils";
import { useConnection, type Connection } from "./connection";

export interface PhomemoTag {
  id: string;
  url: string;
  code: string | null;
}

export function PhomemoLabels({ tags }: { tags: PhomemoTag[] }) {
  const t = useTranslations("tags.phomemo");
  const print = useTranslations("tags.print");
  const connection = useConnection();
  const [setup] = usePrinterSettings();
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [ended, setEnded] = useState<"done" | "stopped" | "lost" | null>(null);
  const [stopping, setStopping] = useState(false);
  const stop = useRef(false);
  // Leaving the screen ends the run after the label being sent.
  useEffect(() => () => void (stop.current = true), []);

  const { model, widthMm, heightMm, sideways, darkness, speed, paperType } = setup;
  const size: LabelSize = { width: mmToDots(widthMm, model), height: mmToDots(heightMm, model), dotsPerMm: DEVICE_MODELS[model].dpi / 25.4 };
  const contentOf = ({ url, code }: PhomemoTag): LabelContent => ({ url, code, hint: print("line"), blank: print("numberLine") });
  // The addresses are all of one length, so one label speaks for all.
  const placed = placeLabel(tags[0].url, size.width, size.height, size.dotsPerMm);
  const left = tags.filter((tag) => !sent.has(tag.id));
  const next = left.length ? left : tags;

  async function send(list: PhomemoTag[]) {
    stop.current = false;
    setStopping(false);
    setEnded(null);
    // Everything was sent before, so this starts over.
    let taken = left.length ? sent : new Set<string>();
    setRun({ done: 0, total: list.length });
    const awake = await navigator.wakeLock?.request("screen").catch(() => null);
    let result: "done" | "stopped" | "lost" = "done";
    for (const [i, tag] of list.entries()) {
      if (stop.current) {
        result = "stopped";
        break;
      }
      try {
        await printer.send(await labelBitmap(contentOf(tag), size, sideways), { deviceModel: model, darkness, speed, paperType });
      } catch {
        result = "lost";
        break;
      }
      taken = new Set([...taken, tag.id]);
      setSent(taken);
      setRun({ done: i + 1, total: list.length });
    }
    void awake?.release().catch(() => {});
    setRun(null);
    setEnded(result);
  }

  if (run) {
    return (
      <>
        <p role="status" className="text-lg font-bold">
          {t(stopping ? "stopping" : "progress", run)}
        </p>
        <button
          type="button"
          disabled={stopping}
          className={action()}
          onClick={() => {
            stop.current = true;
            setStopping(true);
          }}
        >
          {t("stop")}
        </button>
      </>
    );
  }
  return (
    <>
      <PrinterSetup />
      {!placed && <p className="font-bold text-problem">{t("tooSmall")}</p>}
      {placed && !placed.area && <p className="font-bold text-problem">{t("noText")}</p>}
      <p role="status" className={cn("font-bold", ended === "lost" && "text-problem", !ended && "sr-only")}>
        {ended && t(ended, { count: sent.size, total: tags.length })}
      </p>
      {connection.state === "ready" ? (
        <>
          <button type="button" disabled={!placed} className={action()} onClick={() => void send(next)}>
            {t(left.length === 0 ? "again" : left.length < tags.length ? "rest" : "print", { count: next.length })}
          </button>
          {left.length === tags.length && tags.length > 1 && (
            <button type="button" disabled={!placed} className={action({ kind: "plain" })} onClick={() => void send([tags[0]])}>
              {t("first")}
            </button>
          )}
          {left.length > 0 && left.length < tags.length && (
            <button
              type="button"
              className={action({ kind: "plain" })}
              onClick={() => {
                setSent(new Set());
                setEnded(null);
              }}
            >
              {t("startOver")}
            </button>
          )}
          <button type="button" className={action({ kind: "quiet" })} onClick={() => void printer.disconnect()}>
            {t("disconnect")}
          </button>
        </>
      ) : (
        <ConnectButtons connection={connection} />
      )}
      {placed && (
        <section aria-label={print("preview")} className="flex flex-wrap justify-center gap-2 rounded-[14px] border bg-card p-3">
          {tags.map((tag) => (
            <LabelPicture key={tag.id} content={contentOf(tag)} size={size} name={print("code", { code: tag.code ?? print("blank") })} />
          ))}
        </section>
      )}
    </>
  );
}

/** A label dot by dot, as it will be printed. */
function LabelPicture({ content: { url, code, hint, blank }, size: { width, height, dotsPerMm }, name }: { content: LabelContent; size: LabelSize; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // The size was checked before, so this fails only without a canvas.
    void drawLabel(canvas.current!, { url, code, hint, blank }, { width, height, dotsPerMm }).catch(() => {});
  }, [url, code, hint, blank, width, height, dotsPerMm]);
  return <canvas ref={canvas} data-label role="img" aria-label={name} width={width} height={height} className="h-auto max-w-full bg-white" style={{ width: `${width / dotsPerMm}mm` }} />;
}

function ConnectButtons({ connection: { state, problem, connect, reconnect } }: { connection: Connection }) {
  const t = useTranslations("tags.phomemo");
  const busy = state === "connecting";
  const plain = cn(action({ kind: "plain" }), "flex-1");
  return (
    <>
      {problem && (
        <p role="alert" className="font-bold text-problem">
          {t(problem)}
        </p>
      )}
      <button type="button" disabled={busy} className={action()} onClick={() => void (reconnect ?? (() => connect("bluetooth")))()}>
        {t(busy ? "connecting" : reconnect ? "reconnect" : "connect")}
      </button>
      <p className="text-sm text-muted-foreground">{t("pair")}</p>
      <div className="flex gap-2.5">
        {reconnect && (
          <button type="button" disabled={busy} className={plain} onClick={() => void connect("bluetooth")}>
            {t("other")}
          </button>
        )}
        <button type="button" disabled={busy} className={plain} onClick={() => void connect("usb")}>
          {t("usb")}
        </button>
      </div>
    </>
  );
}

function PrinterSetup() {
  const t = useTranslations("tags.phomemo");
  const [setup, store] = usePrinterSettings();
  const [open, setOpen] = useState(false);
  const { widthMm, heightMm, sideways } = setup;
  const isUsual = LABEL_SIZES.some((s) => s.widthMm === widthMm && s.heightMm === heightMm);
  const [custom, setCustom] = useState(!isUsual);
  const model = DEVICE_MODELS[setup.model];
  /** The side that follows from the width of the paper. */
  const fixed = model.fixedPaperWidthMm === null ? null : sideways ? "heightMm" : "widthMm";
  const sizeName = (s: { widthMm: number; heightMm: number }) => t("size", { width: s.widthMm, height: s.heightMm });
  return (
    <CollapsedSection title={t("setup")} summary={t("summary", { model: model.label, size: sizeName(setup) })} open={open} onToggle={() => setOpen(!open)}>
      <div className="flex flex-col gap-3">
        <SelectField
          label={t("model")}
          value={setup.model}
          onChange={(key) => {
            store(settingsFor(key as DeviceModel));
            setCustom(false);
          }}
          options={Object.values(DEVICE_MODELS).map((m) => ({ value: m.model, label: t(`status.${m.status}`, { model: m.label }) }))}
        />
        {!fixed && (
          <SelectField
            label={t("labelSize")}
            value={custom ? "custom" : `${widthMm}x${heightMm}`}
            onChange={(value) => {
              const size = LABEL_SIZES.find((s) => `${s.widthMm}x${s.heightMm}` === value);
              setCustom(!size);
              if (size) store(size);
            }}
            options={[...LABEL_SIZES.map((s) => ({ value: `${s.widthMm}x${s.heightMm}`, label: sizeName(s) })), { value: "custom", label: t("custom") }]}
          />
        )}
        {(custom || fixed) &&
          (["widthMm", "heightMm"] as const).map(
            (side) => side !== fixed && <NumberField key={`${setup.model} ${side} ${sideways}`} label={t(side)} value={setup[side]} min={MIN_SIDE} max={MAX_SIDE} onChange={(value) => store({ [side]: value })} />,
          )}
        <label className="flex min-h-12 items-center gap-3">
          <Checkbox
            checked={sideways}
            // Paper of one width lies across the label when that is turned.
            onCheckedChange={(on) => store({ sideways: on === true, ...(fixed ? { widthMm: heightMm, heightMm: widthMm } : {}) })}
            className="size-6"
          />
          {t("sideways")}
        </label>
        {model.defaultPaperType !== null && (
          <SelectField
            label={t("paper")}
            value={String(setup.paperType)}
            onChange={(value) => store({ paperType: Object.values(PAPER_TYPE).find((type) => String(type) === value) })}
            options={(["gaps", "marks", "continuous"] as const).map((name) => ({ value: String(PAPER_TYPE[name]), label: t(`papers.${name}`) }))}
          />
        )}
        {(["darkness", "speed"] as const).map(
          (key) => model[key] && <NumberField key={`${setup.model} ${key}`} label={t(key)} hint={t("usually", { default: model[key].default })} value={setup[key]} min={model[key].min} max={model[key].max} onChange={(value) => store({ [key]: value })} />,
        )}
      </div>
    </CollapsedSection>
  );
}

/** Keeps what is typed, and passes it on when it is a whole number that can be used. */
function NumberField({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const t = useTranslations("tags.phomemo");
  const [typed, setTyped] = useState(String(value));
  const range = t("range", { min, max });
  return (
    <TextField
      label={label}
      hint={hint ? `${range} ${hint}` : range}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={typed}
      onChange={(text) => {
        setTyped(text);
        const number = Number(text);
        if (text && Number.isInteger(number) && number >= min && number <= max) onChange(number);
      }}
    />
  );
}
