"use client";

import { useTranslations } from "next-intl";
import { useDates } from "@/areas/inspect/text";
import { useHive } from "@/lib/client/hive-store";
import type { LabelContent } from "@/lib/labels/layout";

/** A tag to print, as the server lists them. */
export interface PrintableTag {
  id: string;
  url: string;
  asset: { code: string; since: string | Date } | null;
}

/** What goes on the label of a tag. */
export function useLabelContent() {
  const t = useTranslations("tags.label");
  const { group } = useHive().data;
  const dates = useDates(group.timezone);
  return ({ url, asset }: PrintableTag): LabelContent => ({
    url,
    phone: group.contactPhone ? { ask: t("problem"), number: group.contactPhone } : null,
    registration: group.registration ? t("registration", { number: group.registration }) : null,
    number: { label: t("number"), code: asset?.code ?? null },
    added: { label: t("added"), date: asset && dates.fullDate(new Date(asset.since).toISOString()) },
  });
}
