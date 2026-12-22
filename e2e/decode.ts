import type { Page } from "@playwright/test";
import jsQR from "jsqr";

/** Read the QR code in a picture of the page. */
export async function decode(page: Page, png: Buffer): Promise<string | undefined> {
  const { data, width, height } = await page.evaluate(async (src) => {
    const bitmap = await createImageBitmap(await (await fetch(src)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return { data: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data], width: bitmap.width, height: bitmap.height };
  }, `data:image/png;base64,${png.toString("base64")}`);
  return jsQR(new Uint8ClampedArray(data), width, height)?.data;
}
