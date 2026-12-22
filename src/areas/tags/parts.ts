/** Finding parts and their tags. Pure. */
import type { AssetRow, HiveState, TagRow } from "@/lib/hive/types";

/** Parts with a number, however many zeros were typed. Parts still in use somewhere come first. */
export function partsNumbered(assets: AssetRow[], typed: string): AssetRow[] {
  const plain = (code: string) => code.trim().toLowerCase().replace(/^0+(?=.)/, "");
  return assets.filter((a) => plain(a.code) === plain(typed)).sort((a, b) => Number(a.status === "retired") - Number(b.status === "retired"));
}

export interface TaggedPart {
  tag: TagRow;
  asset: AssetRow | null;
}

/** Tags in use, by the number of their part, blank ones last. */
export function activeTags(hive: Pick<HiveState, "tags" | "assets">): TaggedPart[] {
  return hive.tags
    .filter((tag) => !tag.revokedAt)
    .map((tag) => ({ tag, asset: hive.assets.find((a) => a.id === tag.assetId) ?? null }))
    .sort((a, b) => Number(!a.asset) - Number(!b.asset) || (a.asset?.code ?? "").localeCompare(b.asset?.code ?? "", undefined, { numeric: true }));
}

/** Parts without a working tag. Retired ones need none. */
export function untagged(hive: Pick<HiveState, "tags" | "assets">): AssetRow[] {
  const tagged = new Set(hive.tags.flatMap((tag) => (tag.assetId && !tag.revokedAt ? [tag.assetId] : [])));
  return hive.assets.filter((a) => !tagged.has(a.id) && a.status !== "retired");
}
