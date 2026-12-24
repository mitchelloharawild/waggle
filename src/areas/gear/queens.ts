/** Queen records being filled in: what is suggested, and what was typed over it. */
import type { EventData } from "@/lib/hive/events";
import { suggestMother } from "@/lib/hive/lineage";
import type { HiveState, Mating, QueenOrigin, QueenRow } from "@/lib/hive/types";
import { localDay } from "@/lib/time";

export type NewQueen = EventData<"queen.changed">["queen"];

/** How she arrived. "here" and "other" are both reared: from this colony's eggs, or another's. */
export type Arrival = "here" | "other" | "bought" | "swarm" | "unknown";

/** `undefined` means the suggestion stands. */
export interface QueenDraft {
  id: string;
  arrival: Arrival;
  sourceColonyId: string | null;
  name?: string;
  motherId?: string | null;
  line?: string;
  year?: string;
  rearedInColonyId?: string | null;
  mark: string;
  breeder: string;
  mating: Mating | null;
  matingNote: string;
}

export const emptyQueen = (id: string, arrival: Arrival): QueenDraft => ({
  id,
  arrival,
  sourceColonyId: null,
  mark: "",
  breeder: "",
  mating: null,
  matingNote: "",
});

/** A stored record, ready to edit. Nothing in it is a suggestion. */
export const queenToDraft = (q: QueenRow): QueenDraft => ({
  id: q.id,
  arrival: q.origin === "reared" ? "here" : q.origin,
  sourceColonyId: null,
  name: q.name,
  motherId: q.motherId,
  line: q.line ?? "",
  year: q.year ? String(q.year) : "",
  rearedInColonyId: q.rearedInColonyId,
  mark: q.mark ?? "",
  breeder: q.breeder ?? "",
  mating: q.mating,
  matingNote: q.matingNote ?? "",
});

export interface Arriving {
  /** The colony she leads, or null for a queen without one. It may not exist yet. */
  colony: { id: string; name: string } | null;
  at: string;
  timezone: string;
}

/** The record to save, with suggestions filled in where nothing was typed. */
export function draftToQueen(hive: HiveState, draft: QueenDraft, { colony, at, timezone }: Arriving): NewQueen {
  const reared = draft.arrival === "here" || draft.arrival === "other";
  const origin: QueenOrigin = draft.arrival === "here" || draft.arrival === "other" ? "reared" : draft.arrival;
  const known = colony && hive.colonies.some((c) => c.id === colony.id) ? colony.id : null;
  const suggestion =
    draft.arrival === "other" && !draft.sourceColonyId
      ? { motherId: null, line: null }
      : suggestMother(hive, { origin, colonyId: known, sourceColonyId: draft.arrival === "other" ? draft.sourceColonyId : null, at });
  const arrivalYear = localDay(at, timezone).slice(0, 4);
  // Queens have no year before 1990, though a colony can be older.
  const year = draft.year ?? ((reared || draft.arrival === "bought") && Number(arrivalYear) >= 1990 ? arrivalYear : "");
  const rearedHere = draft.rearedInColonyId === undefined ? (known ?? draft.sourceColonyId) : draft.rearedInColonyId;
  const rearedInColonyId = reared ? rearedHere : null;
  const motherId = origin === "bought" ? null : draft.motherId === undefined ? suggestion.motherId : draft.motherId;
  const mother = hive.queens.find((q) => q.id === motherId);
  const from = colony?.name ?? hive.colonies.find((c) => c.id === rearedInColonyId)?.name;
  return {
    id: draft.id,
    name: (draft.name ?? freeName(hive.queens, [from, year || arrivalYear].filter(Boolean).join(" "))).trim(),
    motherId,
    rearedInColonyId,
    origin,
    year: Number(year) || null,
    mark: draft.mark.trim() || null,
    breeder: draft.breeder.trim() || null,
    line: (draft.line ?? mother?.line ?? "").trim() || null,
    mating: draft.mating,
    matingNote: draft.matingNote.trim() || null,
  };
}

/** The name, numbered when another queen already has it. */
function freeName(queens: QueenRow[], name: string): string {
  const taken = new Set(queens.map((q) => q.name));
  let n = 2;
  while (taken.has(n === 2 ? name : `${name} (${n - 1})`)) n++;
  return n === 2 ? name : `${name} (${n - 1})`;
}
