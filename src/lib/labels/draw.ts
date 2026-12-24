"use client";

/** Draws labels on a canvas, one pixel to a printer dot, and turns them into what the printer gets. */
import { rasterizeMonochrome, type MonochromeBitmap, type RGBAImage } from "phomemo-protocol";
import { placeLabel, placeText, QUIET } from "./layout";

/** Everything is already in words. */
export interface LabelContent {
  url: string;
  /** Null for a blank tag. */
  code: string | null;
  hint: string;
  /** Before the line to write a number on. */
  blank: string;
}
export interface LabelSize {
  /** Dots. */
  width: number;
  height: number;
  dotsPerMm: number;
}

export async function drawLabel(canvas: HTMLCanvasElement, content: LabelContent, { width, height, dotsPerMm }: LabelSize): Promise<void> {
  const placed = placeLabel(content.url, width, height, dotsPerMm);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!placed || !context) throw new Error("The label cannot be drawn");
  const font = (size: number) => `700 ${size}px ${getComputedStyle(document.body).fontFamily}`;
  await document.fonts.load(font(20));
  canvas.width = width;
  canvas.height = height;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#000";
  const { x, y, modules, dots, dark } = placed.qr;
  dark.forEach((on, i) => {
    if (on) context.fillRect(x + ((i % modules) + QUIET) * dots, y + (Math.floor(i / modules) + QUIET) * dots, dots, dots);
  });
  if (!placed.area) return;
  const { lines, rule } = placeText(content, placed.area, dotsPerMm, (text, size) => {
    context.font = font(size);
    return context.measureText(text).width;
  });
  for (const line of lines) {
    context.font = font(line.size);
    context.fillText(line.text, line.x, line.baseline);
  }
  if (rule) context.fillRect(rule.x, rule.y, rule.width, rule.height);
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
