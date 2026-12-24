/** Where the brood is, worked out from the order of a hive's parts and its queen excluder. */
import type { AssetKind, Role } from "./types";

/** What a box shows: brood throughout, an arch with stores above it, the top of a nest that starts in the box below, or none. */
export type Nest = "full" | "arch" | "dome" | "none";

/**
 * The nest in each part, from the bottom up. With an excluder, the queen lays in
 * every box below it. Without one, the nest fills the bottom box and reaches
 * into the second; what is above holds honey.
 */
export function nestsOf(parts: { id: string; asset: { kind: AssetKind } }[], excluderBelow: string | null): Nest[] {
  const isBox = (p: (typeof parts)[number]) => p.asset.kind === "box";
  const excluder = parts.findIndex((p) => p.id === excluderBelow);
  if (parts.slice(0, Math.max(0, excluder)).some(isBox)) return parts.map((p, i) => (isBox(p) && i < excluder ? "full" : "none"));
  const boxes = parts.filter(isBox);
  return parts.map((p) => {
    if (p === boxes[0]) return boxes.length === 1 ? "arch" : "full";
    return p === boxes[1] ? "dome" : "none";
  });
}

/** What a part is for, given its nest. */
export function roleOf(kind: AssetKind, nest: Nest): Role | null {
  if (kind !== "box" && kind !== "flowSuper") return null;
  return nest === "none" ? "honey" : "brood";
}
