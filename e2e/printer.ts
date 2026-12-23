/** A Phomemo printer that is not there: a Web Serial port that keeps every byte, and the labels read back from them. */
import { expect, type Page } from "@playwright/test";
import jsQR from "jsqr";

export type Behaviour =
  | "works"
  /** Someone closes the picker. */
  | "cancel"
  /** It never answers when it is opened. */
  | "silent"
  /** Another program has it. */
  | "taken";

interface FakePrinter {
  behaviour: Behaviour;
  /** Bytes of each label taken. */
  labels: number[][];
  /** Options given to each picker. */
  pickers: (object | null)[];
  /** Milliseconds for each label. */
  slow: number;
  /** Stops answering after this many labels. */
  dies: number;
  /** Allowed before, so it can be opened without the picker. */
  allowed: boolean;
}
declare global {
  interface Window {
    fakePrinter: FakePrinter;
  }
}

/** Call before the first page. Kept over reloads only as far as `allowed` goes. */
export async function fakePrinter(page: Page, options: Partial<FakePrinter> = {}) {
  await page.addInitScript((given) => {
    const it: FakePrinter = { behaviour: "works", labels: [], pickers: [], slow: 0, dies: Infinity, allowed: false, ...given };
    window.fakePrinter = it;
    const port = {
      open: async ({ baudRate }: { baudRate: number }) => {
        if (baudRate !== 128000) throw new Error("Wrong speed");
        if (it.behaviour === "silent") await new Promise(() => {});
        if (it.behaviour === "taken") throw new DOMException("In use", "NetworkError");
      },
      close: async () => {},
      getInfo: () => ({ bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb" }),
      addEventListener: () => {},
      get writable() {
        const label: number[] = [];
        return new WritableStream<Uint8Array>({
          start: () => {},
          write: async (chunk) => {
            if (it.labels.length >= it.dies) throw new DOMException("Gone", "NetworkError");
            label.push(...chunk);
          },
          close: async () => {
            if (it.slow) await new Promise((resolve) => setTimeout(resolve, it.slow));
            it.labels.push(label);
          },
        });
      },
    };
    const serial = {
      requestPort: async (o?: object) => {
        it.pickers.push(o ?? null);
        if (it.behaviour === "cancel") throw new DOMException("No port selected", "NotFoundError");
        it.allowed = true;
        return port;
      },
      getPorts: async () => (it.allowed ? [port] : []),
    };
    Object.defineProperty(Navigator.prototype, "serial", { configurable: true, get: () => serial });
  }, options);
}

export const setPrinter = (page: Page, change: Partial<FakePrinter>) => page.evaluate((c) => void Object.assign(window.fakePrinter, c), change);
export const pickers = (page: Page) => page.evaluate(() => window.fakePrinter.pickers);

export interface PrintedLabel {
  /** Dots. */
  width: number;
  height: number;
  /** One for each dot, row by row. */
  dark: boolean[];
  speed: number | null;
  darkness: number | null;
  paperType: number | null;
  /** What its QR code holds. */
  text: string | null;
}

/** Take the commands of one label apart, checking every byte that is not a dot. */
function readLabel(bytes: number[]): PrintedLabel {
  let at = 0;
  const take = (n: number) => bytes.slice(at, (at += n));
  const m110 = bytes[1] === 78;
  let settings: Pick<PrintedLabel, "speed" | "darkness" | "paperType"> = { speed: null, darkness: null, paperType: null };
  if (m110) {
    const head = take(11);
    settings = { speed: head[3], darkness: head[7], paperType: head[10] };
    expect(head).toEqual([27, 78, 13, head[3], 27, 78, 4, head[7], 31, 17, head[10]]);
  } else expect(take(9)).toEqual([27, 64, 27, 97, 0, 31, 17, 2, 4]);
  const rows: number[] = [];
  let bytesPerRow = 0;
  while (bytes[at] === 29) {
    const block = take(8);
    expect(block.slice(0, 4)).toEqual([29, 118, 48, 0]);
    bytesPerRow = block[4] + block[5] * 256;
    rows.push(...take(bytesPerRow * (block[6] + block[7] * 256)));
  }
  expect(bytes.slice(at)).toEqual(m110 ? [31, 240, 5, 0, 31, 240, 3, 0] : [27, 100, 2, 27, 100, 2, 31, 17, 8, 31, 17, 14, 31, 17, 7, 31, 17, 9]);
  const dark = rows.flatMap((b) => Array.from({ length: 8 }, (_, i) => Boolean(b & (128 >> i))));
  const [width, height] = [bytesPerRow * 8, rows.length / bytesPerRow];
  const pixels = Uint8ClampedArray.from(dark.flatMap((d) => (d ? [0, 0, 0, 255] : [255, 255, 255, 255])));
  return { width, height, dark, ...settings, text: jsQR(pixels, width, height)?.data ?? null };
}

/** The labels the printer has taken since the page was loaded. */
export const printedLabels = async (page: Page) => (await page.evaluate(() => window.fakePrinter.labels)).map(readLabel);
