/** Working out changes to a hive before they are saved. */
import { nanoid } from "nanoid";
import { DomainError } from "@/lib/errors";
import { applyEvent, stackOf, type EventData, type HiveEventInput, type HiveEventType } from "@/lib/hive/events";
import type { AssetRow, HiveState, PlacementRow, Role, Snapshot } from "@/lib/hive/types";

/** One hive event before it has an id and a time. */
export type Change = { [T in HiveEventType]: { type: T; colonyId?: string | null; data: EventData<T> } }[HiveEventType];

/** Give changes their ids and time, ready to submit. */
export function toEvents(changes: Change[], at: string, inspectionId: string | null = null): HiveEventInput[] {
  return changes.map((c) => ({ ...c, clientId: nanoid(), at, inspectionId }) as HiveEventInput);
}

export interface Preview {
  /** The group as it will be. Unchanged when there is a problem. */
  data: Snapshot;
  /** Why the changes cannot be made, as a key of the hive error texts. */
  problem: string | null;
}

/** Whether a result has something ending before it began, or already over when it began. */
function outOfOrder(state: HiveState, ops: ReturnType<typeof applyEvent>["ops"], at: string): boolean {
  const before = (a: string, b: string) => Date.parse(a) < Date.parse(b);
  return ops.some((op) => {
    if (op.op === "create") return op.table === "placements" && op.row.toAt !== null;
    if (op.table === "reigns" && op.patch.toAt) return before(at, state.reigns.find((r) => r.id === op.id)!.fromAt);
    if (op.table === "colonies") return before(at, state.colonies.find((c) => c.id === op.id)!.startedAt);
    return false;
  });
}

/** Apply events to a copy of the group, to show the result or why it is refused. */
export function previewEvents(data: Snapshot, events: HiveEventInput[]): Preview {
  const known = { siteIds: new Set(data.sites.map((s) => s.id)), typeIds: new Set(data.types.map((t) => t.id)) };
  let hive = data.hive;
  try {
    for (const event of events) {
      const colony = hive.colonies.find((c) => c.id === event.colonyId);
      if (colony && Date.parse(event.at) < Date.parse(colony.startedAt)) return { data, problem: "TOO_EARLY" };
      const { state, ops } = applyEvent(hive, event, known);
      if (outOfOrder(state, ops, event.at)) return { data, problem: "TOO_EARLY" };
      hive = state;
    }
  } catch (e) {
    if (e instanceof DomainError) return { data, problem: e.reason };
    throw e;
  }
  return { data: { ...data, hive }, problem: null };
}

/** Keep the events that still apply, in order, after one was taken back. */
export function stillApplying(data: Snapshot, events: HiveEventInput[]): HiveEventInput[] {
  const kept: HiveEventInput[] = [];
  for (const event of events) if (!previewEvents(data, [...kept, event]).problem) kept.push(event);
  return kept;
}

export interface StackPart {
  asset: AssetRow;
  placement: PlacementRow;
  role: Role | null;
}

/** The parts of a colony's hive from the bottom up. */
export function stackParts(hive: HiveState, colonyId: string): StackPart[] {
  return stackOf(hive, colonyId).flatMap((placement) => {
    const asset = hive.assets.find((a) => a.id === placement.assetId);
    return asset ? [{ asset, placement, role: placement.role }] : [];
  });
}

/** The asset directly above a colony's queen excluder, or null without one. */
export function excluderAsset(hive: HiveState, colonyId: string): string | null {
  const excluder = hive.excluders.find((e) => e.colonyId === colonyId && !e.toAt);
  return hive.placements.find((p) => p.id === excluder?.belowPlacementId)?.assetId ?? null;
}

/** Where an excluder goes when the part above it leaves: under the next box up that stays, or nowhere. */
export function nextAboveExcluder(stack: StackPart[], excluder: string | null, leaving: ReadonlySet<string>): string | null {
  const index = stack.findIndex((p) => p.asset.id === excluder);
  if (index < 0) return null;
  return stack.slice(index).find((p) => !leaving.has(p.asset.id) && p.asset.kind !== "lid")?.asset.id ?? null;
}
