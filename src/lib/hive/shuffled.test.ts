/** Random histories delivered out of order must never leave impossible records. */
import { expect, it } from "vitest";
import { DomainError } from "@/lib/errors";
import { applyEvent, EMPTY_HIVE, type HiveEventInput } from "./events";
import type { HiveState } from "./types";

const HISTORIES = 1500;
const SKEW = 5 * 60_000;
const known = { siteIds: new Set(["s0", "s1"]), typeIds: new Set(["t"]) };

/** A repeatable random number source (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Events that are valid in order, with gaps of `gap` ms at most. */
function history(next: () => number, gap: number): HiveEventInput[] {
  const pick = <T,>(list: T[]): T => list[Math.floor(next() * list.length)];
  const events: HiveEventInput[] = [];
  let state = EMPTY_HIVE;
  let time = Date.UTC(2026, 0, 1);
  const box = (id: string) => ({ assetId: id, asset: { id, code: "1", kind: "box", typeId: "t", frames: 8, depth: "deep" } });
  for (let i = 0; events.length < 22 && i < 80; i++) {
    time += Math.floor(next() * gap);
    const colony = pick(state.colonies)?.id;
    const other = pick(state.colonies)?.id;
    const asset = pick(state.assets)?.id;
    const made = { id: `c${i}`, name: "C", typeId: "t", siteId: "s0" };
    const queen = { id: `q${i}`, name: "Q", origin: "bought" };
    const [type, data] = (
      state.colonies.length < 2
        ? ["colony.started", { colony: made, parts: [box(`x${i}`), box(`y${i}`)], queen }]
        : pick<[string, object]>([
            ["box.added", { part: { assetId: asset } }],
            ["box.added", { part: box(`x${i}`) }],
            ["box.removed", { assetId: asset, to: "cleaning" }],
            ["excluder.set", { belowAssetId: asset }],
            ["excluder.set", { belowAssetId: asset }],
            ["queen.changed", { queen }],
            ["hive.arranged", { order: [asset] }],
            ["colony.swarmed", next() < 0.5 ? {} : { caught: { colony: made, parts: [] } }],
            ["colony.split", { colony: made, parts: [{ assetId: asset }], queen: pick(["stays", "moves"]) }],
            ["colony.combined", { intoColonyId: other, parts: [], to: "storage", queen: pick(["this", "into"]) }],
            ["colony.ended", { reason: "died", to: "cleaning" }],
            ["site.moved", { siteId: pick(["s0", "s1"]) }],
            ["asset.status", { assetId: asset, status: pick(["storage", "retired"]) }],
          ])
    ) as [string, object];
    const event = { clientId: `event-${i}`, at: new Date(time).toISOString(), type, data, colonyId: type === "colony.started" ? made.id : colony } as unknown as HiveEventInput;
    try {
      state = applyEvent(state, event, known).state;
      events.push(event);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
    }
  }
  return events;
}

/** What is impossible in a state, in words. */
function faults(s: HiveState): string[] {
  const found: string[] = [];
  const ms = (time: string | null) => (time ? Date.parse(time) : Infinity);
  const check = (name: string, rows: { fromAt: string; toAt: string | null }[]) => {
    const sorted = [...rows].sort((a, b) => ms(a.fromAt) - ms(b.fromAt) || ms(a.toAt) - ms(b.toAt));
    if (rows.filter((r) => !r.toAt).length > 1) found.push(`${name}: two open`);
    if (rows.some((r) => ms(r.toAt) < ms(r.fromAt))) found.push(`${name}: ends before it starts`);
    if (sorted.some((r, i) => i > 0 && ms(sorted[i - 1].toAt) > ms(r.fromAt) + SKEW)) found.push(`${name}: overlap`);
  };
  for (const a of s.assets) check(`placements of ${a.id}`, s.placements.filter((p) => p.assetId === a.id));
  for (const q of s.queens) check(`reigns of ${q.id}`, s.reigns.filter((r) => r.queenId === q.id));
  for (const c of s.colonies) {
    const own = <T extends { colonyId: string }>(rows: T[]) => rows.filter((r) => r.colonyId === c.id);
    check(`reigns in ${c.id}`, own(s.reigns));
    check(`excluders in ${c.id}`, own(s.excluders));
    if (c.endedAt && [...own(s.placements), ...own(s.reigns), ...own(s.excluders)].some((r) => ms(r.toAt) > ms(c.endedAt) + SKEW)) found.push(`${c.id}: goes on after its end`);
  }
  for (const e of s.excluders) if (!e.toAt && s.placements.find((p) => p.id === e.belowPlacementId)?.toAt) found.push(`${e.id}: under a part that left`);
  return found;
}

it.each([
  ["days", 6 * 86_400_000],
  ["minutes", 6 * 60_000],
])("keeps possible records when events %s apart arrive in any order", (_, gap) => {
  let late = 0;
  for (let seed = 1; seed <= HISTORIES; seed++) {
    const next = random(seed);
    const events = history(next, gap);
    // One phone sends its half after everyone else, or everything is shuffled.
    const mine = new Set(events.filter(() => next() < 0.4));
    const order = seed % 2 ? [...events.filter((e) => !mine.has(e)), ...mine] : events.map((e) => [next(), e] as const).sort((a, b) => a[0] - b[0]).map(([, e]) => e);
    let state = EMPTY_HIVE;
    for (const event of order) {
      try {
        const applied = applyEvent(state, event, known);
        state = applied.state;
        if (applied.late) late++;
      } catch (e) {
        if (!(e instanceof DomainError)) throw e;
        continue;
      }
      const wrong = faults(state);
      if (wrong.length) expect.fail(`seed ${seed}, after ${event.type} at ${event.at}: ${wrong.join("; ")}`);
    }
  }
  expect(late).toBeGreaterThan(100);
});
