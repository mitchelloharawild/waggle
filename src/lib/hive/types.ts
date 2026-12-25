/**
 * Row shapes shared by the server, the offline snapshot and the interface.
 * Dates are ISO strings, so rows survive JSON and IndexedDB unchanged.
 */
import type { PhotoRow } from "@/lib/photos";
import type { AnswerState } from "./answers";
import type { GoodDay, Stage, WeatherDay } from "./schedule";

export const HIVE_DRAWINGS = ["nuc", "mating", "langstroth", "flow", "warre", "topbar", "long", "sugarbag", "custom"] as const;
export type HiveDrawing = (typeof HIVE_DRAWINGS)[number];

export const ASSET_KINDS = ["box", "base", "lid", "flowSuper", "other"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const DEPTHS = ["deep", "medium", "ideal", "shallow", "custom"] as const;
export type Depth = (typeof DEPTHS)[number];

export const ASSET_STATUSES = ["use", "storage", "cleaning", "retired"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
/** Where a box goes when it leaves a hive. */
export type ReleasedStatus = Exclude<AssetStatus, "use">;

export type Role = "brood" | "honey";
export type QueenOrigin = "reared" | "bought" | "swarm" | "unknown";
export type Mating = "open" | "station" | "instrumental";
/** Why a colony can be ended. "swarmed" is what "absconded" was called before. */
export const END_REASONS = ["died", "absconded", "sold", "given", "stolen", "destroyed", "other", "swarmed"] as const;
export type EndReason = (typeof END_REASONS)[number] | "combined";

export interface ColonyRow {
  id: string;
  siteId: string | null;
  name: string;
  typeId: string;
  /** No longer used: every colony follows its season. */
  inspectEveryDays: number | null;
  parentId: string | null;
  startedAt: string;
  endedAt: string | null;
  endReason: EndReason | null;
  combinedIntoId: string | null;
  /** The beekeeper registration number of whoever took it over. */
  newKeeperRegistration: string | null;
  /** When each edited field was last changed, so a change that arrives late does not undo a newer one. */
  changedAt?: Record<string, string>;
}

export interface AssetRow {
  id: string;
  code: string;
  kind: AssetKind;
  typeId: string;
  frames: number | null;
  depth: Depth | null;
  status: AssetStatus;
  statusSince: string;
  notes: string | null;
  /** When each edited field was last changed, so a change that arrives late does not undo a newer one. */
  changedAt?: Record<string, string>;
}

export interface PlacementRow {
  id: string;
  assetId: string;
  colonyId: string;
  /** 0 at the bottom, counting up. */
  position: number;
  role: Role | null;
  fromAt: string;
  toAt: string | null;
}

export interface ExcluderRow {
  id: string;
  colonyId: string;
  belowPlacementId: string;
  fromAt: string;
  toAt: string | null;
}

export interface QueenRow {
  id: string;
  name: string;
  motherId: string | null;
  rearedInColonyId: string | null;
  origin: QueenOrigin;
  year: number | null;
  mark: string | null;
  breeder: string | null;
  line: string | null;
  mating: Mating | null;
  matingNote: string | null;
  createdAt: string;
  endedAt: string | null;
  /** When each edited field was last changed, so a change that arrives late does not undo a newer one. */
  changedAt?: Record<string, string>;
}

export interface ReignRow {
  id: string;
  queenId: string;
  colonyId: string;
  fromAt: string;
  toAt: string | null;
}

export interface TreatmentRow {
  id: string;
  eventId: string;
  colonyId: string;
  product: string;
  batch: string | null;
  amount: string | null;
  startedAt: string;
  removeBy: string | null;
  removedAt: string | null;
}

export interface TagRow {
  id: string;
  token: string;
  assetId: string | null;
  qr: boolean;
  nfc: boolean;
  label: string | null;
  revokedAt: string | null;
}

/** Everything a hive event can read or change. */
export interface HiveState {
  colonies: ColonyRow[];
  assets: AssetRow[];
  placements: PlacementRow[];
  excluders: ExcluderRow[];
  queens: QueenRow[];
  reigns: ReignRow[];
  treatments: TreatmentRow[];
  tags: TagRow[];
}

export interface HiveTypeRow {
  id: string;
  key: string;
  name: string;
  drawing: HiveDrawing;
  stingless: boolean;
  sortOrder: number;
  archivedAt: string | null;
}

export interface SectionRow {
  id: string;
  key: string;
  title: string;
  alwaysOpen: boolean;
  sortOrder: number;
}

export interface QuestionOption {
  value: string;
  label: string;
  /** Used on narrow buttons. */
  short?: string;
}

export type QuestionKind = "choice" | "number" | "varroa";
export type Prefill = "carry" | "ask" | "default";
/** When an answer counts as a problem. */
export type Flag = { in: string[] } | { min?: number; max?: number };

export interface QuestionRow {
  id: string;
  sectionId: string;
  key: string;
  label: string;
  kind: QuestionKind;
  options: QuestionOption[] | null;
  prefill: Prefill;
  defaultValue: string | number | null;
  flag: Flag | null;
  sortOrder: number;
  archivedAt: string | null;
  /** Hive types it applies to; empty = all. */
  typeIds: string[];
}

export interface StageRow {
  stage: Stage;
  startMonth: number;
  everyDays: number | null;
}

export interface SiteRow {
  id: string;
  name: string;
  lat: number | null;
  lon: number | null;
  timezone: string;
  goodDay: GoodDay;
  followUpDays: number;
  varroaEveryDays: number;
  remindersOn: boolean;
  sortOrder: number;
  /** Ids of its colonies in the order someone put them. Missing from a copy made before there was one. */
  colonyOrder?: string[] | null;
  archivedAt: string | null;
  stages: StageRow[];
  forecast: { days: WeatherDay[]; fetchedAt: string } | null;
}

export interface InspectionSummary {
  id: string;
  clientId: string;
  inspectedAt: string;
  memberId: string | null;
  nextNote: string | null;
  answers: { questionId: string; value: unknown; origin: string; label: string }[];
}

export interface SensorRow {
  id: string;
  colonyId: string;
  metric: string;
  unit: string;
  label: string;
  lastValue: number | null;
  lastAt: string | null;
  /** Recent readings, oldest first, thinned for a small chart. */
  points: { at: string; value: number }[];
}

export interface MemberRow {
  id: string;
  name: string;
  colour: string | null;
  archivedAt: string | null;
}

/** Shown to the group when two devices disagreed about a box. */
export interface NoticeRow {
  id: string;
  type: "placement.conflict";
  at: string;
  data: { assetId: string; keptColonyId: string; otherColonyId: string };
}

/** Bump when the shape changes; a phone holding another version fetches again. */
/** A note left for a later visit and not done yet. */
export interface OpenNote {
  inspectionId: string;
  at: string;
  note: string;
}

export const SNAPSHOT_VERSION = 2;

/** All a phone needs to work without reception. */
export interface Snapshot {
  version: typeof SNAPSHOT_VERSION;
  generatedAt: string;
  group: {
    id: string;
    name: string;
    timezone: string;
    joinFromTag: boolean;
    hasSettingsPin: boolean;
    /** Printed on labels. Missing from a copy made before there were any. */
    contactPhone?: string | null;
    registration?: string | null;
  };
  members: MemberRow[];
  sites: SiteRow[];
  types: HiveTypeRow[];
  sections: SectionRow[];
  questions: QuestionRow[];
  hive: HiveState;
  /** Latest observed answers, by colony id. */
  answers: Record<string, AnswerState[]>;
  /** Latest inspection, by colony id. */
  inspections: Record<string, InspectionSummary>;
  /** Notes not done yet, oldest first, by colony id. Missing from a copy made before they were kept. */
  notes?: Record<string, OpenNote[]>;
  sensors: SensorRow[];
  notices: NoticeRow[];
  /** Left out when the operator has photos turned off. */
  photos?: { perRecord: number; maxBytes: number; rows: PhotoRow[] };
}
