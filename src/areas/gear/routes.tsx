/** Area B: colonies, boxes, queens and assets. */
import type { AppRoute } from "@/components/app/routes";
import { AssetScreen, AssetsScreen, NewAssetScreen } from "./assets";
import { EditHiveScreen } from "./edit-hive";
import { FirstRunScreen } from "./first-run";
import { NewColonyScreen } from "./new-colony";
import { NewQueenScreen, QueenScreen, QueensScreen } from "./queens-screens";

export const gearRoutes: AppRoute[] = [
  { path: "start", screen: FirstRunScreen },
  { path: "colonies/new", screen: NewColonyScreen },
  { path: "colonies/:colonyId/edit", screen: EditHiveScreen },
  { path: "assets", screen: AssetsScreen },
  { path: "assets/new", screen: NewAssetScreen },
  { path: "assets/:assetId", screen: AssetScreen },
  { path: "queens", screen: QueensScreen },
  { path: "queens/new", screen: NewQueenScreen },
  { path: "queens/:queenId", screen: QueenScreen },
];
