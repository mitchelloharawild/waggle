import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/app-name";

/**
 * Web app manifest, served at /manifest.webmanifest.
 *
 * `scope: "/"` covers /t/{token}, so on Android a tag scan opens the installed
 * app; `launch_handler` reuses an open window instead of stacking new ones.
 * (iOS ignores both: scans always open Safari. See ARCHITECTURE §3.)
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: "Report what you found. Beehive inspections that start with a scan, and work out of reception.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FFF9E8",
    theme_color: "#F6B417",
    categories: ["lifestyle", "productivity", "utilities"],
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
