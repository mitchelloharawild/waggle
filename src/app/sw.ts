/// <reference lib="webworker" />
/**
 * Service worker source, bundled to .sw/sw.js by scripts/build-sw.mjs and
 * served by src/app/sw.js/route.ts. Not a route itself.
 *
 * - All built files, icons and the app shell are precached, with no expiry.
 * - Every app address (/, /groups/**, /t/**) gets the shell from that cache, so
 *   a hive never opened on this phone still opens out of reception. Its data
 *   comes from IndexedDB, never from a cache here.
 * - Docs are network first; everything under /api goes to the network only.
 */
import type { PrecacheEntry, RouteMatchCallbackOptions, SerwistGlobalConfig } from "serwist";
import { CacheFirst, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist, StaleWhileRevalidate } from "serwist";
import { isAppPath } from "@/lib/app-path";
import { APP_NAME } from "@/lib/app-name";
import { sendPhotos } from "@/lib/client/photos";
import { announce, refreshSnapshot, renewSnapshots, sendQueue, SYNC_TAG } from "@/lib/client/sync";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    /** Replaced with the precache manifest (see src/app/sw.js/route.ts). */
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** Payload contract of a Web Push message (sent by src/lib/integrations/push.ts). */
export interface PushPayload {
  title: string;
  body: string;
  /** Opened when the notification is clicked; same-origin path or URL. */
  url: string;
  /** Notifications with the same tag replace each other. */
  tag?: string;
}

const sameOrigin = (url: URL) => url.origin === self.location.origin;
const day = 24 * 60 * 60;

const expire = (maxEntries: number, maxAgeSeconds: number) =>
  new ExpirationPlugin({ maxEntries, maxAgeSeconds, maxAgeFrom: "last-used" });

const isRsc = (request: Request) => request.headers.get("RSC") === "1";

const serwist: Serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { cleanupOutdatedCaches: true },
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    {
      matcher: ({ request, url }: RouteMatchCallbackOptions) =>
        sameOrigin(url) && request.mode === "navigate" && isAppPath(url.pathname),
      handler: async ({ event }) => (await serwist.matchPrecache("/shell")) ?? fetch((event as FetchEvent).request),
    },
    {
      matcher: ({ url }: RouteMatchCallbackOptions) => sameOrigin(url) && url.pathname.startsWith("/api/"),
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ url }: RouteMatchCallbackOptions) => sameOrigin(url) && url.pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({ cacheName: "next-static", plugins: [expire(256, 30 * day)] }),
    },
    {
      matcher: ({ request, url }: RouteMatchCallbackOptions) => sameOrigin(url) && isRsc(request),
      handler: new NetworkFirst({ cacheName: "pages-rsc", networkTimeoutSeconds: 4, plugins: [expire(64, 7 * day)] }),
    },
    {
      matcher: ({ request, url }: RouteMatchCallbackOptions) => sameOrigin(url) && request.mode === "navigate",
      handler: new NetworkFirst({ cacheName: "pages", networkTimeoutSeconds: 4, plugins: [expire(32, 7 * day)] }),
    },
    {
      matcher: ({ request, url }: RouteMatchCallbackOptions) =>
        sameOrigin(url) && ["style", "script", "image", "font", "manifest"].includes(request.destination),
      handler: new StaleWhileRevalidate({ cacheName: "static", plugins: [expire(128, 30 * day)] }),
    },
  ],
});

serwist.addEventListeners();

// A new version is not installed before it has a copy of each group it can read.
self.addEventListener("install", (event) => event.waitUntil(renewSnapshots()));

// Web Push --------------------------------------------------------------------

function parsePush(event: PushEvent): PushPayload {
  const fallback: PushPayload = { title: APP_NAME, body: "", url: "/" };
  if (!event.data) return fallback;
  try {
    const data = event.data.json() as Partial<PushPayload>;
    return {
      title: typeof data.title === "string" && data.title ? data.title : fallback.title,
      body: typeof data.body === "string" ? data.body : "",
      url: typeof data.url === "string" && data.url ? data.url : "/",
      tag: typeof data.tag === "string" && data.tag ? data.tag : undefined,
    };
  } catch {
    return { ...fallback, body: event.data.text() };
  }
}

self.addEventListener("push", (event) => {
  const payload = parsePush(event);
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data as { url?: string } | null)?.url ?? "/";
  let target = new URL(raw, self.location.origin);
  // Only ever open our own pages.
  if (!sameOrigin(target)) target = new URL("/", self.location.origin);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const exact = windows.find((c) => c.url === target.href);
      if (exact) return void (await exact.focus());
      const any = windows.find((c) => sameOrigin(new URL(c.url)));
      if (any) {
        const navigated = await any.navigate(target.href).catch(() => null);
        return void (await (navigated ?? any).focus());
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});

// Background Sync: send the queue when reception returns ----------------------

interface SyncEvent extends ExtendableEvent {
  readonly tag: string;
  readonly lastChance: boolean;
}

self.addEventListener("sync", ((event: SyncEvent) => {
  if (event.tag !== SYNC_TAG) return;
  event.waitUntil(
    sendQueue().then(async (result) => {
      for (const groupId of result.groupIds) {
        await refreshSnapshot(groupId);
        announce(groupId);
      }
      const photos = await sendPhotos();
      for (const groupId of photos.groupIds) {
        await refreshSnapshot(groupId);
        announce(groupId);
      }
      // Rejecting asks the browser to try again later.
      if (!(result.reached && photos.reached) && !event.lastChance) throw new Error("Changes are still waiting");
    }),
  );
}) as EventListener);
