import type { Metadata } from "next";
import { HiveApp } from "@/components/app/hive-app";

export const metadata: Metadata = {
  // Group and tag addresses are secrets: keep them out of search engines and referrers.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** Served for /groups/** and /t/** (next.config.ts), and by the service worker for every app address. */
export default function Shell() {
  return <HiveApp />;
}
