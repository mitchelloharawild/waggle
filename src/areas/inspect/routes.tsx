/** Area A: colony screen, inspection form and history. */
import type { AppRoute } from "@/components/app/routes";
import { ColonyScreen } from "./colony-screen";
import { EditScreen } from "./edit-screen";
import { FormScreen } from "./form-screen";
import { HistoryScreen } from "./history-screen";
import { InspectionScreen } from "./inspection-screen";

export const inspectRoutes: AppRoute[] = [
  { path: "colonies/:colonyId", screen: ColonyScreen },
  { path: "colonies/:colonyId/inspect", screen: FormScreen },
  { path: "colonies/:colonyId/history", screen: HistoryScreen },
  { path: "inspections/:inspectionId", screen: InspectionScreen },
  { path: "inspections/:inspectionId/edit", screen: EditScreen },
];
