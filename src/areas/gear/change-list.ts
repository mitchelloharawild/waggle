/** What can be done to a hive during an inspection, with its form. */
import type { ComponentType } from "react";
import type { HiveTypeRow } from "@/lib/hive/types";
import { CombineForm, EndColonyForm, SplitForm, SwarmedForm } from "./changes/colony-forms";
import { BoxesForm } from "./changes/parts-forms";
import { FeedForm, HarvestForm, RequeenForm, TreatOrTrapForm } from "./changes/record-forms";
import type { ChangeFormProps } from "./changes/types";

export const CHANGE_FORMS = {
  boxes: BoxesForm,
  treat: TreatOrTrapForm,
  feed: FeedForm,
  harvest: HarvestForm,
  requeen: RequeenForm,
  swarmed: SwarmedForm,
  split: SplitForm,
  combine: CombineForm,
  end: EndColonyForm,
} satisfies Record<string, ComponentType<ChangeFormProps>>;
export type ChangeKey = keyof typeof CHANGE_FORMS;

/** The work of most visits. */
export const MAIN_CHANGES = ["boxes", "treat", "feed", "harvest"] as const satisfies ChangeKey[];
/** What happens less often, by what it happens to. */
export const OTHER_CHANGES = {
  queen: ["requeen", "swarmed"],
  colony: ["split", "combine", "end"],
} as const satisfies Record<string, ChangeKey[]>;

/** Whether a change makes sense for a hive type. Queens of stingless bees are not handled. */
export const offersChange = (key: string | null | undefined, type: HiveTypeRow | undefined): key is ChangeKey =>
  Boolean(key && Object.hasOwn(CHANGE_FORMS, key)) && !(type?.stingless && key === "requeen");
