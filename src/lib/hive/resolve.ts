/** What a scan opens (SPEC: Scanning). */
import type { AssetRow, ColonyRow, HiveState, TagRow } from "./types";

export type ScanResult =
  | { kind: "colony"; tag: TagRow; asset: AssetRow; colony: ColonyRow }
  | { kind: "asset"; tag: TagRow; asset: AssetRow }
  | { kind: "blank"; tag: TagRow }
  | { kind: "revoked" }
  | { kind: "unknown" };

/** The colony a part is in now. */
export function colonyOf(state: Pick<HiveState, "placements" | "colonies">, assetId: string): ColonyRow | undefined {
  const placement = state.placements.find((p) => p.assetId === assetId && !p.toAt);
  return placement && state.colonies.find((c) => c.id === placement.colonyId);
}

/** Follow a tag to its asset, then to the asset's open placement. */
export function resolveScan(state: HiveState, token: string): ScanResult {
  const tag = state.tags.find((t) => t.token === token);
  if (!tag) return { kind: "unknown" };
  if (tag.revokedAt) return { kind: "revoked" };
  const asset = tag.assetId ? state.assets.find((a) => a.id === tag.assetId) : undefined;
  if (!asset) return { kind: "blank", tag };
  const colony = colonyOf(state, asset.id);
  return colony ? { kind: "colony", tag, asset, colony } : { kind: "asset", tag, asset };
}

/** The next free three-digit identifier. */
export function nextCode(assets: Pick<AssetRow, "code">[], skip = 0): string {
  const max = assets.reduce((n, a) => (/^\d+$/.test(a.code) ? Math.max(n, Number(a.code)) : n), 0);
  return String(max + 1 + skip).padStart(3, "0");
}

/** The frame count of the box a part sits flush on. Flow frames are wider: 6 fill an 8 frame box and 7 a 10 frame one. */
export function frameWidth(asset: Pick<AssetRow, "kind" | "frames">): number | null {
  if (asset.kind === "flowSuper") return (asset.frames ?? 6) >= 7 ? 10 : 8;
  return asset.kind === "box" ? asset.frames : null;
}

/** Boxes in one stack with different frame counts, which do not sit flush. */
export function mixedFrames(assets: Pick<AssetRow, "kind" | "frames">[]): number[] {
  const counts = new Set(assets.flatMap((a) => frameWidth(a) || []));
  return counts.size > 1 ? [...counts].sort((a, b) => a - b) : [];
}
