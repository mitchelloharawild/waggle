"use client";

import { useEffect, useState } from "react";
import type { PhomemoTransport } from "phomemo-protocol/serial";
import { knownPort, printer, PrinterError, usePrinterState, webSerial, type Port } from "@/lib/labels/printer";
import { usePrinterSettings } from "@/lib/labels/settings";

/** Connecting to the printer, with what went wrong last. */
export function useConnection() {
  const state = usePrinterState();
  const [{ device }, store] = usePrinterSettings();
  const [known, setKnown] = useState<Port | null>(null);
  const [problem, setProblem] = useState<PrinterError["reason"] | null>(null);

  useEffect(() => {
    const serial = webSerial();
    if (!serial || state !== "none") return;
    let alive = true;
    void knownPort(serial, device).then((port) => alive && setKnown(port));
    return () => {
      alive = false;
    };
  }, [state, device]);

  /** Resolves to whether a printer is ready. */
  async function attempt(open: () => Promise<string | null>): Promise<boolean> {
    setProblem(null);
    try {
      const chosen = await open();
      if (chosen) store({ device: chosen });
      return chosen !== null;
    } catch (e) {
      setKnown(null);
      setProblem(e instanceof PrinterError ? e.reason : "OPEN");
      return false;
    }
  }
  return {
    state,
    problem,
    connect: (transport: PhomemoTransport) => attempt(() => printer.connect(webSerial()!, transport)),
    /** One tap, without the picker. Null when no printer used before can be reached this way. */
    reconnect: known && (() => attempt(() => printer.reconnect(known))),
  };
}
export type Connection = ReturnType<typeof useConnection>;
