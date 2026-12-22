/** Every change to a hive: its address after colonies/:colonyId, its form and when it makes sense. */
import type { ComponentType } from "react";
import type { HiveTypeRow } from "@/lib/hive/types";
import { CombineForm, EditColonyForm, EndColonyForm, SiteForm, SplitForm, SwarmedForm } from "./changes/colony-forms";
import { AddPartForm, ExcluderForm, MoveGearForm, RemovePartForm } from "./changes/parts-forms";
import { FeedForm, HarvestForm, RequeenForm, TrapForm, TreatForm } from "./changes/record-forms";
import type { ChangeFormProps } from "./changes/types";

export const CHANGE_PATHS = ["add", "remove", "move", "excluder", "harvest", "feed", "treat", "trap", "requeen", "split", "combine", "swarmed", "site", "end", "edit"] as const;
export type ChangePath = (typeof CHANGE_PATHS)[number];

export const CHANGE_FORMS: Record<ChangePath, ComponentType<ChangeFormProps>> = {
  add: AddPartForm,
  remove: RemovePartForm,
  move: MoveGearForm,
  excluder: ExcluderForm,
  harvest: HarvestForm,
  feed: FeedForm,
  treat: TreatForm,
  trap: TrapForm,
  requeen: RequeenForm,
  split: SplitForm,
  combine: CombineForm,
  swarmed: SwarmedForm,
  site: SiteForm,
  end: EndColonyForm,
  edit: EditColonyForm,
};

/** The changes offered for a hive type. Queens of stingless bees are not handled. */
export const changesFor = (type: HiveTypeRow | undefined): ChangePath[] =>
  CHANGE_PATHS.filter((path) => !(type?.stingless && (path === "requeen" || path === "excluder")));
