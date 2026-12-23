"use client";

/** The label printer of this phone, the same for every group on it. */
import { useMemo, useSyncExternalStore } from "react";
import { DEVICE_MODELS, PAPER_TYPE, type DeviceModel, type PaperType } from "phomemo-protocol";
import { z } from "zod";

const KEY = "beekeep:printer";
const CHANGED = "beekeep:printer-changed";
/** For a browser that refuses to store anything. */
let memory: string | null = null;

/** Sides a label may have, in millimetres. */
export const MIN_SIDE = 10;
export const MAX_SIDE = 200;
/** Labels sold for Phomemo printers. The first is the default. */
export const LABEL_SIZES = [
  { widthMm: 30, heightMm: 20 },
  { widthMm: 40, heightMm: 30 },
];

const side = z.number().min(MIN_SIDE).max(MAX_SIDE);
const schema = z.object({
  model: z.enum(Object.keys(DEVICE_MODELS) as [DeviceModel, ...DeviceModel[]]),
  darkness: z.number(),
  speed: z.number(),
  paperType: z.custom<PaperType>((v) => Object.values(PAPER_TYPE).includes(v as PaperType)),
  widthMm: side,
  heightMm: side,
  /** The label leaves the printer on its side. */
  sideways: z.boolean(),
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
    sideways: false,
  };
}
const DEFAULT: PrinterSettings = { ...settingsFor("M110"), device: null };

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}
function parse(raw: string | null): PrinterSettings {
  try {
    return schema.parse(JSON.parse(raw ?? "null"));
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
