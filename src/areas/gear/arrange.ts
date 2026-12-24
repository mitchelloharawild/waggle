/** A hive being rearranged: its parts and excluder in one list, and what changed. Pure. */
import type { ReleasedStatus, Snapshot } from "@/lib/hive/types";
import { excluderAsset, previewEvents, stackParts, toEvents, type Change } from "./changes";
import { BOX_KINDS, pickedInfo, type PartInfo, type Picked } from "./parts";

/** Stands for the queen excluder in an order. The hive drawing calls it the same. */
export const EXCLUDER = "excluder";

export interface Arrangement {
  /** Ids of the parts from the bottom up, with EXCLUDER where it sits. */
  order: string[];
  /** Parts put in, which are also in `order`. */
  added: Picked[];
  /** Parts taken out, and where they go. */
  gone: { assetId: string; to: ReleasedStatus }[];
  /** Corrected numbers of parts that were already registered. */
  codes: Record<string, string>;
}

export function arrangementOf(data: Snapshot, colonyId: string): Arrangement {
  const excluder = excluderAsset(data.hive, colonyId);
  const order = stackParts(data.hive, colonyId).flatMap(({ asset }) => (asset.id === excluder ? [EXCLUDER, asset.id] : [asset.id]));
  return { order, added: [], gone: [], codes: {} };
}

/** A part of the arrangement, with its corrected number. */
export function partOf(data: Snapshot, value: Arrangement, id: string): PartInfo {
  const info = pickedInfo(data.hive.assets, value.added.find((p) => p.assetId === id) ?? { assetId: id });
  return { ...info, code: value.codes[id] ?? info.code };
}

type Kinds = (id: string) => PartInfo["kind"] | typeof EXCLUDER;
export const kindsIn = (data: Snapshot, value: Arrangement): Kinds => (id) => (id === EXCLUDER ? EXCLUDER : partOf(data, value, id).kind);

const isBox = (kind: ReturnType<Kinds>) => BOX_KINDS.some((k) => k === kind);
/** The base stays at the bottom and the lid on top. */
export const canMove = (kind: ReturnType<Kinds>) => kind !== "base" && kind !== "lid";

/** Whether an excluder, when there is one, has a box on each side. */
function sits(order: string[], kindOf: Kinds): boolean {
  const at = order.indexOf(EXCLUDER);
  const box = (id: string) => isBox(kindOf(id));
  return at < 0 || (order.slice(0, at).some(box) && order.slice(at + 1).some(box));
}
const settle = (order: string[], kindOf: Kinds) => (sits(order, kindOf) ? order : order.filter((id) => id !== EXCLUDER));

/**
 * Move a part one place, up with 1 and down with -1. A box skips the excluder
 * when that would leave it without a box on one side. `past` are the parts it passed. Null when
 * it cannot go further.
 */
export function step(order: string[], kindOf: Kinds, id: string, by: 1 | -1): { order: string[]; past: string[] } | null {
  const from = order.indexOf(id);
  if (from < 0 || !canMove(kindOf(id))) return null;
  const past: string[] = [];
  for (let to = from + by; to >= 0 && to < order.length && canMove(kindOf(order[to])); to += by) {
    past.push(order[to]);
    const next = [...order];
    if (order[to - by] === EXCLUDER && to - by !== from) [next[from], next[to]] = [next[to], next[from]];
    else next.splice(to, 0, ...next.splice(from, 1));
    if (sits(next, kindOf) || !sits(order, kindOf)) return { order: next, past };
    if (order[to] !== EXCLUDER) return null;
  }
  return null;
}

/** Put a part in: a base at the bottom, a lid on top, anything else under the lid. */
export function putIn(data: Snapshot, value: Arrangement, part: Picked): Arrangement {
  const { kind } = pickedInfo(data.hive.assets, part);
  const next = { ...value, added: [...value.added, part] };
  const lid = value.order.findIndex((id) => kindsIn(data, value)(id) === "lid");
  const at = kind === "base" ? 0 : kind === "lid" || lid < 0 ? value.order.length : lid;
  return { ...next, order: value.order.toSpliced(at, 0, part.assetId) };
}

/** Take a part or the excluder out. An excluder left without a box on one side goes too. */
export function takeOut(data: Snapshot, value: Arrangement, id: string, to: ReleasedStatus): Arrangement {
  const kindOf = kindsIn(data, value);
  const order = settle(value.order.filter((other) => other !== id), kindOf);
  if (id === EXCLUDER) return { ...value, order };
  if (value.added.some((p) => p.assetId === id)) return { ...value, order, added: value.added.filter((p) => p.assetId !== id) };
  return { ...value, order, gone: [...value.gone, { assetId: id, to }] };
}

/** Undo taking a part out. It goes back under the lid. */
export function putBack(data: Snapshot, value: Arrangement, assetId: string): Arrangement {
  const { order } = putIn(data, value, { assetId });
  return { ...value, order, gone: value.gone.filter((g) => g.assetId !== assetId) };
}

const boxCount = (value: Arrangement, kindOf: Kinds) => value.order.filter((id) => isBox(kindOf(id))).length;
export const canExclude = (data: Snapshot, value: Arrangement) => !value.order.includes(EXCLUDER) && boxCount(value, kindsIn(data, value)) > 1;

/** Put an excluder under the top box. */
export function addExcluder(data: Snapshot, value: Arrangement): Arrangement {
  const kindOf = kindsIn(data, value);
  return { ...value, order: value.order.toSpliced(value.order.findLastIndex((id) => isBox(kindOf(id))), 0, EXCLUDER) };
}

/** The events that turn a colony's hive into the arrangement. */
export function arrangeChanges(data: Snapshot, colonyId: string, value: Arrangement, at: string): Change[] {
  const order = value.order.filter((id) => id !== EXCLUDER);
  const excluder = value.order.includes(EXCLUDER) ? (value.order[value.order.indexOf(EXCLUDER) + 1] ?? null) : null;
  const before = new Set(stackParts(data.hive, colonyId).map((p) => p.asset.id));
  // An excluder may move to a part that only comes in below, which has its own event.
  const stays = excluder !== null && before.has(excluder) && order.includes(excluder);
  const changes: Change[] = [
    ...value.gone.map(({ assetId, to }): Change => ({ type: "box.removed", colonyId, data: { assetId, to, excluderBelow: stays ? excluder : null } })),
    ...value.added.map((part): Change => ({ type: "box.added", colonyId, data: { part } })),
    ...Object.entries(value.codes).flatMap(([assetId, code]): Change[] => {
      const known = data.hive.assets.find((a) => a.id === assetId);
      return known && order.includes(assetId) && known.code !== code.trim() ? [{ type: "asset.updated", data: { assetId, patch: { code: code.trim() } } }] : [];
    }),
  ];
  const { hive } = previewEvents(data, toEvents(changes, at)).data;
  const now = stackParts(hive, colonyId).map((p) => p.asset.id);
  if (order.length > 0 && now.join() !== order.join()) changes.push({ type: "hive.arranged", colonyId, data: { order } });
  if (excluderAsset(hive, colonyId) !== excluder) changes.push({ type: "excluder.set", colonyId, data: { belowAssetId: excluder } });
  return changes;
}
