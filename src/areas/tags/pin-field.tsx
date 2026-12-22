"use client";

/** The settings PIN, asked for where tags are made or withdrawn. Nothing when the group has none. */
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { useHive } from "@/lib/client/hive-store";

export function PinField({ value, onChange }: { value: string; onChange: (pin: string) => void }) {
  const t = useTranslations("tags.pin");
  const id = useId();
  const { group } = useHive().data;
  if (!group.hasSettingsPin) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id}>{t("label")}</label>
      <Input
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={8}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className="h-[52px] w-32 rounded-[10px] text-lg md:text-lg"
      />
    </div>
  );
}
