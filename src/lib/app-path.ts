/** Whether the shell draws this path itself. Shared with the service worker. */
export function isAppPath(pathname: string): boolean {
  return pathname === "/" || pathname === "/groups" || pathname.startsWith("/groups/") || pathname.startsWith("/t/");
}
