"use client";

/**
 * Moving between screens without asking the server, so it works out of
 * reception. Every screen is drawn by one static page (src/app/shell).
 */
import { useSyncExternalStore } from "react";
import { isAppPath } from "@/lib/app-path";

export const CHANGED = "beekeep:navigate";

/** Go to another screen of the app. */
export function navigate(href: string, opts: { replace?: boolean } = {}): void {
  if (opts.replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("popstate", listener);
  };
}

/** The current path and query, or null before the browser takes over. */
export function useLocation(): URL | null {
  const href = useSyncExternalStore<string | null>(
    subscribe,
    () => window.location.href,
    () => null,
  );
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
        navigate(url.pathname + url.search + url.hash);
      }}
      {...props}
    />
  );
}
