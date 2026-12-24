"use client";

/** The label printer of this phone, the same for every group on it. */
import { useMemo, useSyncExternalStore } from "react";
import { DEVICE_MODELS, mmToDots, PAPER_TYPE, type DeviceModel, type PaperType } from "phomemo-protocol";
import { z } from "zod";
import type { LabelSize } from "./layout";

const KEY = "beekeep:printer";
const CHANGED = "beekeep:printer-changed";
/** For a browser that refuses to store anything. */
let memory: string | null = null;

/** Sides a label may have, in millimetres. */
export const MIN_SIDE = 10;
export const MAX_SIDE = 200;
/**
 * How wide the print head is, and the widest label the printer takes, in millimetres.
 * The backing is wider still. A row longer than the head does not print, so a label
 * wider than the head keeps a blank edge.
 */
const WIDTHS: Record<DeviceModel, { head: number; label: number }> = {
  M110: { head: 48, label: 50 },
  M120: { head: 48, label: 50 },
  M220: { head: 72, label: 80 },
  M02: { head: 48, label: 48 },
  M02Pro: { head: 48, label: 48 },
  M02S: { head: 48, label: 48 },
  T02: { head: 48, label: 48 },
};
export const widestLabel = (model: DeviceModel) => WIDTHS[model].label;
/** Labels sold for Phomemo printers, across the roll and along it. The first is the default. */
export const LABEL_SIZES = [
  { widthMm: 30, heightMm: 20 },
  { widthMm: 40, heightMm: 30 },
  { widthMm: 50, heightMm: 70 },
];

const side = z.number().min(MIN_SIDE).max(MAX_SIDE);
const schema = z.object({
  model: z.enum(Object.keys(DEVICE_MODELS) as [DeviceModel, ...DeviceModel[]]),
  darkness: z.number(),
  speed: z.number(),
  paperType: z.custom<PaperType>((v) => Object.values(PAPER_TYPE).includes(v as PaperType)),
  /** Across the roll, and along it. */
  widthMm: side,
  heightMm: side,
  /** The label is read along the roll, so it leaves the printer on its side. */
  turned: z.boolean(),
  /** The kind of device connected last. */
  device: z.string().nullable(),
});
export type PrinterSettings = z.infer<typeof schema>;

/** What a model starts with. The M02 family has paper of one width and no settings of its own. */
export function settingsFor(model: DeviceModel): Omit<PrinterSettings, "device"> {
  const { darkness, speed, defaultPaperType, fixedPaperWidthMm } = DEVICE_MODELS[model];
  const [{ widthMm, heightMm }] = LABEL_SIZES;
  return {
    model,
    darkness: darkness?.default ?? 0,
    speed: speed?.default ?? 0,
    paperType: defaultPaperType ?? PAPER_TYPE.continuous,
    widthMm: fixedPaperWidthMm ?? widthMm,
    heightMm: fixedPaperWidthMm ? 30 : heightMm,
    turned: false,
  };
}
const DEFAULT: PrinterSettings = { ...settingsFor("M110"), device: null };

/** The part of a label that can be printed, as it is read. */
export function printableSize({ model, widthMm, heightMm, turned }: Pick<PrinterSettings, "model" | "widthMm" | "heightMm" | "turned">): LabelSize {
  const across = mmToDots(Math.min(widthMm, WIDTHS[model].head), model);
  const along = mmToDots(heightMm, model);
  return { width: turned ? along : across, height: turned ? across : along, dotsPerMm: DEVICE_MODELS[model].dpi / 25.4 };
}

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}
/** Settings from before `turned` had the size as the label is read, so a turned one had its height across the roll. */
const before = schema.omit({ turned: true }).extend({ sideways: z.boolean() }).transform(({ sideways, ...rest }): PrinterSettings => {
  const { widthMm, heightMm, model } = rest;
  // One that could not go in that way was most likely typed as it lies on the roll.
  const swap = sideways && heightMm <= widestLabel(model);
  return { ...rest, turned: sideways, widthMm: Math.min(swap ? heightMm : widthMm, widestLabel(model)), heightMm: swap ? widthMm : heightMm };
});
export function parse(raw: string | null): PrinterSettings {
  try {
    return z.union([schema, before]).parse(JSON.parse(raw ?? "null"));
  } catch {
    return DEFAULT;
  }
}
function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
function store(change: Partial<PrinterSettings>) {
  const text = JSON.stringify({ ...parse(read()), ...change });
  try {
    window.localStorage.setItem(KEY, text);
  } catch {
    memory = text;
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function usePrinterSettings(): [PrinterSettings, typeof store] {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return [useMemo(() => parse(raw), [raw]), store];
}
