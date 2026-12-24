"use client";

import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TRPCReactProvider } from "@/trpc/client";

const CLEAR = "calc(var(--toast-bottom) + env(safe-area-inset-bottom))";

/** All client-side providers, mounted once in the root layout. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <TRPCReactProvider>
        <TooltipProvider>
          {children}
          {/* At the bottom, or above the bar a screen has there. */}
          <Toaster position="bottom-center" offset={{ bottom: CLEAR }} mobileOffset={{ bottom: CLEAR, left: 16, right: 16 }} visibleToasts={3} />
        </TooltipProvider>
      </TRPCReactProvider>
    </ThemeProvider>
  );
}
