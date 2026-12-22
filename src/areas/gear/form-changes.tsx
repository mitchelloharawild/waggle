/** Placeholder until area B adds changes made during an inspection. */
import type { HiveEventInput } from "@/lib/hive/events";

export interface FormChangesProps {
  colonyId: string;
  inspectionId: string;
  at: string;
  value: HiveEventInput[];
  onChange: (events: HiveEventInput[]) => void;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function FormChanges(props: FormChangesProps) {
  return null;
}
