/** Area C: colony list, sites, timing, questions and settings. */
import type { AppRoute } from "@/components/app/routes";
import {
  AccessSettingsScreen,
  ActivityScreen,
  CreateGroupScreen,
  DataSettingsScreen,
  DeviceSettingsScreen,
  GroupSettingsScreen,
  HomeScreen,
  IntegrationsScreen,
  MembersScreen,
  NotificationSettingsScreen,
  SettingsScreen,
  ShareSettingsScreen,
} from "./group-screens";
import { ColoniesScreen } from "./colonies-screen";
import { NewQuestionScreen, QuestionScreen } from "./question-screen";
import { QuestionsScreen } from "./questions-screen";
import { NewSiteScreen, SiteScreen } from "./site-screens";
import { TimingScreen } from "./timing-screen";
import { TimingSettingsScreen } from "./timing-settings-screen";
import { HiveTypesScreen } from "./types-screen";

export { CreateGroupScreen, HomeScreen };

export const manageRoutes: AppRoute[] = [
  { path: "", screen: ColoniesScreen },
  { path: "timing", screen: TimingScreen },
  { path: "timing/:siteId", screen: TimingSettingsScreen },
  { path: "sites/new", screen: NewSiteScreen },
  { path: "sites/:siteId", screen: SiteScreen },
  { path: "questions", screen: QuestionsScreen },
  { path: "questions/new", screen: NewQuestionScreen },
  { path: "questions/:questionId", screen: QuestionScreen },
  { path: "types", screen: HiveTypesScreen },
  { path: "activity", screen: ActivityScreen },
  { path: "integrations", screen: IntegrationsScreen },
  { path: "members", screen: MembersScreen },
  { path: "settings", screen: SettingsScreen },
  { path: "settings/group", screen: GroupSettingsScreen },
  { path: "settings/access", screen: AccessSettingsScreen },
  { path: "settings/share", screen: ShareSettingsScreen },
  { path: "settings/notifications", screen: NotificationSettingsScreen },
  { path: "settings/data", screen: DataSettingsScreen },
  { path: "settings/device", screen: DeviceSettingsScreen },
];
