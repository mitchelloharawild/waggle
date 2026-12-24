"use client";

/** Draws labels: on a canvas, one pixel to a printer dot, for a Phomemo printer, and measures text for both. */
import { useEffect, useState } from "react";
import { rasterizeMonochrome, type MonochromeBitmap, type RGBAImage } from "phomemo-protocol";
import { placeLabel, type LabelContent, type LabelQr, type LabelSize, type Measure, type PlacedLabel } from "./layout";

const font = (size: number) => `700 ${size}px ${getComputedStyle(document.body).fontFamily}`;

/** Widths in the label's font, once that is loaded. */
let loading: Promise<Measure> | null = null;
const loadMeasure = () =>
  (loading ??= (async () => {
    await document.fonts.load(font(20)).catch(() => {});
    const context = document.createElement("canvas").getContext("2d")!;
    return (text, size) => {
      context.font = font(size);
      return context.measureText(text).width;
    };
  })());
export function useMeasure(): Measure | null {
  const [measure, setMeasure] = useState<Measure | null>(null);
  useEffect(() => {
    let alive = true;
    void loadMeasure().then((m) => alive && setMeasure(() => m));
    return () => {
      alive = false;
    };
  }, []);
  return measure;
}

/** The dark modules as rectangles, one for each run in a row. */
export function darkRuns({ x, y, modules, dots, dark }: LabelQr): { x: number; y: number; width: number; height: number }[] {
  const runs = [];
  for (let row = 0; row < modules; row++) {
    for (let from = 0; from < modules; from++) {
      let to = from;
      while (to < modules && dark[row * modules + to]) to++;
      if (to > from) runs.push({ x: x + from * dots, y: y + row * dots, width: (to - from) * dots, height: dots });
      from = to;
    }
  }
  return runs;
}

async function logoImage({ art: { box, markup }, width, height }: NonNullable<PlacedLabel["logo"]>): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.join(" ")}">${markup}</svg>`)}`;
  await image.decode();
  return image;
}

export async function drawLabel(canvas: HTMLCanvasElement, content: LabelContent, size: LabelSize): Promise<void> {
  const placed = placeLabel(content, size, await loadMeasure());
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!placed || !context) throw new Error("The label cannot be drawn");
  const logo = placed.logo && (await logoImage(placed.logo));
  // Nothing waits from here on, so two drawings on one canvas do not mix.
  canvas.width = size.width;
  canvas.height = size.height;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size.width, size.height);
  if (placed.logo && logo) context.drawImage(logo, placed.logo.x, placed.logo.y, placed.logo.width, placed.logo.height);
  context.fillStyle = "#000";
  for (const r of [...darkRuns(placed.qr), ...placed.rules]) context.fillRect(r.x, r.y, r.width, r.height);
  for (const line of placed.lines) {
    context.font = font(line.size);
    context.fillText(line.text, line.x, line.baseline);
  }
}

/** A picture turned a quarter clockwise. */
export function turned({ width, height, data }: RGBAImage): RGBAImage {
  const from = new Uint32Array(Uint8ClampedArray.from(data).buffer);
  const to = new Uint32Array(from.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[x * height + (height - 1 - y)] = from[y * width + x];
  return { width: height, height: width, data: new Uint8ClampedArray(to.buffer) };
}

/** `sideways`: the label leaves the printer on its side, so its height goes across the roll. */
export async function labelBitmap(content: LabelContent, size: LabelSize, sideways: boolean): Promise<MonochromeBitmap> {
  const canvas = document.createElement("canvas");
  await drawLabel(canvas, content, size);
  const image = canvas.getContext("2d")!.getImageData(0, 0, size.width, size.height);
  return rasterizeMonochrome(sideways ? turned(image) : image);
}
