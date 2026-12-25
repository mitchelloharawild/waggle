"use client";

/**
 * Moving between screens without asking the server, so it works out of
 * reception. Every screen is drawn by one static page (src/app/shell).
 */
import { useSyncExternalStore } from "react";
import { isAppPath } from "@/lib/app-path";
import { CHANGED, currentHref, leave, navigate } from "./history";

export { CHANGED, navigate };

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

/** The current path and query, or null before the browser takes over. */
export function useLocation(): URL | null {
  const href = useSyncExternalStore<string | null>(subscribe, currentHref, () => null);
  return href ? new URL(href) : null;
}

/** A link between screens. Other addresses load as usual. */
export function AppLink({ href, onClick, ...props }: React.ComponentProps<"a"> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || props.target) return;
        const url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin || !isAppPath(url.pathname)) return;
        e.preventDefault();
        leave(() => navigate(url.pathname + url.search + url.hash));
      }}
      {...props}
    />
  );
}
