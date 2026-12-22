/** Area D: scanning, tags, printing and changes still waiting. */
import type { AppRoute } from "@/components/app/routes";
import { AssignScreen } from "./assign-screen";
import { PrintScreen } from "./print-screen";
import { ScanScreen } from "./scan-screen";
import { TagsScreen } from "./tags-screen";
import { WaitingScreen } from "./waiting-screen";

export { TagScreen } from "./tag-screen";

export const tagsRoutes: AppRoute[] = [
  { path: "scan", screen: ScanScreen },
  { path: "tags", screen: TagsScreen },
  { path: "tags/print", screen: PrintScreen },
  { path: "tags/assign/:token", screen: AssignScreen },
  { path: "waiting", screen: WaitingScreen },
];
