import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rasterizeMonochrome } from "phomemo-protocol";
import { knownPort, OPEN_MS, Printer, SEND_MS, type Port, type Serial } from "./printer";
import { turned } from "./draw";

/** A port that keeps what it is sent, one list for each label. */
function fakePort({ open = async () => {}, write = async () => {} }: { open?: () => Promise<void>; write?: () => Promise<void> } = {}) {
  const labels: number[][] = [];
  const listeners: (() => void)[] = [];
  const port = {
    closed: 0,
    opened: 0,
    open: async () => {
      await open();
      port.opened++;
    },
    close: async () => void port.closed++,
    getInfo: () => ({ bluetoothServiceClassId: "x" }),
    addEventListener: (_: string, listener: () => void) => void listeners.push(listener),
    // Closing its stream gives a new one, as in a browser.
    get writable() {
      const label: number[] = [];
      return new WritableStream<Uint8Array>({
        async write(chunk) {
          await write();
          label.push(...chunk);
        },
        close: () => void labels.push(label),
      });
    },
  } satisfies Port & Record<string, unknown>;
  return { port, labels, unplug: () => listeners.forEach((l) => l()) };
}
const serialOf = (requestPort: Serial["requestPort"], ports: Port[] = []): Serial => ({ requestPort, getPorts: async () => ports });
const bitmap = rasterizeMonochrome({ width: 16, height: 2, data: new Uint8ClampedArray(16 * 2 * 4) });
const options = { deviceModel: "M110", darkness: 8, speed: 5, paperType: 10 } as const;
const never = () => new Promise<void>(() => {});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a printer", () => {
  it("connects and takes one label at a time", async () => {
    const { port, labels } = fakePort();
    const printer = new Printer();
    expect(await printer.connect(serialOf(async () => port), "bluetooth")).toBe("bluetooth");
    expect(printer.getState()).toBe("ready");
    await printer.send(bitmap, options);
    await printer.send(bitmap, options);
    expect(labels).toHaveLength(2);
    expect(labels[0].slice(0, 19)).toEqual([27, 78, 13, 5, 27, 78, 4, 8, 31, 17, 10, 29, 118, 48, 0, 2, 0, 2, 0]);
  });

  it("filters for Bluetooth, unless USB is asked for", async () => {
    const asked: unknown[] = [];
    const serial = serialOf(async (o) => {
      asked.push(o);
      return fakePort().port;
    });
    await new Printer().connect(serial, "bluetooth");
    await new Printer().connect(serial, "usb");
    expect([Boolean(asked[0]), asked[1]]).toEqual([true, undefined]);
  });

  it("takes closing the picker as no error, and anything else as one", async () => {
    const printer = new Printer();
    const fail = (name: string) => serialOf(async () => Promise.reject(new DOMException("", name)));
    expect(await printer.connect(fail("NotFoundError"), "bluetooth")).toBeNull();
    await expect(printer.connect(fail("SecurityError"), "bluetooth")).rejects.toMatchObject({ reason: "OPEN" });
    expect(printer.getState()).toBe("none");
  });

  it("gives up after 10 seconds, and closes a port that opens later", async () => {
    let answer = () => {};
    const { port } = fakePort({ open: () => new Promise((resolve) => (answer = resolve)) });
    const printer = new Printer();
    const connecting = expect(printer.connect(serialOf(async () => port), "bluetooth")).rejects.toMatchObject({ reason: "TIMEOUT" });
    await vi.advanceTimersByTimeAsync(OPEN_MS - 1);
    expect(printer.getState()).toBe("connecting");
    await vi.advanceTimersByTimeAsync(1);
    await connecting;
    expect(printer.getState()).toBe("none");
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect([port.opened, port.closed]).toEqual([1, 1]);
  });

  it("lets go of a printer that stops taking data, or fails", async () => {
    for (const write of [never, async () => Promise.reject(new DOMException("", "NetworkError"))]) {
      const { port, labels } = fakePort({ write });
      const printer = new Printer();
      await printer.reconnect(port);
      const sending = expect(printer.send(bitmap, options)).rejects.toMatchObject({ reason: "LOST" });
      await vi.advanceTimersByTimeAsync(SEND_MS + 1000);
      await sending;
      expect([printer.getState(), port.closed, labels.length]).toEqual(["none", 1, 0]);
    }
  });

  it("notices when it is unplugged", async () => {
    const { port, unplug } = fakePort();
    const printer = new Printer();
    await printer.reconnect(port);
    unplug();
    expect(printer.getState()).toBe("none");
    await expect(printer.send(bitmap, options)).rejects.toMatchObject({ reason: "LOST" });
  });

  it("is found again without the picker, but never asked for on Android", async () => {
    const { port } = fakePort();
    const getPorts = vi.fn(async () => [port]);
    const serial = { ...serialOf(async () => port), getPorts };
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/140" });
    expect(await knownPort(serial, "bluetooth")).toBe(port);
    expect(await knownPort(serial, "1_2")).toBeNull();
    expect(await knownPort(serial, null)).toBeNull();
    getPorts.mockClear();
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile" });
    expect(await knownPort(serial, "bluetooth")).toBeNull();
    expect(getPorts).not.toHaveBeenCalled();
  });
});

it("turns a picture a quarter clockwise", () => {
  // Three wide and two high, each pixel with its own value.
  const pixels = [1, 2, 3, 4, 5, 6];
  const { width, height, data } = turned({ width: 3, height: 2, data: Uint8ClampedArray.from(pixels.flatMap((v) => [v, v, v, 255])) });
  expect([width, height, [...data].filter((_, i) => i % 4 === 0)]).toEqual([2, 3, [4, 1, 5, 2, 6, 3]]);
});
