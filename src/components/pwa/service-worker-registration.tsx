"use client";

import { useEffect } from "react";
import { sendQueue } from "@/lib/client/sync";
import { serviceWorkerEnabled } from "./platform";

/** Registers the service worker, asks to keep stored data, and sends anything waiting when the app opens. */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (serviceWorkerEnabled() && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch((e) => console.warn("Service worker registration failed", e));
    }
    void navigator.storage?.persist?.().catch(() => {});
    const send = () => {
      if (navigator.onLine) void sendQueue().catch(() => {});
    };
    send();
    window.addEventListener("online", send);
    return () => window.removeEventListener("online", send);
  }, []);
  return null;
}
