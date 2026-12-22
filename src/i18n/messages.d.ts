// Type-checked message keys, from the English files.
import type common from "../../messages/en/common.json";
import type gear from "../../messages/en/gear.json";
import type group from "../../messages/en/group.json";
import type hive from "../../messages/en/hive.json";
import type inspect from "../../messages/en/inspect.json";
import type integrations from "../../messages/en/integrations.json";
import type manage from "../../messages/en/manage.json";
import type pwa from "../../messages/en/pwa.json";
import type tags from "../../messages/en/tags.json";
import type { Locale } from "@/i18n/config";

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: {
      common: typeof common;
      hive: typeof hive;
      inspect: typeof inspect;
      gear: typeof gear;
      manage: typeof manage;
      tags: typeof tags;
      group: typeof group;
      integrations: typeof integrations;
      pwa: typeof pwa;
    };
  }
}
