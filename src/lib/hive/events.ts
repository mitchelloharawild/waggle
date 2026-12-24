/**
 * Hive events: every change to colonies, gear and queens.
 *
 * applyEvent() is pure. Given what is known and one event, it returns the row
 * changes to make. The server runs them in a transaction and the phone runs
 * them on its offline snapshot, so both reach the same result. New rows made
 * by the reducer get ids derived from the event's clientId, so a change queued
 * later can refer to them before the server has seen the first one.
 */
import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { assertMother, openReign } from "./lineage";
import { ASSET_KINDS, DEPTHS, END_REASONS, type AssetRow, type ColonyRow, type EndReason, type HiveState, type PlacementRow, type ReleasedStatus } from "./types";

/** An id made on the server or a phone. */
export const idSchema = z.string().regex(/^[0-9A-Za-z_-]{1,96}$/);
const instant = z.iso.datetime({ offset: true });
const released = z.enum(["storage", "cleaning", "retired"]);
const note = z.string().trim().max(500).nullish();
const short = z.string().trim().max(80).nullish();

export const newAssetSchema = z.object({
  id: idSchema,
  code: z.string().trim().min(1).max(12),
  kind: z.enum(ASSET_KINDS),
  typeId: idSchema,
  frames: z.number().int().min(1).max(60).nullish(),
  depth: z.enum(DEPTHS).nullish(),
  notes: note,
});

/** A part going into a hive. */
export const partSchema = z.object({
  assetId: idSchema,
  /** Set when the asset is created by this event. */
  asset: newAssetSchema.optional(),
  /** Index in the finished stack, 0 at the bottom. Omitted: base at the bottom, lid on top, boxes under the lid. */
  position: z.number().int().min(0).max(40).optional(),
  role: z.enum(["brood", "honey"]).nullish(),
  /** The colony the phone believed it was in. A different one raises a notice. */
  fromColonyId: idSchema.nullish(),
});

export const newColonySchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(60),
  siteId: idSchema.nullish(),
  typeId: idSchema,
  inspectEveryDays: z.number().int().min(1).max(365).nullish(),
});

const queenFields = {
  name: z.string().trim().min(1).max(60),
  motherId: idSchema.nullish(),
  rearedInColonyId: idSchema.nullish(),
  origin: z.enum(["reared", "bought", "swarm", "unknown"]),
  year: z.number().int().min(1990).max(2100).nullish(),
  mark: short,
  breeder: short,
  line: short,
  mating: z.enum(["open", "station", "instrumental"]).nullish(),
  matingNote: note,
};
export const newQueenSchema = z.object({ id: idSchema, ...queenFields });
export const queenPatchSchema = z.object(queenFields).partial();

const parts = z.array(partSchema).max(40).default([]);
const record = z.object({ what: short, amount: short, note });

/** The first day a colony may start. Only there to catch mistyped years. */
export const FIRST_COLONY_DAY = "1900-01-01";

/** `data` of each event type. The event's colonyId is the colony it happened to. */
export const EVENT_DATA = {
  "colony.started": z.object({ colony: newColonySchema, parts, queen: newQueenSchema.nullish() }),
  "colony.updated": z.object({
    name: newColonySchema.shape.name.optional(),
    typeId: idSchema.optional(),
    inspectEveryDays: newColonySchema.shape.inspectEveryDays,
    /** Corrects when it started. Its first parts and queen move along. */
    startedAt: instant.optional(),
  }),
  "colony.split": z.object({ colony: newColonySchema, parts, queen: z.enum(["stays", "moves"]) }),
  /** The event's colony ends and joins intoColonyId. Parts not listed are released. */
  "colony.combined": z.object({ intoColonyId: idSchema, parts, to: released, queen: z.enum(["this", "into"]) }),
  /** The old queen left with a swarm; the colony carries on. */
  "colony.swarmed": z.object({ caught: z.object({ colony: newColonySchema, parts }).nullish(), note }),
  "colony.ended": z.object({
    reason: z.enum(END_REASONS),
    to: released,
    /** Of whoever bought it or was given it. */
    newKeeperRegistration: z.string().trim().max(40).nullish(),
    note,
  }),
  "site.moved": z.object({ siteId: idSchema.nullable() }),
  "box.added": z.object({ part: partSchema }),
  /** excluder: where one below this part goes; omitted removes it. */
  "box.removed": z.object({ assetId: idSchema, to: released, excluderBelow: idSchema.nullish() }),
  "gear.moved": z.object({ remove: z.array(idSchema).min(1).max(40), to: released, parts, excluderBelow: idSchema.nullish() }),
  /** The excluder sits directly below this asset; null removes it. */
  "excluder.set": z.object({ belowAssetId: idSchema.nullable() }),
  /** Corrects the order of the parts, from the bottom up. */
  "hive.arranged": z.object({ order: z.array(idSchema).min(1).max(40) }),
  "queen.changed": z.object({ queen: newQueenSchema }),
  /** A queen without a colony, e.g. reared and given away. */
  "queen.recorded": z.object({ queen: newQueenSchema }),
  "queen.updated": z.object({ queenId: idSchema, patch: queenPatchSchema }),
  "queen.ended": z.object({ queenId: idSchema }),
  treated: z.object({
    product: z.string().trim().min(1).max(80),
    batch: short,
    amount: short,
    removeBy: instant.nullish(),
    note,
  }),
  "treatment.removed": z.object({ treatmentId: idSchema }),
  harvested: record,
  fed: record,
  "trap.set": record,
  "asset.registered": z.object({ asset: newAssetSchema, token: z.string().max(64).nullish() }),
  "asset.updated": z.object({ assetId: idSchema, patch: newAssetSchema.omit({ id: true, kind: true }).partial() }),
  "asset.status": z.object({ assetId: idSchema, status: released, note }),
  "asset.cleaned": z.object({ assetId: idSchema, method: short }),
  "tag.assigned": z.object({ token: z.string().min(1).max(64), assetId: idSchema }),
} as const;

export type HiveEventType = keyof typeof EVENT_DATA;
export const HIVE_EVENT_TYPES = Object.keys(EVENT_DATA) as HiveEventType[];
export type EventData<T extends HiveEventType> = z.infer<(typeof EVENT_DATA)[T]>;

const envelope = {
  /** Made on the phone, once. Also the id of the stored event. */
  clientId: z.string().regex(/^[0-9A-Za-z_-]{8,64}$/),
  at: instant,
  colonyId: idSchema.nullish(),
  /** The inspection it was recorded in. */
  inspectionId: idSchema.nullish(),
};

const variants = HIVE_EVENT_TYPES.map((type) => z.object({ ...envelope, type: z.literal(type), data: EVENT_DATA[type] }));

/** Wire format of one hive event. */
export const hiveEventSchema = z.discriminatedUnion("type", variants as unknown as [(typeof variants)[number], ...typeof variants]);

/** One hive event, typed by `type`. */
export type HiveEventInput = {
  [T in HiveEventType]: {
    clientId: string;
    at: string;
    colonyId?: string | null;
    inspectionId?: string | null;
    type: T;
    data: EventData<T>;
  };
}[HiveEventType];

/** A change to one row. */
export type Op = {
  [K in keyof HiveState]:
    | { table: K; op: "create"; row: HiveState[K][number] }
    | { table: K; op: "update"; id: string; patch: Partial<HiveState[K][number]> };
}[keyof HiveState];

export interface PlacementConflict {
  assetId: string;
  keptColonyId: string;
  otherColonyId: string;
}

export interface Applied {
  state: HiveState;
  ops: Op[];
  /** Two devices put one asset in different colonies. */
  conflicts: PlacementConflict[];
  /** The event is dated before something already recorded, so it only changes the past. */
  late: boolean;
}

/** Ids of the group's sites and hive types, to check references against. */
export interface KnownIds {
  siteIds: ReadonlySet<string>;
  typeIds: ReadonlySet<string>;
}

export const EMPTY_HIVE: HiveState = {
  colonies: [],
  assets: [],
  placements: [],
  excluders: [],
  queens: [],
  reigns: [],
  treatments: [],
  tags: [],
};

/** Make one row change to a state. */
export function applyOp(state: HiveState, op: Op): HiveState {
  const rows = state[op.table] as { id: string }[];
  const next = op.op === "create" ? [...rows, op.row] : rows.map((r) => (r.id === op.id ? { ...r, ...op.patch } : r));
  return { ...state, [op.table]: next };
}

/** A colony's open placements from the bottom up. */
export function stackOf(state: Pick<HiveState, "placements">, colonyId: string): PlacementRow[] {
  return state.placements.filter((p) => p.colonyId === colonyId && !p.toAt).sort((a, b) => a.position - b.position);
}

/** How far apart the clocks of two phones may be. */
const CLOCK_SKEW_MS = 5 * 60_000;

const RECORD_ONLY: ReadonlySet<HiveEventType> = new Set(["treated", "treatment.removed", "harvested", "fed", "trap.set", "queen.updated"]);

/**
 * Work out what an event changes. Throws DomainError when it cannot apply.
 *
 * Phones may send events long after they were recorded. The later change wins: an
 * event dated before a newer one takes its place in the past, or is refused with
 * TOO_EARLY when the newer records cannot be true with it.
 */
export function applyEvent(initial: HiveState, event: HiveEventInput, known: KnownIds): Applied {
  let state = initial;
  const ops: Op[] = [];
  const conflicts: PlacementConflict[] = [];
  const at = event.at;
  const later = (a: string, b: string) => Date.parse(a) > Date.parse(b);
  let late = false;
  /** Whether something was recorded for clearly after this event. */
  const isAfter = (time: string) => Date.parse(time) > Date.parse(at) + CLOCK_SKEW_MS;
  const tooEarly = () => new DomainError("CONFLICT", "TOO_EARLY");
  const earliest = <T extends { fromAt: string }>(rows: T[]): T | undefined => [...rows].sort((a, b) => Date.parse(a.fromAt) - Date.parse(b.fromAt))[0];
  /** This event's time, or the start of a row that began a moment later on another clock. */
  const endOf = (fromAt: string) => (later(fromAt, at) ? fromAt : at);

  const run = (op: Op) => {
    ops.push(op);
    state = applyOp(state, op);
  };
  const find = <K extends keyof HiveState>(table: K, id: string | null | undefined, reason: string): HiveState[K][number] => {
    const row = (state[table] as { id: string }[]).find((r) => r.id === id);
    if (!row) throw new DomainError("NOT_FOUND", reason);
    return row as HiveState[K][number];
  };
  const checkSite = (id: string | null | undefined) => {
    if (id && !known.siteIds.has(id)) throw new DomainError("NOT_FOUND", "SITE_NOT_FOUND");
  };
  const checkType = (id: string) => {
    if (!known.typeIds.has(id)) throw new DomainError("NOT_FOUND", "HIVE_TYPE_NOT_FOUND");
  };

  /** The colony this event happened to, checked to be alive. */
  const colony = () => {
    const row = find("colonies", event.colonyId, "COLONY_NOT_FOUND");
    if (row.endedAt && !(RECORD_ONLY.has(event.type) && !later(at, row.endedAt))) {
      throw new DomainError("CONFLICT", "COLONY_ENDED");
    }
    if (isAfter(row.startedAt)) throw tooEarly();
    return row;
  };

  /** Change fields of a row, leaving out those changed later on another device. */
  const change = (table: "colonies" | "assets" | "queens", row: { id: string; changedAt?: Record<string, string> }, patch: object) => {
    const kept = Object.entries(patch).filter(([key]) => !(row.changedAt?.[key] && later(row.changedAt[key], at)));
    if (kept.length < Object.keys(patch).length) late = true;
    if (kept.length === 0) return;
    const changedAt = { ...row.changedAt, ...Object.fromEntries(kept.map(([key]) => [key, at])) };
    run({ table, op: "update", id: row.id, patch: { ...Object.fromEntries(kept), changedAt } } as Op);
  };

  const createAsset = (a: z.infer<typeof newAssetSchema>) => {
    checkType(a.typeId);
    if (state.assets.some((x) => x.id === a.id)) throw new DomainError("CONFLICT", "ID_TAKEN");
    const row: AssetRow = {
      id: a.id,
      code: a.code,
      kind: a.kind,
      typeId: a.typeId,
      frames: a.frames ?? null,
      depth: a.depth ?? null,
      status: "storage",
      statusSince: at,
      notes: a.notes ?? null,
    };
    run({ table: "assets", op: "create", row });
  };

  const createColony = (c: z.infer<typeof newColonySchema>, parentId: string | null) => {
    checkSite(c.siteId);
    checkType(c.typeId);
    if (state.colonies.some((x) => x.id === c.id)) throw new DomainError("CONFLICT", "ID_TAKEN");
    run({
      table: "colonies",
      op: "create",
      row: {
        id: c.id,
        siteId: c.siteId ?? null,
        name: c.name,
        typeId: c.typeId,
        inspectEveryDays: c.inspectEveryDays ?? null,
        parentId,
        startedAt: at,
        endedAt: null,
        endReason: null,
        combinedIntoId: null,
        newKeeperRegistration: null,
      },
    });
  };

  const renumber = (colonyId: string, order: PlacementRow[] = stackOf(state, colonyId)) => {
    order.forEach((p, i) => {
      if (p.position !== i) run({ table: "placements", op: "update", id: p.id, patch: { position: i } });
    });
  };

  /** Close a placement, with any excluder that sat under it. */
  const close = (p: PlacementRow, excluderBelow?: string | null) => {
    if (isAfter(p.fromAt)) throw tooEarly();
    run({ table: "placements", op: "update", id: p.id, patch: { toAt: endOf(p.fromAt) } });
    const excluders = state.excluders.filter((e) => e.belowPlacementId === p.id);
    if (excluders.some((e) => isAfter(e.fromAt))) throw tooEarly();
    const excluder = excluders.find((e) => !e.toAt || isAfter(e.toAt));
    if (!excluder) return;
    run({ table: "excluders", op: "update", id: excluder.id, patch: { toAt: endOf(excluder.fromAt) } });
    if (excluderBelow) pendingExcluder = excluderBelow;
  };
  let pendingExcluder: string | null = null;

  const setExcluder = (colonyId: string, belowAssetId: string | null) => {
    const rows = state.excluders.filter((e) => e.colonyId === colonyId);
    const current = rows.find((e) => !later(e.fromAt, at) && (!e.toAt || later(e.toAt, at)));
    const toAt = current?.toAt ?? earliest(rows.filter((e) => later(e.fromAt, at)))?.fromAt ?? null;
    if (toAt) late = true;
    if (current) run({ table: "excluders", op: "update", id: current.id, patch: { toAt: at } });
    if (!belowAssetId) return;
    const placement = stackOf(state, colonyId).find((p) => p.assetId === belowAssetId);
    if (!placement) throw new DomainError("NOT_FOUND", "ASSET_NOT_IN_COLONY");
    if (isAfter(placement.fromAt)) throw tooEarly();
    run({
      table: "excluders",
      op: "create",
      row: { id: `${event.clientId}-x`, colonyId, belowPlacementId: placement.id, fromAt: at, toAt },
    });
  };

  const setStatus = (assetId: string, status: AssetRow["status"]) => {
    const asset = find("assets", assetId, "ASSET_NOT_FOUND");
    if (asset.status !== status) run({ table: "assets", op: "update", id: assetId, patch: { status, statusSince: at } });
  };

  /** Someone says where a part outside a hive is, unlike taking it out of one. */
  const putAway = (asset: AssetRow, status: ReleasedStatus) => {
    if (isAfter(asset.statusSince) || (asset.changedAt?.status && isAfter(asset.changedAt.status))) {
      late = true;
      return;
    }
    setStatus(asset.id, status);
    run({ table: "assets", op: "update", id: asset.id, patch: { changedAt: { ...asset.changedAt, status: at } } });
  };

  const place = (part: z.infer<typeof partSchema>, colonyId: string) => {
    if (part.asset) {
      if (part.asset.id !== part.assetId) throw new DomainError("BAD_REQUEST", "ASSET_MISMATCH");
      createAsset(part.asset);
    }
    const asset = find("assets", part.assetId, "ASSET_NOT_FOUND");
    const placements = state.placements.filter((p) => p.assetId === asset.id);
    const existing = placements.find((p) => !later(p.fromAt, at) && (!p.toAt || isAfter(p.toAt)));
    const next = earliest(placements.filter((p) => later(p.fromAt, at)));
    if (existing?.colonyId === colonyId || placements.some((p) => p.colonyId === colonyId && !p.toAt)) {
      throw new DomainError("CONFLICT", "ASSET_ALREADY_HERE");
    }
    // Someone took it out of another hive, or put it away, after this, so it cannot have been here.
    if ((existing?.toAt && !next) || (asset.changedAt?.status && isAfter(asset.changedAt.status))) throw tooEarly();
    const other = next ?? existing;
    if (other && other.colonyId !== part.fromColonyId && other.colonyId !== colonyId) {
      conflicts.push({ assetId: asset.id, keptColonyId: next?.colonyId ?? colonyId, otherColonyId: next ? colonyId : other.colonyId });
    }
    const id = `${event.clientId}-${asset.id}`;
    const base = { id, assetId: asset.id, colonyId, role: part.role ?? null, fromAt: at };
    // The later change wins: this one was over by the time the other device moved the asset.
    if (next) {
      late = true;
      if (existing) close(existing);
      run({ table: "placements", op: "create", row: { ...base, position: 0, toAt: existing?.toAt ?? next.fromAt } });
      return;
    }
    if (existing) {
      close(existing);
      renumber(existing.colonyId);
    }
    const stack = stackOf(state, colonyId);
    const kindOf = (p: PlacementRow) => state.assets.find((a) => a.id === p.assetId)?.kind;
    const topLid = stack.length > 0 && kindOf(stack[stack.length - 1]) === "lid" ? stack.length - 1 : stack.length;
    const auto = asset.kind === "base" ? 0 : asset.kind === "lid" ? stack.length : topLid;
    const index = Math.min(part.position ?? auto, stack.length);
    const isBox = asset.kind === "box" || asset.kind === "flowSuper";
    const role = part.role ?? (isBox ? (stack.some((p) => p.role === "brood") || asset.kind === "flowSuper" ? "honey" : "brood") : null);
    const row: PlacementRow = { ...base, role, position: index, toAt: null };
    run({ table: "placements", op: "create", row });
    renumber(colonyId, [...stack.slice(0, index), row, ...stack.slice(index)]);
    setStatus(asset.id, "use");
  };

  /** Take an asset out of a colony. */
  const release = (assetId: string, colonyId: string, to: ReleasedStatus, excluderBelow?: string | null) => {
    const placement = stackOf(state, colonyId).find((p) => p.assetId === assetId);
    if (!placement) throw new DomainError("CONFLICT", "ASSET_NOT_IN_COLONY");
    close(placement, excluderBelow);
    setStatus(assetId, to);
  };

  const releaseAll = (colonyId: string, to: ReleasedStatus) => {
    for (const p of stackOf(state, colonyId)) release(p.assetId, colonyId, to);
  };

  const createQueen = (q: z.infer<typeof newQueenSchema>) => {
    if (state.queens.some((x) => x.id === q.id)) throw new DomainError("CONFLICT", "ID_TAKEN");
    assertMother(state.queens, { id: q.id, year: q.year ?? null }, q.motherId ?? null);
    if (q.rearedInColonyId) find("colonies", q.rearedInColonyId, "COLONY_NOT_FOUND");
    run({
      table: "queens",
      op: "create",
      row: {
        id: q.id,
        name: q.name,
        motherId: q.motherId ?? null,
        rearedInColonyId: q.rearedInColonyId ?? null,
        origin: q.origin,
        year: q.year ?? null,
        mark: q.mark ?? null,
        breeder: q.breeder ?? null,
        line: q.line ?? null,
        mating: q.mating ?? null,
        matingNote: q.matingNote ?? null,
        createdAt: at,
        endedAt: null,
      },
    });
  };

  /**
   * Correct when a colony started. What was there from the start moves along, but
   * a part that came from another hive stays there until it left.
   */
  const moveStart = (row: ColonyRow, to: string) => {
    const from = row.startedAt;
    const same = (time: string) => Date.parse(time) === Date.parse(from);
    if (same(to)) return;
    if (row.parentId) throw new DomainError("CONFLICT", "START_FROM_PARENT");
    // A day of room for time zones ahead of UTC.
    if (isAfter(to) || Date.parse(to) < Date.parse(FIRST_COLONY_DAY) - 86_400_000) throw new DomainError("BAD_REQUEST", "TIME_OUT_OF_RANGE");
    if (row.changedAt?.startedAt && later(row.changedAt.startedAt, at)) {
      late = true;
      return;
    }
    const spans = [...state.placements, ...state.excluders, ...state.reigns].filter((x) => x.colonyId === row.id);
    const recorded = [
      ...spans.flatMap((x) => [same(x.fromAt) ? null : x.fromAt, x.toAt]),
      ...state.treatments.filter((x) => x.colonyId === row.id).map((x) => x.startedAt),
      ...state.colonies.filter((c) => c.parentId === row.id).map((c) => c.startedAt),
      ...state.colonies.filter((c) => c.combinedIntoId === row.id).map((c) => c.endedAt),
      ...state.queens.filter((q) => q.rearedInColonyId === row.id).map((q) => q.createdAt),
      row.changedAt?.siteId,
    ];
    if (later(to, from) && recorded.some((time) => time && later(to, time))) throw new DomainError("CONFLICT", "START_TOO_LATE");

    for (const p of state.placements.filter((x) => x.colonyId === row.id && same(x.fromAt))) {
      const before = state.placements.filter((x) => x.assetId === p.assetId && x.id !== p.id && later(from, x.fromAt));
      const fromAt = before.reduce((time, x) => (x.toAt && later(x.toAt, time) ? x.toAt : time), to);
      run({ table: "placements", op: "update", id: p.id, patch: { fromAt } });
      for (const e of state.excluders.filter((x) => x.belowPlacementId === p.id && same(x.fromAt))) {
        run({ table: "excluders", op: "update", id: e.id, patch: { fromAt } });
      }
      const asset = state.assets.find((a) => a.id === p.assetId);
      if (asset?.status === "use" && same(asset.statusSince)) run({ table: "assets", op: "update", id: asset.id, patch: { statusSince: fromAt } });
    }
    for (const r of state.reigns.filter((x) => x.colonyId === row.id && same(x.fromAt))) {
      run({ table: "reigns", op: "update", id: r.id, patch: { fromAt: to } });
      const queen = state.queens.find((q) => q.id === r.queenId);
      if (queen && same(queen.createdAt)) run({ table: "queens", op: "update", id: queen.id, patch: { createdAt: to } });
    }
    change("colonies", row, { startedAt: to });
  };

  const reignsAfter = (colonyId: string) => state.reigns.filter((r) => r.colonyId === colonyId && later(r.fromAt, at));
  /** The colony's reign at the time of this event. */
  const reignThen = (colonyId: string) => state.reigns.find((r) => r.colonyId === colonyId && !later(r.fromAt, at) && (!r.toAt || later(r.toAt, at)));
  /** Refuse an event that ends or joins a colony whose queens changed after it. */
  const checkSettled = (colonyId: string) => {
    if (reignsAfter(colonyId).length > 0 || reignThen(colonyId)?.toAt) throw tooEarly();
  };
  /** Refuse to end a colony that was moved, or had a part taken out, after this. */
  const checkNothingSince = (row: ColonyRow) => {
    const moved = row.changedAt?.siteId;
    if ((moved && isAfter(moved)) || state.placements.some((p) => p.colonyId === row.id && p.toAt && isAfter(p.toAt))) throw tooEarly();
  };

  /** Close the colony's reign at this time. `endQueen` also ends her record. Returns her id. */
  const endReign = (colonyId: string, endQueen: boolean): string | null => {
    const reign = reignThen(colonyId);
    if (reignsAfter(colonyId).length > 0) late = true;
    if (!reign) return null;
    const queen = state.queens.find((q) => q.id === reign.queenId);
    if (reign.toAt) {
      late = true;
      const replaced = state.reigns.some((r) => r.colonyId === colonyId && Date.parse(r.fromAt) === Date.parse(reign.toAt!));
      const movedOn = state.reigns.some((r) => r.queenId === reign.queenId && r.id !== reign.id && later(r.fromAt, reign.fromAt));
      // A queen that left alive was only taken for dead because another followed her.
      if (movedOn || (!endQueen && !replaced)) throw tooEarly();
    }
    run({ table: "reigns", op: "update", id: reign.id, patch: { toAt: at } });
    if (endQueen) run({ table: "queens", op: "update", id: reign.queenId, patch: { endedAt: at } });
    else if (queen?.endedAt) run({ table: "queens", op: "update", id: reign.queenId, patch: { endedAt: null } });
    return reign.queenId;
  };

  const startReign = (queenId: string, colonyId: string, toAt: string | null = null) =>
    run({ table: "reigns", op: "create", row: { id: `${event.clientId}-r-${colonyId}`, queenId, colonyId, fromAt: at, toAt } });

  const endColony = (id: string, endReason: EndReason, more: Partial<ColonyRow> = {}) => run({ table: "colonies", op: "update", id, patch: { endedAt: at, endReason, ...more } });

  if (event.colonyId && event.type !== "colony.started") find("colonies", event.colonyId, "COLONY_NOT_FOUND");

  switch (event.type) {
    case "colony.started": {
      const { data } = event;
      if (event.colonyId && event.colonyId !== data.colony.id) throw new DomainError("BAD_REQUEST", "COLONY_MISMATCH");
      createColony(data.colony, null);
      for (const p of data.parts) place(p, data.colony.id);
      if (data.queen) {
        createQueen(data.queen);
        startReign(data.queen.id, data.colony.id);
      }
      break;
    }
    case "colony.updated": {
      const { name, typeId, inspectEveryDays, startedAt } = event.data;
      if (typeId) checkType(typeId);
      const patch = {
        ...(name !== undefined ? { name } : {}),
        ...(typeId !== undefined ? { typeId } : {}),
        ...(inspectEveryDays !== undefined ? { inspectEveryDays } : {}),
      };
      const row = colony();
      change("colonies", row, patch);
      if (startedAt) moveStart(find("colonies", row.id, "COLONY_NOT_FOUND"), startedAt);
      break;
    }
    case "colony.split": {
      const parent = colony();
      const { data } = event;
      createColony(data.colony, parent.id);
      for (const p of data.parts) place({ ...p, fromColonyId: p.fromColonyId ?? parent.id }, data.colony.id);
      if (data.queen === "moves") {
        const queenId = endReign(parent.id, false);
        if (queenId) startReign(queenId, data.colony.id);
      }
      break;
    }
    case "colony.combined": {
      const from = colony();
      const { data } = event;
      const into = find("colonies", data.intoColonyId, "COLONY_NOT_FOUND");
      if (into.id === from.id) throw new DomainError("BAD_REQUEST", "COLONY_MISMATCH");
      if (into.endedAt) throw new DomainError("CONFLICT", "COLONY_ENDED");
      if (isAfter(into.startedAt)) throw tooEarly();
      checkSettled(from.id);
      checkNothingSince(from);
      if (data.queen === "this") checkSettled(into.id);
      for (const p of data.parts) place({ ...p, fromColonyId: p.fromColonyId ?? from.id }, into.id);
      releaseAll(from.id, data.to);
      if (data.queen === "this" && openReign(state, from.id)) {
        endReign(into.id, true);
        startReign(endReign(from.id, false)!, into.id);
      } else {
        endReign(from.id, true);
      }
      endColony(from.id, "combined", { combinedIntoId: into.id });
      break;
    }
    case "colony.swarmed": {
      const from = colony();
      const caught = event.data.caught;
      const queenId = endReign(from.id, !caught);
      if (caught) {
        createColony(caught.colony, from.id);
        for (const p of caught.parts) place(p, caught.colony.id);
        if (queenId) startReign(queenId, caught.colony.id);
      }
      break;
    }
    case "colony.ended": {
      const row = colony();
      checkSettled(row.id);
      checkNothingSince(row);
      releaseAll(row.id, event.data.to);
      endReign(row.id, true);
      endColony(row.id, event.data.reason, { newKeeperRegistration: event.data.newKeeperRegistration || null });
      break;
    }
    case "site.moved":
      checkSite(event.data.siteId);
      change("colonies", colony(), { siteId: event.data.siteId });
      break;
    case "box.added":
      place(event.data.part, colony().id);
      break;
    case "box.removed": {
      const row = colony();
      release(event.data.assetId, row.id, event.data.to, event.data.excluderBelow);
      renumber(row.id);
      if (pendingExcluder) setExcluder(row.id, pendingExcluder);
      break;
    }
    case "gear.moved": {
      const row = colony();
      const { data } = event;
      for (const assetId of data.remove) release(assetId, row.id, data.to, data.excluderBelow);
      renumber(row.id);
      for (const p of data.parts) place(p, row.id);
      if (pendingExcluder) setExcluder(row.id, pendingExcluder);
      break;
    }
    case "excluder.set":
      setExcluder(colony().id, event.data.belowAssetId);
      break;
    case "hive.arranged": {
      const row = colony();
      if (row.changedAt?.order && later(row.changedAt.order, at)) {
        late = true;
        break;
      }
      const stack = stackOf(state, row.id);
      const { order } = event.data;
      const next = stack.filter((p) => order.includes(p.assetId)).sort((a, b) => order.indexOf(a.assetId) - order.indexOf(b.assetId));
      // A part another phone added meanwhile stays on top of the one it was put on.
      stack.forEach((p, i) => {
        if (!next.includes(p)) next.splice(i === 0 ? 0 : next.indexOf(stack[i - 1]) + 1, 0, p);
      });
      renumber(row.id, next);
      run({ table: "colonies", op: "update", id: row.id, patch: { changedAt: { ...row.changedAt, order: at } } });
      break;
    }
    case "queen.changed": {
      const row = colony();
      const { queen } = event.data;
      createQueen(queen);
      // Recorded late: her time ended when the colony next lost or changed its queen.
      const toAt = reignThen(row.id)?.toAt ?? earliest(reignsAfter(row.id))?.fromAt ?? null;
      endReign(row.id, true);
      startReign(queen.id, row.id, toAt);
      if (toAt) run({ table: "queens", op: "update", id: queen.id, patch: { endedAt: toAt } });
      break;
    }
    case "queen.recorded":
      createQueen(event.data.queen);
      break;
    case "queen.updated": {
      const { queenId, patch } = event.data;
      const queen = find("queens", queenId, "QUEEN_NOT_FOUND");
      const next = { ...queen, ...patch };
      assertMother(state.queens, { id: queen.id, year: next.year ?? null }, next.motherId ?? null);
      if (patch.year && state.queens.some((d) => d.motherId === queen.id && d.year && d.year < patch.year!)) {
        throw new DomainError("BAD_REQUEST", "MOTHER_YOUNGER");
      }
      if (patch.rearedInColonyId) find("colonies", patch.rearedInColonyId, "COLONY_NOT_FOUND");
      change("queens", queen, patch);
      break;
    }
    case "queen.ended": {
      const queen = find("queens", event.data.queenId, "QUEEN_NOT_FOUND");
      // Already known to be gone by then.
      if (queen.endedAt && !later(queen.endedAt, at)) break;
      const reigns = state.reigns.filter((r) => r.queenId === queen.id);
      if (reigns.some((r) => later(r.fromAt, at))) throw tooEarly();
      const reign = reigns.find((r) => !r.toAt || later(r.toAt, at));
      if (reign?.toAt || queen.endedAt) late = true;
      if (reign) run({ table: "reigns", op: "update", id: reign.id, patch: { toAt: at } });
      run({ table: "queens", op: "update", id: queen.id, patch: { endedAt: at } });
      break;
    }
    case "treated": {
      const { product, batch, amount, removeBy } = event.data;
      run({
        table: "treatments",
        op: "create",
        row: {
          id: `${event.clientId}-t`,
          eventId: event.clientId,
          colonyId: colony().id,
          product,
          batch: batch ?? null,
          amount: amount ?? null,
          startedAt: at,
          removeBy: removeBy ?? null,
          removedAt: null,
        },
      });
      break;
    }
    case "treatment.removed": {
      const treatment = find("treatments", event.data.treatmentId, "TREATMENT_NOT_FOUND");
      if (treatment.colonyId !== colony().id) throw new DomainError("NOT_FOUND", "TREATMENT_NOT_FOUND");
      if (isAfter(treatment.startedAt)) throw tooEarly();
      if (!treatment.removedAt || later(treatment.removedAt, at)) run({ table: "treatments", op: "update", id: treatment.id, patch: { removedAt: at } });
      break;
    }
    case "harvested":
    case "fed":
    case "trap.set":
      colony();
      break;
    case "asset.registered":
      createAsset(event.data.asset);
      if (event.data.token) assignTag(event.data.token, event.data.asset.id);
      break;
    case "asset.updated": {
      const asset = find("assets", event.data.assetId, "ASSET_NOT_FOUND");
      if (event.data.patch.typeId) checkType(event.data.patch.typeId);
      change("assets", asset, event.data.patch);
      break;
    }
    case "asset.status": {
      const { assetId, status } = event.data;
      const asset = find("assets", assetId, "ASSET_NOT_FOUND");
      if (state.placements.some((p) => p.assetId === assetId && !p.toAt)) throw new DomainError("CONFLICT", "ASSET_IN_USE");
      putAway(asset, status);
      break;
    }
    case "asset.cleaned": {
      const asset = find("assets", event.data.assetId, "ASSET_NOT_FOUND");
      if (asset.status === "cleaning") putAway(asset, "storage");
      break;
    }
    case "tag.assigned":
      find("assets", event.data.assetId, "ASSET_NOT_FOUND");
      assignTag(event.data.token, event.data.assetId);
      break;
  }

  function assignTag(token: string, assetId: string) {
    const tag = state.tags.find((t) => t.token === token);
    if (!tag) throw new DomainError("NOT_FOUND", "TAG_NOT_FOUND");
    if (tag.revokedAt) throw new DomainError("FORBIDDEN", "TAG_REVOKED");
    if (tag.assetId && tag.assetId !== assetId) throw new DomainError("CONFLICT", "TAG_TAKEN");
    run({ table: "tags", op: "update", id: tag.id, patch: { assetId } });
  }

  return { state, ops, conflicts, late };
}

/** The colonies an event touches besides its own, for history. */
export function otherColony(event: HiveEventInput): string | null {
  switch (event.type) {
    case "colony.split":
      return event.data.colony.id;
    case "colony.combined":
      return event.data.intoColonyId;
    case "colony.swarmed":
      return event.data.caught?.colony.id ?? null;
    default:
      return null;
  }
}

/** The asset an event is about, when it has one main asset. */
export function mainAsset(event: HiveEventInput): string | null {
  switch (event.type) {
    case "box.added":
      return event.data.part.assetId;
    case "box.removed":
    case "asset.updated":
    case "asset.status":
    case "asset.cleaned":
    case "tag.assigned":
      return event.data.assetId;
    case "asset.registered":
      return event.data.asset.id;
    default:
      return null;
  }
}
