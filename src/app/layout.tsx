import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { Analytics } from "@/components/analytics";
import { Providers } from "@/components/providers";
import { ServiceWorkerRegistration } from "@/components/pwa/service-worker-registration";
import { analyticsConfig } from "@/lib/analytics";
import { APP_NAME } from "@/lib/app-name";
import "./globals.css";

const atkinson = localFont({
  src: [
    { path: "../fonts/atkinson-400.woff2", weight: "400" },
    { path: "../fonts/atkinson-700.woff2", weight: "700" },
  ],
  variable: "--font-atkinson",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "Report what you found. Beehive inspections that start with a scan, and work out of reception.",
  applicationName: APP_NAME,
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
  icons: { icon: "/icons/icon-small.svg", apple: "/apple-touch-icon.png" },
  other: { "apple-mobile-web-app-capable": "yes" }, // iOS < 16.4 ignores the manifest
};

export const viewport: Viewport = {
  themeColor: "#F6B417",
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    <html
      lang={locale}
      className={`${atkinson.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider>
          <Providers>
            <main className="flex w-full flex-1 flex-col">{children}</main>
            <ServiceWorkerRegistration />
            <Suspense fallback={null}>
              <AnalyticsSlot />
            </Suspense>
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

/** Reads ANALYTICS_* at request time (not build time), so one image serves any config. */
async function AnalyticsSlot() {
  await connection();
  const config = analyticsConfig();
  return config ? <Analytics {...config} /> : null;
}
