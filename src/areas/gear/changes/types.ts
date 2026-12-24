import type { Snapshot } from "@/lib/hive/types";
import type { Change } from "../changes";

/** What every change form gets. It works out changes and hands them over; it never saves them. */
export interface ChangeFormProps {
  /** The group, with changes already chosen in the same inspection applied. */
  data: Snapshot;
  colonyId: string;
  at: string;
  /** A part to start with, when the form was opened from its screen. */
  asset?: string | null;
  onSave: (changes: Change[]) => void;
  busy?: boolean;
}
