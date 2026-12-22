/** Finding parts and their tags. Pure. */
import { nextCode } from "@/lib/hive/resolve";
import type { AssetKind, AssetRow, Depth, HiveState, TagRow } from "@/lib/hive/types";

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

export interface PartForm {
  kind: AssetKind;
  typeId: string;
  code: string;
  frames: number | null;
  depth: Depth | null;
}

/** Whether a kind of part is measured in frames, and in depth. */
export const measured = (kind: AssetKind, stingless: boolean) => ({
  frames: !stingless && (kind === "box" || kind === "flowSuper"),
  depth: !stingless && kind === "box",
});

/** A new part like the last one of its kind and hive type. */
export function startingPart(assets: AssetRow[], kind: AssetKind, typeId: string): PartForm {
  const like = assets.findLast((a) => a.kind === kind && a.typeId === typeId);
  return { kind, typeId, code: nextCode(assets), frames: like?.frames ?? null, depth: like?.depth ?? null };
}
