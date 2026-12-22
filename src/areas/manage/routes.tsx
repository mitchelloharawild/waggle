/** Area C: colony list, sites, timing, questions and settings. */
import type { AppRoute } from "@/components/app/routes";
import { ActivityScreen, CreateGroupScreen, HomeScreen, IntegrationsScreen, MembersScreen, SettingsScreen } from "./group-screens";
import { ColoniesScreen } from "./colonies-screen";

export { CreateGroupScreen, HomeScreen };

export const manageRoutes: AppRoute[] = [
  { path: "", screen: ColoniesScreen },
  { path: "activity", screen: ActivityScreen },
  { path: "integrations", screen: IntegrationsScreen },
  { path: "members", screen: MembersScreen },
  { path: "settings", screen: SettingsScreen },
];
