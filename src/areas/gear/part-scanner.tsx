"use client";

/** A button above a list of parts that opens the scanner, so the camera starts only when asked for. */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { TagScanner } from "@/areas/tags/tag-scanner";
import { action } from "@/components/hive/screen";

export function PartScanner({ onAsset }: { onAsset: (assetId: string) => void }) {
  const t = useTranslations("tags.scanner");
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className={action({ kind: "plain" })} onClick={() => setOpen(true)}>
        {t("part")}
      </button>
    );
  }
  return (
    <TagScanner
      onAsset={(assetId) => {
        setOpen(false);
        onAsset(assetId);
      }}
      onCancel={() => setOpen(false)}
    />
  );
}
