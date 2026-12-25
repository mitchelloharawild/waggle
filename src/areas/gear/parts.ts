/** Parts being chosen for a hive: ones already registered, or new ones made on this phone. */
import { nanoid } from "nanoid";
import { DEFAULT_FRAMES, type DrawnPart } from "@/components/hive/hive-drawing";
import type { EventData } from "@/lib/hive/events";
import { nextCode } from "@/lib/hive/resolve";
import type { AssetKind, AssetRow, Depth, HiveDrawing, HiveTypeRow, Snapshot } from "@/lib/hive/types";
import { excluderAsset, stackParts, type StackPart } from "./changes";

/** A part going into a hive. `asset` is set for a new one. */
export type Picked = EventData<"box.added">["part"];
export type NewAsset = NonNullable<Picked["asset"]>;
/** What is needed to name and draw a part. */
export type PartInfo = Pick<AssetRow, "id" | "code" | "kind" | "typeId" | "frames" | "depth">;

export const BOX_KINDS: AssetKind[] = ["box", "flowSuper"];

/** Hives whose boxes come in named depths. */
const WITH_DEPTH: ReadonlySet<HiveDrawing> = new Set(["nuc", "mating", "langstroth", "flow", "long", "custom"]);

export interface Size {
  frames: number | null;
  depth: Depth | null;
}

/** Which measurements a hive type has, and what they start at. */
export function startingSize(drawing: HiveDrawing): Size {
  return { frames: DEFAULT_FRAMES[drawing] || null, depth: WITH_DEPTH.has(drawing) ? (drawing === "mating" ? "custom" : "deep") : null };
}

/** The frames and depth to store for a new part. */
export function sizeOf(kind: AssetKind, size: Size): Size {
  if (kind === "flowSuper") return { frames: 6, depth: "custom" };
  return kind === "box" ? size : { frames: null, depth: null };
}

export function pickedInfo(assets: AssetRow[], part: Picked): PartInfo {
  if (part.asset) return { ...part.asset, frames: part.asset.frames ?? null, depth: part.asset.depth ?? null };
  return assets.find((a) => a.id === part.assetId)!;
}

/** A new part with the next free number, counting new ones not saved yet. */
export function newPart(assets: Pick<AssetRow, "code">[], waiting: Picked[], kind: AssetKind, typeId: string, size: Size): Picked {
  const id = nanoid();
  const code = nextCode([...assets, ...waiting.flatMap((p) => p.asset ?? [])]);
  return { assetId: id, asset: { id, code, kind, typeId, ...sizeOf(kind, size) } };
}

/** Whether hives of this type usually have their base and lid built in. Separate ones can still be added. */
export const hasBuiltInEnds = (drawing: HiveDrawing) => drawing === "nuc" || drawing === "mating";

function startingKinds(drawing: HiveDrawing): AssetKind[] {
  if (hasBuiltInEnds(drawing)) return ["box"];
  return drawing === "flow" ? ["base", "box", "flowSuper", "lid"] : ["base", "box", "lid"];
}

/** The parts a hive of a type starts with, keeping parts already chosen and making the rest new. */
export function startingParts(
  assets: AssetRow[],
  type: HiveTypeRow,
  size: Size,
  chosen: Picked[] = [],
  kinds: AssetKind[] = startingKinds(type.drawing),
): Picked[] {
  const covered = new Set(chosen.map((p) => pickedInfo(assets, p).kind));
  return inStackOrder(
    assets,
    kinds.filter((k) => !covered.has(k)).reduce((parts, kind) => [...parts, newPart(assets, parts, kind, type.id, size)], chosen),
  );
}

/** Parts in the order they stack: base, boxes as given, lid. */
export function inStackOrder(assets: AssetRow[], parts: Picked[]): Picked[] {
  const levels: Partial<Record<AssetKind, number>> = { base: 0, lid: 2 };
  const level = (p: Picked) => levels[pickedInfo(assets, p).kind] ?? 1;
  return [...parts].sort((a, b) => level(a) - level(b));
}

export function drawnPart(types: HiveTypeRow[], asset: PartInfo): DrawnPart {
  return { id: asset.id, asset, drawing: types.find((t) => t.id === asset.typeId)?.drawing ?? "custom" };
}

/** What the hive drawing needs to draw a colony's hive. */
export function drawnHive(data: Snapshot, colonyId: string): { parts: DrawnPart[]; excluderBelow: string | null } {
  return {
    parts: stackParts(data.hive, colonyId).map((p) => drawnPart(data.types, p.asset)),
    excluderBelow: excluderAsset(data.hive, colonyId),
  };
}

/** Parts not in any hive and not retired. */
export function spareParts(data: Snapshot, kinds: AssetKind[]): AssetRow[] {
  const used = new Set(data.hive.placements.filter((p) => !p.toAt).map((p) => p.assetId));
  return data.hive.assets.filter((a) => kinds.includes(a.kind) && a.status !== "retired" && !used.has(a.id));
}

/** Parts in other colonies' hives, with the colony each is in. */
export function partsElsewhere(data: Snapshot, kinds: AssetKind[], colonyId: string | null) {
  return data.hive.colonies
    .filter((c) => !c.endedAt && c.id !== colonyId)
    .flatMap((colony) => stackParts(data.hive, colony.id).filter((p) => kinds.includes(p.asset.kind)).map((p) => ({ asset: p.asset, colony })));
}

/**
 * Positions for new parts in a hive that keeps some of its own. New boxes go
 * where the first box taken out was, a new base at the bottom, a new lid on top.
 */
export function placeInStack(assets: AssetRow[], stack: StackPart[], leaving: ReadonlySet<string>, parts: Picked[]): Picked[] {
  const kind = (p: Picked) => pickedInfo(assets, p).kind;
  const isBox = (k: AssetKind) => k !== "base" && k !== "lid";
  const gap = stack.findIndex((p) => leaving.has(p.asset.id) && isBox(p.asset.kind));
  const kept = (rows: StackPart[]) => rows.filter((p) => !leaving.has(p.asset.id));
  const below = gap < 0 ? kept(stack).filter((p) => p.asset.kind !== "lid") : kept(stack.slice(0, gap));
  const above = kept(stack).filter((p) => !below.includes(p));
  const order: (Picked | null)[] = [
    ...parts.filter((p) => kind(p) === "base"),
    ...below.map(() => null),
    ...parts.filter((p) => isBox(kind(p))),
    ...above.map(() => null),
    ...parts.filter((p) => kind(p) === "lid"),
  ];
  return order.flatMap((part, position) => (part ? [{ ...part, position }] : []));
}
