"use client";

/** The connection to a Phomemo printer over Web Serial. One for the whole app, so it stays open between screens. */
import { useSyncExternalStore } from "react";
import { buildPrintCommands, type MonochromeBitmap, type PrintCommandOptions } from "phomemo-protocol";
import {
  getSerialDeviceId,
  openPhomemoSerialPort,
  requestPhomemoPort,
  writePrintCommands,
  type PhomemoTransport,
  type SerialLike,
  type SerialPortLike,
} from "phomemo-protocol/serial";

/** The parts of Web Serial used here, which lib.dom lacks. */
export interface Port extends SerialPortLike {
  close(): Promise<void>;
  addEventListener?(type: "disconnect", listener: () => void): void;
}
export interface Serial extends SerialLike<Port> {
  getPorts(): Promise<Port[]>;
}

export const OPEN_MS = 10_000;
/** A label takes well under a second to send. */
export const SEND_MS = 20_000;

/** TIMEOUT: it did not open in time. OPEN: it could not be opened. LOST: it stopped taking data. */
export class PrinterError extends Error {
  constructor(readonly reason: "TIMEOUT" | "OPEN" | "LOST") {
    super(reason);
  }
}

/** Settle as the promise does, or fail when it takes too long. */
async function within<T>(ms: number, promise: Promise<T>, reason: PrinterError["reason"]): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PrinterError(reason)), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export type PrinterState = "none" | "connecting" | "ready";

export class Printer {
  private port: Port | null = null;
  private state: PrinterState = "none";
  private listeners = new Set<() => void>();

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private become(state: PrinterState, port: Port | null = null) {
    this.port = port;
    this.state = state;
    for (const l of this.listeners) l();
  }

  /** Let someone choose a printer. Resolves to the kind of device, or null when nothing was chosen. */
  async connect(serial: Serial, transport: PhomemoTransport): Promise<string | null> {
    this.become("connecting");
    try {
      return await this.open(await requestPhomemoPort(serial, transport));
    } catch (e) {
      this.become("none");
      if ((e as DOMException).name === "NotFoundError") return null;
      throw e instanceof PrinterError ? e : new PrinterError("OPEN");
    }
  }

  /** Open a printer allowed before. */
  async reconnect(port: Port): Promise<string> {
    this.become("connecting");
    try {
      return await this.open(port);
    } catch (e) {
      this.become("none");
      throw e;
    }
  }

  private async open(port: Port): Promise<string> {
    const opening = openPhomemoSerialPort(port).catch((e: DOMException) => {
      // It is open already.
      if (e.name !== "InvalidStateError" || !port.writable) throw new PrinterError("OPEN");
    });
    try {
      await within(OPEN_MS, opening, "TIMEOUT");
    } catch (e) {
      // It may still open, which would block the next attempt.
      void opening.then(() => port.close()).catch(() => {});
      throw e;
    }
    port.addEventListener?.("disconnect", () => {
      if (this.port === port) this.become("none");
    });
    this.become("ready", port);
    return getSerialDeviceId(port);
  }

  async disconnect(): Promise<void> {
    const { port } = this;
    this.become("none");
    await port?.close().catch(() => {});
  }

  /** Send one label. Resolves when the printer has taken it, which does not mean it was printed. */
  async send(bitmap: MonochromeBitmap, options: PrintCommandOptions): Promise<void> {
    const { port } = this;
    let writer: WritableStreamDefaultWriter<Uint8Array> | undefined;
    try {
      if (!port?.writable) throw new PrinterError("LOST");
      writer = port.writable.getWriter();
      const writable = { getWriter: () => writer } as unknown as WritableStream<Uint8Array>;
      await within(SEND_MS, writePrintCommands({ open: port.open, getInfo: port.getInfo, writable }, buildPrintCommands(bitmap, options)), "LOST");
    } catch {
      void writer?.abort().catch(() => {});
      await Promise.race([this.disconnect(), new Promise((resolve) => setTimeout(resolve, 1000))]);
      throw new PrinterError("LOST");
    }
  }
}

export const printer = new Printer();
export const usePrinterState = () => useSyncExternalStore(printer.subscribe, printer.getState, (): PrinterState => "none");

/** Web Serial, where the browser has it. */
export const webSerial = (): Serial | null => (typeof navigator !== "undefined" && (navigator as { serial?: Serial }).serial) || null;

/**
 * The printer used last, if the browser still allows it. Never on Android: Chrome
 * there reads the paired devices once, so asking while Bluetooth is off leaves
 * the picker empty until Chrome starts again.
 */
export async function knownPort(serial: Serial, device: string | null): Promise<Port | null> {
  if (!device || /Android/i.test(navigator.userAgent)) return null;
  const ports = await serial.getPorts().catch((): Port[] => []);
  return ports.find((port) => getSerialDeviceId(port) === device) ?? null;
}
