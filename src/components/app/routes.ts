import type { ComponentType } from "react";

/** One screen of a group. `:name` parts of the path arrive as params. */
export interface AppRoute {
  /** Relative to /groups/{groupId}, for example "colonies/:colonyId/inspect". */
  path: string;
  screen: ComponentType<{ params: Record<string, string> }>;
}

/** Find the screen for a path. Fixed words win over params, so "colonies/new" beats "colonies/:colonyId". */
export function matchRoute(routes: AppRoute[], path: string): { route: AppRoute; params: Record<string, string> } | null {
  const parts = path.split("/").filter(Boolean);
  let best: { route: AppRoute; params: Record<string, string>; fixed: number } | null = null;
  for (const route of routes) {
    const pattern = route.path.split("/").filter(Boolean);
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let fixed = 0;
    const matches = pattern.every((p, i) => {
      if (p.startsWith(":")) {
        params[p.slice(1)] = decodeURIComponent(parts[i]);
        return true;
      }
      fixed++;
      return p === parts[i];
    });
    if (matches && (!best || fixed > best.fixed)) best = { route, params, fixed };
  }
  return best && { route: best.route, params: best.params };
}
