/** The hive types, sections and questions every new group starts with. */
import type { Flag, HiveDrawing, Prefill, QuestionKind, QuestionOption } from "./types";

export const DEFAULT_HIVE_TYPES: { key: string; name: string; drawing: HiveDrawing; stingless?: boolean }[] = [
  { key: "nuc", name: "Nuc", drawing: "nuc" },
  { key: "mating", name: "Mating nuc", drawing: "mating" },
  { key: "langstroth", name: "Langstroth", drawing: "langstroth" },
  { key: "flow", name: "Flow", drawing: "flow" },
  { key: "warre", name: "Warré", drawing: "warre" },
  { key: "topbar", name: "Top bar", drawing: "topbar" },
  { key: "long", name: "Long hive", drawing: "long" },
  { key: "sugarbag", name: "Sugarbag", drawing: "sugarbag", stingless: true },
  { key: "custom", name: "Custom", drawing: "custom" },
];

export const DEFAULT_SECTIONS = [
  { key: "quick", title: "Quick checklist", alwaysOpen: true },
  { key: "pests", title: "Pests and diseases", alwaysOpen: false },
  { key: "brood", title: "Brood and food", alwaysOpen: false },
  { key: "queen", title: "Queen and genetics", alwaysOpen: false },
] as const;

/** Which hive types a default question applies to. */
export type AppliesTo = "all" | "framed" | "stingless";

export interface DefaultQuestion {
  key: string;
  section: (typeof DEFAULT_SECTIONS)[number]["key"];
  label: string;
  kind: QuestionKind;
  options?: QuestionOption[];
  prefill: Prefill;
  defaultValue?: string;
  flag?: Flag;
  appliesTo: AppliesTo;
}

const opts = (...labels: string[]): QuestionOption[] =>
  labels.map((label) => ({ value: label.toLowerCase(), label }));

const pest = (key: string, label: string, appliesTo: AppliesTo = "all"): DefaultQuestion => ({
  key,
  section: "pests",
  label,
  kind: "choice",
  options: [
    { value: "none", label: "None" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium", short: "Med" },
    { value: "high", label: "High" },
  ],
  prefill: "default",
  defaultValue: "none",
  flag: { in: ["medium", "high"] },
  appliesTo,
});

const suspicion = (key: string, label: string): DefaultQuestion => ({
  key,
  section: "pests",
  label,
  kind: "choice",
  options: opts("No", "Suspect"),
  prefill: "default",
  defaultValue: "no",
  flag: { in: ["suspect"] },
  appliesTo: "framed",
});

/** In display order within each section. */
export const DEFAULT_QUESTIONS: DefaultQuestion[] = [
  { key: "eggs", section: "quick", label: "Eggs and larvae", kind: "choice", options: opts("Yes", "No"), prefill: "ask", appliesTo: "framed" },
  { key: "queen_cells", section: "quick", label: "Queen cells", kind: "choice", options: opts("None", "Few", "Many"), prefill: "ask", flag: { in: ["few", "many"] }, appliesTo: "framed" },
  { key: "honey", section: "quick", label: "Honey", kind: "choice", options: opts("Low", "Medium", "Full"), prefill: "carry", flag: { in: ["low"] }, appliesTo: "all" },
  { key: "room", section: "quick", label: "Room to grow", kind: "choice", options: opts("Plenty", "Filling", "Crowded"), prefill: "carry", flag: { in: ["crowded"] }, appliesTo: "all" },
  { key: "entrance", section: "quick", label: "Entrance activity", kind: "choice", options: opts("Low", "Normal", "Busy"), prefill: "ask", flag: { in: ["low"] }, appliesTo: "stingless" },

  pest("small_hive_beetle", "Small hive beetle"),
  { key: "varroa", section: "pests", label: "Varroa", kind: "varroa", prefill: "ask", flag: { in: ["yes"] }, appliesTo: "framed" },
  pest("wax_moth", "Wax moth", "framed"),
  pest("chalkbrood", "Chalkbrood", "framed"),
  pest("nosema", "Nosema", "framed"),
  suspicion("american_foulbrood", "American foulbrood"),
  suspicion("european_foulbrood", "European foulbrood"),
  pest("sacbrood", "Sacbrood", "framed"),
  pest("ants", "Ants"),
  pest("deformed_wings", "Deformed wings", "framed"),
  pest("european_wasps", "European wasps"),
  pest("bee_paralysis", "Bee paralysis", "framed"),
  pest("braula", "Braula fly", "framed"),
  suspicion("tropilaelaps", "Tropilaelaps"),

  { key: "brood_frames", section: "brood", label: "Frames of brood", kind: "number", prefill: "carry", appliesTo: "framed" },
  { key: "bee_frames", section: "brood", label: "Frames covered in bees", kind: "number", prefill: "carry", appliesTo: "framed" },
  { key: "pollen", section: "brood", label: "Pollen", kind: "choice", options: opts("Low", "Medium", "Full"), prefill: "carry", flag: { in: ["low"] }, appliesTo: "framed" },

  { key: "laying_pattern", section: "queen", label: "Laying pattern", kind: "choice", options: opts("Solid", "Patchy", "Poor"), prefill: "carry", flag: { in: ["patchy", "poor"] }, appliesTo: "framed" },
  { key: "temperament", section: "queen", label: "Temperament", kind: "choice", options: opts("Calm", "Edgy", "Hostile"), prefill: "carry", flag: { in: ["hostile"] }, appliesTo: "framed" },
  { key: "swarming", section: "queen", label: "Swarming tendency", kind: "choice", options: opts("Low", "Medium", "High"), prefill: "carry", appliesTo: "framed" },
];
